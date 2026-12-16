/**
 * Command use case: a user sets a new password with the token received by
 * email (KAN-99, `POST /api/auth/password/reset`).
 *
 * - The token is looked up by its SHA-256 hash. It must be a "reset" token
 *   that is neither used, revoked, exhausted (failed attempts) nor expired,
 *   and its account must still be active. Every failure gives the same 400
 *   INVALID_RESET_TOKEN, so the client learns nothing about the token or the
 *   account; the precise reason only goes to the audit trail.
 * - The new password has already been checked against the shared policy
 *   (PasswordSchema) by the HTTP layer. Unlike a password change, it may
 *   equal the old one: the user does not remember it, by definition.
 * - In one transaction: the token row is locked and checked again (two
 *   concurrent resets with the same link: only one wins), the new scrypt
 *   hash is stored and `must_change_password` cleared (UserRepository
 *   .updatePassword), the token is marked used, the other pending reset
 *   links of the user are revoked, EVERY refresh token family of the user
 *   is revoked (the reset is the usual reaction to a lost or stolen
 *   password, so every device must log in again) and the reset is audited.
 *   Access tokens already issued stay valid until they expire (15 minutes
 *   at most, stateless JWTs).
 *
 * `recordRejectedBody` implements the `failed_attempts` counter: see
 * MAX_RESET_TOKEN_FAILED_ATTEMPTS in domain/entities/password-reset-token.ts.
 *
 * TODO(rate-limit): no rate limiter exists in the API yet; this public
 * route should be throttled per IP when one is added.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import {
	MAX_RESET_TOKEN_FAILED_ATTEMPTS,
	type ResetTokenRejection,
	resetTokenRejection,
	type StoredPasswordResetToken,
} from "../../domain/entities/password-reset-token.js";
import { ValidationError } from "../../domain/errors.js";
import type { PasswordResetTokenRepository } from "../../domain/repositories/password-reset-token.repository.js";
import type { RefreshTokenRepository } from "../../domain/repositories/refresh-token.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { Clock } from "../../domain/services/clock.js";
import type { OpaqueTokenGenerator } from "../../domain/services/opaque-token.js";
import type { PasswordHasher } from "../../domain/services/password-hasher.js";
import type { TransactionManager } from "../../domain/transaction.js";

/** Input of the command (body already validated by the HTTP layer). */
export interface ResetPasswordInput {
	/** Raw opaque token from the reset link. */
	token: string;
	newPassword: string;
}

/** Outcome of a reset, for the tests and the logs. */
export interface ResetPasswordResult {
	userId: number;
	/** Number of refresh tokens (sessions) revoked. */
	revokedSessions: number;
}

/** Why a reset was refused (audit only): token states plus two more. */
export type ResetFailureReason =
	ResetTokenRejection | "unknown_token" | "inactive_account";

/** Collaborators injected into the command. */
export interface ResetPasswordDependencies {
	users: UserRepository;
	passwords: PasswordHasher;
	resetTokens: PasswordResetTokenRepository;
	refreshTokens: RefreshTokenRepository;
	opaqueTokens: OpaqueTokenGenerator;
	transactions: TransactionManager;
	clock: Clock;
	audit: AuditTrail;
}

/** The single error of every refused reset (400). */
export function invalidResetTokenError(): ValidationError {
	return new ValidationError(
		"Le lien de réinitialisation est invalide ou a expiré",
		{ code: "INVALID_RESET_TOKEN" },
	);
}

export class ResetPasswordCommand {
	constructor(private readonly dependencies: ResetPasswordDependencies) {}

