/**
 * Command use case: the authenticated user replaces his password (KAN-39,
 * `PATCH /api/auth/password`).
 *
 * - The current password is required and verified against the stored hash:
 *   a stolen access token alone is not enough to take over the account.
 *   A wrong current password is a 401 INVALID_CURRENT_PASSWORD, audited.
 * - The new password has already been checked against the shared policy
 *   (PasswordSchema) by the HTTP layer; it must also differ from the
 *   current one (checked again here, whatever the adapter calling us).
 * - The new hash is stored and `must_change_password` is cleared, so a
 *   temporary password stops blocking the account on the very next request.
 * - Every OTHER session of the user is revoked (all his refresh token
 *   families except the current one): a password change is the usual
 *   reaction to a leak, so other devices must log in again. The current
 *   session is identified by the refresh cookie (sent to every
 *   `/api/auth` route). When it is missing, unknown, revoked, expired or
 *   belongs to someone else, the current session cannot be identified and
 *   ALL sessions are revoked: the client keeps its access token until it
 *   expires (15 minutes at most), then has to log in again. Access tokens
 *   already issued to other devices also stay valid until they expire
 *   (stateless JWTs).
 * - The update, the revocations and the audit entry are written in one
 *   transaction.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { SessionUser } from "../../domain/entities/user.js";
import { UnauthorizedError, ValidationError } from "../../domain/errors.js";
import type { RefreshTokenRepository } from "../../domain/repositories/refresh-token.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { Clock } from "../../domain/services/clock.js";
import type { OpaqueTokenGenerator } from "../../domain/services/opaque-token.js";
import type { PasswordHasher } from "../../domain/services/password-hasher.js";
import type { TransactionManager } from "../../domain/transaction.js";
import { invalidAccessTokenError } from "../queries/authenticate-access-token.query.js";

/** Input of the command (body already validated by the HTTP layer). */
export interface ChangePasswordInput {
	/** The authenticated user (from requireAuth, never from the body). */
	user: SessionUser;
	currentPassword: string;
	newPassword: string;
	/** Value of the refresh cookie, null when absent: the session to keep. */
	refreshToken: string | null;
}

/** Outcome of a password change, for the tests and the logs. */
export interface ChangePasswordResult {
	/** Number of refresh tokens revoked. */
	revokedCount: number;
	/** True when the current session was identified and kept alive. */
	keptCurrentSession: boolean;
}

/** Collaborators injected into the command. */
export interface ChangePasswordDependencies {
	users: UserRepository;
	passwords: PasswordHasher;
	refreshTokens: RefreshTokenRepository;
	opaqueTokens: OpaqueTokenGenerator;
	transactions: TransactionManager;
	clock: Clock;
	audit: AuditTrail;
}

export class ChangePasswordCommand {
	constructor(private readonly dependencies: ChangePasswordDependencies) {}

	/**
	 * Changes the password of `input.user`.
	 *
	 * @throws UnauthorizedError INVALID_CURRENT_PASSWORD when the current
	 *   password is wrong (or the account has no password), UNAUTHORIZED when
	 *   the account was deactivated meanwhile.
	 * @throws ValidationError PASSWORD_UNCHANGED when the new password equals
	 *   the current one.
	 */
	async execute(input: ChangePasswordInput): Promise<ChangePasswordResult> {
		const { users, passwords, transactions, clock, audit } = this.dependencies;
		const { user } = input;

		// Re-read with the hash; the account may have been deactivated since
		// requireAuth ran.
		const credentials = await users.findActiveCredentialsById(user.id);
		if (!credentials) throw invalidAccessTokenError();

		// verify() burns the same time and returns false for a null hash.
		const valid = await passwords.verify(
			input.currentPassword,
			credentials.passwordHash,
		);
		if (!valid) {
			await audit.record({
				action: AUDIT_ACTIONS.passwordChangeFailed,
				gravity: "medium",
				message: "Échec du changement de mot de passe",
				reason: "invalid_current_password",
				actorUserId: user.id,
				targetType: "user",
				targetId: user.id,
			});
			throw new UnauthorizedError("Mot de passe actuel incorrect", {
				code: "INVALID_CURRENT_PASSWORD",
			});
		}

		if (input.newPassword === input.currentPassword) {
			throw new ValidationError(
				"Le nouveau mot de passe doit être différent de l'actuel",
				{ code: "PASSWORD_UNCHANGED" },
			);
		}

		// Hash outside the transaction: scrypt is slow, keep the locks short.
		const newHash = await passwords.hash(input.newPassword);
		const now = clock();
		const keptFamilyId = await this.currentFamilyId(input, now);

		const revokedCount = await transactions.run(async (transaction) => {
			await users.updatePassword(user.id, newHash, { transaction });
			const revoked = await this.dependencies.refreshTokens.revokeAllForUser(
				user.id,
				now,
				{
					transaction,
					...(keptFamilyId === null ? {} : { exceptFamilyId: keptFamilyId }),
				},
			);
			await audit.record(
				{
					action: AUDIT_ACTIONS.passwordChanged,
					gravity: "medium",
					message: "Mot de passe modifié",
					actorUserId: user.id,
					targetType: "user",
					targetId: user.id,
					changes: {
						must_change_password: {
							from: credentials.must_change_password,
							to: false,
						},
						revoked_count: revoked,
						kept_current_session: keptFamilyId !== null,
					},
				},
				{ transaction },
			);
			return revoked;
		});

		return { revokedCount, keptCurrentSession: keptFamilyId !== null };
	}

	/**
	 * Family of the refresh cookie when it is a live session of this user,
	 * null otherwise (then every session is revoked).
	 */
	private async currentFamilyId(
		{ user, refreshToken }: ChangePasswordInput,
		now: Date,
	): Promise<string | null> {
		if (!refreshToken) return null;
		const { refreshTokens, opaqueTokens } = this.dependencies;

		const stored = await refreshTokens.findByHash(
			opaqueTokens.hash(refreshToken),
		);
		const alive =
			stored !== null &&
			stored.user_id === user.id &&
			stored.revoked_at === null &&
			stored.expires_at.getTime() > now.getTime();
		return alive ? stored.family_id : null;
	}
}
