/**
 * JSON Web Token implementation of the access token ports (issuer and
 * verifier).
 *
 * Tokens are HS256-signed with minimal claims: `sub` (the user id, as a
 * string per RFC 7519) and `role`. The verifier pins the algorithm, so a
 * token signed with "none" or another algorithm is rejected.
 *
 * Temporary lifetime (8h), kept from the original login: short-lived access
 * tokens with refresh tokens replace it in Phase 3 of the backend plan.
 */
import jwt from "jsonwebtoken";
import { USER_ROLES, type UserRole } from "../../domain/entities/user.js";
import type {
	AccessTokenSubject,
	AccessTokenVerifier,
	TokenIssuer,
} from "../../domain/services/token-issuer.js";

/** Lifetime of the issued access tokens. */
const ACCESS_TOKEN_TTL = "8h";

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
 */
export function createJwtTokenIssuer(
	getSecret: () => string,
): TokenIssuer & AccessTokenVerifier {
	return {
		issueAccessToken({ userId, role }) {
			return jwt.sign({ sub: String(userId), role }, getSecret(), {
				algorithm: ALGORITHM,
				expiresIn: ACCESS_TOKEN_TTL,
			});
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