	/**
	 * Replaces the password of the token's account and logs it out
	 * everywhere.
	 *
	 * @throws ValidationError INVALID_RESET_TOKEN for an unknown, expired,
	 *   used, revoked, exhausted or wrong-purpose token, or an inactive
	 *   account.
	 */
	async execute(input: ResetPasswordInput): Promise<ResetPasswordResult> {
		const { users, passwords, resetTokens, opaqueTokens, transactions } =
			this.dependencies;
		const now = this.dependencies.clock();
		const tokenHash = opaqueTokens.hash(input.token);

		// First check without a lock, so an invalid token never costs a
		// scrypt hash nor a transaction.
		const stored = await resetTokens.findByHash(tokenHash);
		const rejection = stored
			? resetTokenRejection(stored, now)
			: "unknown_token";
		if (!stored || rejection !== null) {
			return this.refuse(rejection ?? "unknown_token", stored);
		}

		const user = await users.findActiveSessionUserById(stored.user_id);
		if (!user) return this.refuse("inactive_account", stored);

		// Hash outside the transaction: scrypt is slow, keep the locks short.
		const newHash = await passwords.hash(input.newPassword);

		const outcome = await transactions.run(async (transaction) => {
			// Locked re-read: a concurrent reset may have consumed the token
			// between the first check and now.
			const locked = await resetTokens.findByHash(tokenHash, {
				transaction,
				lock: true,
			});
			const lockedRejection = locked
				? resetTokenRejection(locked, now)
				: "unknown_token";
			if (!locked || lockedRejection !== null) {
				return { rejection: lockedRejection ?? "unknown_token" } as const;
			}

			await users.updatePassword(user.id, newHash, { transaction });
			await resetTokens.markUsed(locked.id, now, { transaction });
			const revokedLinks = await resetTokens.revokePendingForUser(
				user.id,
				"reset",
				now,
				{ transaction },
			);
			const revokedSessions =
				await this.dependencies.refreshTokens.revokeAllForUser(user.id, now, {
					transaction,
				});
			await this.dependencies.audit.record(
				{
					action: AUDIT_ACTIONS.passwordReset,
					gravity: "medium",
					message: "Mot de passe réinitialisé",
					actorUserId: user.id,
					targetType: "user",
					targetId: user.id,
					changes: {
						must_change_password: {
							from: user.must_change_password,
							to: false,
						},
						revoked_count: revokedSessions,
						revoked_other_links: revokedLinks,
					},
				},
				{ transaction },
			);
			return { rejection: null, revokedSessions } as const;
		});

		if (outcome.rejection !== null)
			return this.refuse(outcome.rejection, stored);
		return { userId: user.id, revokedSessions: outcome.revokedSessions };
	}

	/**
	 * Counts a rejected request made with `token` (failed_attempts): called
	 * by the HTTP layer when the body fails validation but carries a
	 * well-formed token. Only a still usable token is counted; once
	 * MAX_RESET_TOKEN_FAILED_ATTEMPTS is reached it is revoked. Unknown and
	 * dead tokens are ignored (nothing to protect). Never throws a business
	 * error: the client gets the validation error either way.
	 *
	 * @returns The new failed attempt count, or null when nothing was counted.
	 */
	async recordRejectedBody(token: string): Promise<number | null> {
		const { resetTokens, opaqueTokens, transactions, clock, audit } =
			this.dependencies;
		const now = clock();
		const tokenHash = opaqueTokens.hash(token);

		return transactions.run(async (transaction) => {
			// Locked so concurrent rejections never lose an increment.
			const locked = await resetTokens.findByHash(tokenHash, {
				transaction,
				lock: true,
			});
			if (!locked || resetTokenRejection(locked, now) !== null) return null;

			const failedAttempts = locked.failed_attempts + 1;
			const exhausted = failedAttempts >= MAX_RESET_TOKEN_FAILED_ATTEMPTS;
			await resetTokens.recordFailedAttempt(
				locked.id,
				failedAttempts,
				exhausted ? now : null,
				{ transaction },
			);
			await audit.record(
				{
					action: AUDIT_ACTIONS.passwordResetFailed,
					gravity: exhausted ? "high" : "medium",
					message: exhausted
						? "Lien de réinitialisation révoqué après trop d'échecs"
						: "Réinitialisation refusée : corps de requête invalide",
					reason: exhausted ? "too_many_attempts" : "invalid_request_body",
					targetType: "user",
					targetId: locked.user_id,
					changes: { failed_attempts: failedAttempts, revoked: exhausted },
				},
				{ transaction },
			);
			return failedAttempts;
		});
	}

	/** Audits a refused reset, then throws the generic error. */
	private async refuse(
		reason: ResetFailureReason,
		token: StoredPasswordResetToken | null,
	): Promise<never> {
		await this.dependencies.audit.record({
			action: AUDIT_ACTIONS.passwordResetFailed,
			gravity: "medium",
			message: "Réinitialisation du mot de passe refusée",
			reason,
			targetType: token ? "user" : null,
			targetId: token?.user_id ?? null,
		});
		throw invalidResetTokenError();
	}
}
