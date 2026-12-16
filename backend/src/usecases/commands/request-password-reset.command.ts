/**
 * Command use case: someone asks for a password reset link (KAN-99,
 * `POST /api/auth/password/forgot`).
 *
 * No account enumeration: the command resolves the same way (the route
 * always answers 202) for an unknown email, a deactivated account and an
 * active account. To keep the response times close, both paths look the
 * account up, generate and hash a token, and write one audit entry; only an
 * active account then stores the token and gets a message.
 *
 * For an active account, in one transaction:
 * - the reset links sent before and still pending are revoked, so only the
 *   latest email works;
 * - a new token, valid RESET_TOKEN_TTL_SECONDS (30 minutes), is stored as
 *   its SHA-256 hash;
 * - the request is audited (`auth.password.reset_requested`).
 * Then, after the commit, the raw token is handed to the notifier, the only
 * place it ever goes. A delivery failure is audited but not reported to the
 * client: a 500 would reveal that the account exists.
 *
 * TODO(rate-limit): the API has no rate limiter yet. This public route
 * sends emails, so it must be throttled (per IP and per email) when one is
 * added, to stop mail bombing.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import { RESET_TOKEN_TTL_SECONDS } from "../../domain/entities/password-reset-token.js";
import type { PasswordResetTokenRepository } from "../../domain/repositories/password-reset-token.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { Clock } from "../../domain/services/clock.js";
import type { OpaqueTokenGenerator } from "../../domain/services/opaque-token.js";
import type { PasswordResetNotifier } from "../../domain/services/password-reset-notifier.js";
import type { TransactionManager } from "../../domain/transaction.js";

/** Input of the command (body already validated by the HTTP layer). */
export interface RequestPasswordResetInput {
	email: string;
}

/** Collaborators injected into the command. */
export interface RequestPasswordResetDependencies {
	users: UserRepository;
	resetTokens: PasswordResetTokenRepository;
	opaqueTokens: OpaqueTokenGenerator;
	notifier: PasswordResetNotifier;
	transactions: TransactionManager;
	clock: Clock;
	audit: AuditTrail;
}

export class RequestPasswordResetCommand {
	constructor(
		private readonly dependencies: RequestPasswordResetDependencies,
	) {}

	/**
	 * Issues a reset link for the active account of `input.email`, if any.
	 * Never throws for an unknown or inactive account.
	 */
	async execute(input: RequestPasswordResetInput): Promise<void> {
		const { users, resetTokens, opaqueTokens, transactions, clock, audit } =
			this.dependencies;
		const now = clock();

		const user = await users.findActiveCredentialsByEmail(input.email);
		// Generated on both paths so they cost the same work.
		const token = opaqueTokens.generate();
		const tokenHash = opaqueTokens.hash(token);

		if (!user) {
			// The attempted email is never recorded (personal data, and it
			// would let the journal be used to probe addresses).
			await audit.record({
				action: AUDIT_ACTIONS.passwordResetRequested,
				message: "Demande de réinitialisation du mot de passe",
				reason: "unknown_or_inactive_account",
			});
			return;
		}

		const expiresAt = new Date(now.getTime() + RESET_TOKEN_TTL_SECONDS * 1000);
		await transactions.run(async (transaction) => {
			const revoked = await resetTokens.revokePendingForUser(
				user.id,
				"reset",
				now,
				{ transaction },
			);
			await resetTokens.create(
				{
					user_id: user.id,
					token_hash: tokenHash,
					purpose: "reset",
					expires_at: expiresAt,
				},
				{ transaction },
			);
			await audit.record(
				{
					action: AUDIT_ACTIONS.passwordResetRequested,
					message: "Demande de réinitialisation du mot de passe",
					targetType: "user",
					targetId: user.id,
					changes: {
						expires_at: expiresAt,
						revoked_previous_links: revoked,
					},
				},
				{ transaction },
			);
		});

		await this.notify({
			userId: user.id,
			email: user.email,
			firstName: user.first_name,
			token,
			expiresAt,
		});
	}

	/**
	 * Hands the link to the notifier. A failure is audited and swallowed:
	 * the client must get the same 202 whatever happens, and the user can
	 * simply ask again.
	 */
	private async notify(
		message: Parameters<PasswordResetNotifier["sendPasswordReset"]>[0],
	): Promise<void> {
		try {
			await this.dependencies.notifier.sendPasswordReset(message);
		} catch (error) {
			await this.dependencies.audit.record({
				action: AUDIT_ACTIONS.passwordResetNotificationFailed,
				gravity: "high",
				message: "Échec de l'envoi du lien de réinitialisation",
				// Only the error class: its message might quote the address.
				reason: error instanceof Error ? error.name : "unknown_error",
				targetType: "user",
				targetId: message.userId,
			});
		}
	}
}
