/**
 * JSON Web Token implementation of the token issuer port.
 *
 * Temporary settings (8h HS256 token with `sub` and `role` claims), kept from
 * the original login: short-lived access tokens with refresh tokens replace
 * them in Phase 3 of the backend plan.
 */
import jwt from "jsonwebtoken";
import type { TokenIssuer } from "../../domain/services/token-issuer.js";

/** Lifetime of the issued access tokens. */
const ACCESS_TOKEN_TTL = "8h";

/**
 * Creates a token issuer.
 *
 * @param getSecret Returns the signing secret. It is read at signing time so
 *   tests can set `JWT_SECRET` after the application has been built; the
 *   startup check in config/auth.ts guarantees it exists in production.
 */
export function createJwtTokenIssuer(getSecret: () => string): TokenIssuer {
	return {
		issueAccessToken({ userId, role }) {
			return jwt.sign({ sub: String(userId), role }, getSecret(), {
				expiresIn: ACCESS_TOKEN_TTL,
			});
		},
	};
}
