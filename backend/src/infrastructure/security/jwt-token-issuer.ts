/**
 * JSON Web Token implementation of the access token ports (issuer and
 * verifier).
 *
 * Tokens are HS256-signed with minimal claims: `sub` (the user id, as a
 * string per RFC 7519) and `role`. The verifier pins the algorithm, so a
 * token signed with "none" or another algorithm is rejected.
 *
 * Access tokens are short-lived (15 minutes by default, JWT_ACCESS_TTL, see
 * config/auth.ts): the session is renewed with the refresh token cookie.
 */
import jwt from "jsonwebtoken";
import { USER_ROLES, type UserRole } from "../../domain/entities/user.js";
import type {
	AccessTokenSubject,
	AccessTokenVerifier,
	TokenIssuer,
} from "../../domain/services/token-issuer.js";

/** The only signing algorithm accepted when verifying. */
const ALGORITHM = "HS256";

/** True when `value` is one of the application roles. */
function isUserRole(value: unknown): value is UserRole {
	return USER_ROLES.includes(value as UserRole);
}

/**
 * Creates a token issuer and verifier.
 *
 * @param getSecret Returns the signing secret. It is read at signing time so
 *   tests can set `JWT_SECRET` after the application has been built; the
 *   startup check in config/auth.ts guarantees it exists in production.
 * @param ttlSeconds Lifetime of the issued access tokens, in seconds.
 */
export function createJwtTokenIssuer(
	getSecret: () => string,
	ttlSeconds: number,
): TokenIssuer & AccessTokenVerifier {
	return {
		issueAccessToken({ userId, role }) {
			const token = jwt.sign({ sub: String(userId), role }, getSecret(), {
				algorithm: ALGORITHM,
				expiresIn: ttlSeconds,
			});
			return { token, expiresInSeconds: ttlSeconds };
		},

		verifyAccessToken(token): AccessTokenSubject | null {
			let payload: string | jwt.JwtPayload;
			try {
				payload = jwt.verify(token, getSecret(), { algorithms: [ALGORITHM] });
			} catch (error) {
				// Bad signature, malformed or expired token (TokenExpiredError
				// and NotBeforeError extend JsonWebTokenError). Anything else
				// (missing secret...) is a server error and propagates.
				if (error instanceof jwt.JsonWebTokenError) return null;
				throw error;
			}

			if (typeof payload === "string") return null;
			const userId = Number(payload.sub);
			if (!Number.isSafeInteger(userId) || userId <= 0) return null;
			if (!isUserRole(payload.role)) return null;
			return { userId, role: payload.role };
		},
	};
}
