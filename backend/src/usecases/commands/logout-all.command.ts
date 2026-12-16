/**
 * Command use case: logs the authenticated user out of every device
 * (KAN-98) by revoking all of his refresh tokens, whatever their family.
 *
 * Access tokens already issued stay valid until they expire (15 minutes at
 * most): they are stateless JWTs. Deactivating an account, on the other
 * hand, cuts access immediately because requireAuth re-reads the account.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { SessionUser } from "../../domain/entities/user.js";
import type { RefreshTokenRepository } from "../../domain/repositories/refresh-token.repository.js";
import type { Clock } from "../../domain/services/clock.js";

/** Collaborators injected into the logout-all command. */
export interface LogoutAllDependencies {
	refreshTokens: RefreshTokenRepository;
	clock: Clock;
	audit: AuditTrail;
}

export class LogoutAllCommand {
	constructor(private readonly dependencies: LogoutAllDependencies) {}

	/**
	 * Revokes every active refresh token of `user`.
	 *
	 * @returns The number of sessions (tokens) revoked.
	 */
	async execute(user: SessionUser): Promise<number> {
		const { refreshTokens, clock, audit } = this.dependencies;

		const revokedCount = await refreshTokens.revokeAllForUser(user.id, clock());
		await audit.record({
			action: AUDIT_ACTIONS.logoutAll,
			gravity: "medium",
			message: "Déconnexion de toutes les sessions",
			actorUserId: user.id,
			targetType: "user",
			targetId: user.id,
			changes: { revoked_count: revokedCount },
		});
		return revokedCount;
	}
}
