/**
 * Port of the access token issuer (implemented with JSON Web Tokens in
 * infrastructure/security/jwt-token-issuer.ts).
 */
import type { UserRole } from "../entities/user.js";

/** Claims identifying the authenticated user inside a token. */
export interface AccessTokenSubject {
	userId: number;
	role: UserRole;
}

export interface TokenIssuer {
	/** Issues a signed access token for the given user. */
	issueAccessToken(subject: AccessTokenSubject): string;
}
