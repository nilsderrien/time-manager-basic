/**
 * Command use case: renews a session from its refresh token (backend plan
 * D6, KAN-36), with rotation and reuse detection.
 *
 * - The presented token is looked up by its SHA-256 hash and locked
 *   (SELECT ... FOR UPDATE), so two concurrent refreshes of the same token
 *   are serialized: only the first one can rotate it.
 * - Rotation: a valid token is revoked, linked to its successor
 *   (`replaced_by_id`), and a new token of the same family is issued with a
 *   new access token. All of it happens in one transaction.
 * - Reuse detection: a token that is already revoked (rotated, or logged
 *   out) must never come back. If it does, it was stolen or replayed, so the
 *   whole family is revoked (the legitimate client is logged out too) and
 *   the event is written to the audit trail with a high gravity.
 * - Every failure is the same 401 INVALID_REFRESH_TOKEN: unknown, expired,
 *   reused token, or account deactivated since the login.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { StoredRefreshToken } from "../../domain/entities/refresh-token.js";
import { UnauthorizedError } from "../../domain/errors.js";
import type { RefreshTokenRepository } from "../../domain/repositories/refresh-token.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { Clock } from "../../domain/services/clock.js";
import type { OpaqueTokenGenerator } from "../../domain/services/opaque-token.js";
import type {
	TransactionHandle,
	TransactionManager,
} from "../../domain/transaction.js";
import type {
	IssuedSession,
	SessionIssuer,
} from "../services/session-issuer.service.js";

/** Collaborators injected into the refresh command. */
export interface RefreshSessionDependencies {
	refreshTokens: RefreshTokenRepository;
	opaqueTokens: OpaqueTokenGenerator;
	users: UserRepository;
	sessions: SessionIssuer;
	transactions: TransactionManager;
	clock: Clock;
	audit: AuditTrail;
}

/** The generic error of every refresh failure. */
export function invalidRefreshTokenError(): UnauthorizedError {
	return new UnauthorizedError("Session expirée ou invalide", {
		code: "INVALID_REFRESH_TOKEN",
	});
}

/** What happened inside the transaction (errors are thrown after commit). */
type RefreshOutcome =
	| { kind: "rotated"; session: IssuedSession }
	| { kind: "reused"; token: StoredRefreshToken; revokedCount: number }
	| { kind: "invalid" };

export class RefreshSessionCommand {
	constructor(private readonly dependencies: RefreshSessionDependencies) {}

	/**
	 * Rotates `refreshToken` and returns the new session.
	 *
	 * @param refreshToken Value of the refresh cookie, null when absent.
	 * @throws UnauthorizedError INVALID_REFRESH_TOKEN when the token is
	 *   missing, unknown, expired, already revoked (the family is then
	 *   revoked) or belongs to a deactivated account.
	 */
	async execute(refreshToken: string | null): Promise<IssuedSession> {
		if (!refreshToken) throw invalidRefreshTokenError();
		const { opaqueTokens, transactions, audit } = this.dependencies;
		const tokenHash = opaqueTokens.hash(refreshToken);

		// The revocations of a reuse must be committed, so the transaction
		// returns an outcome instead of throwing (a throw would roll back).
		const outcome = await transactions.run((transaction) =>
			this.rotate(tokenHash, transaction),
		);

		if (outcome.kind === "rotated") return outcome.session;

		if (outcome.kind === "reused") {
			await audit.record({
				action: AUDIT_ACTIONS.refreshTokenReused,
				gravity: "high",
				message:
					"Réutilisation d'un refresh token révoqué : toute la session est révoquée",
				targetType: "user",
				targetId: outcome.token.user_id,
				changes: {
					family_id: outcome.token.family_id,
					revoked_count: outcome.revokedCount,
				},
			});
		}
		throw invalidRefreshTokenError();
	}

	/** The transactional part of the refresh: checks, then rotates. */
	private async rotate(
		tokenHash: string,
		transaction: TransactionHandle,
	): Promise<RefreshOutcome> {
		const { refreshTokens, users, sessions, clock } = this.dependencies;
		const now = clock();

		const stored = await refreshTokens.findByHash(tokenHash, {
			transaction,
			lock: true,
		});
		if (!stored) return { kind: "invalid" };

		// Already revoked: reuse of a stolen or replayed token.
		if (stored.revoked_at !== null) {
			const revokedCount = await refreshTokens.revokeFamily(
				stored.family_id,
				now,
				{ transaction },
			);
			return { kind: "reused", token: stored, revokedCount };
		}

		if (stored.expires_at.getTime() <= now.getTime()) {
			return { kind: "invalid" };
		}

		// The account may have been deactivated since the login (KAN-40).
		const user = await users.findActiveSessionUserById(stored.user_id);
		if (!user) {
			await refreshTokens.revokeFamily(stored.family_id, now, { transaction });
			return { kind: "invalid" };
		}

		const session = await sessions.issue(user, {
			familyId: stored.family_id,
			transaction,
		});
		await refreshTokens.markRotated(
			stored.id,
			session.storedRefreshToken.id,
			now,
			{ transaction },
		);
		return { kind: "rotated", session };
	}
}
