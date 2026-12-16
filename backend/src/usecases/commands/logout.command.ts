/**
 * Command use case: logs the current session out (KAN-36).
 *
 * The session is identified by its refresh token cookie, not by the access
 * token: a client whose access token has already expired can still log out,
 * and the cookie is `SameSite=Strict`, so another site cannot log a user
 * out (no CSRF).
 *
 * The whole family of the presented token is revoked: it only holds one
 * active token (the current one), and revoking the family also kills a copy
 * that a thief might have rotated in the meantime.
 *
 * Logging out is idempotent: a missing, unknown or already revoked token is
 * not an error (the HTTP layer answers 204 and clears the cookie anyway).
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { RefreshTokenRepository } from "../../domain/repositories/refresh-token.repository.js";
import type { Clock } from "../../domain/services/clock.js";
import type { OpaqueTokenGenerator } from "../../domain/services/opaque-token.js";

/** Collaborators injected into the logout command. */
export interface LogoutDependencies {
	refreshTokens: RefreshTokenRepository;
	opaqueTokens: OpaqueTokenGenerator;
	clock: Clock;
	audit: AuditTrail;
}

export class LogoutCommand {
	constructor(private readonly dependencies: LogoutDependencies) {}

	/**
	 * Revokes the session of `refreshToken`, if it is still active.
	 *
	 * @param refreshToken Value of the refresh cookie, null when absent.
	 */
	async execute(refreshToken: string | null): Promise<void> {
		if (!refreshToken) return;
		const { refreshTokens, opaqueTokens, clock, audit } = this.dependencies;

		const stored = await refreshTokens.findByHash(
			opaqueTokens.hash(refreshToken),
		);
		// Unknown or already revoked: nothing left to log out.
		if (!stored || stored.revoked_at !== null) return;

		await refreshTokens.revokeFamily(stored.family_id, clock());
		await audit.record({
			action: AUDIT_ACTIONS.logout,
			message: "Déconnexion",
			actorUserId: stored.user_id,
			targetType: "user",
			targetId: stored.user_id,
		});
	}
}
