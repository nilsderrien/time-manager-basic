/**
 * Ports of the access tokens: issuing them at login and verifying them on
 * every authenticated request (implemented with JSON Web Tokens in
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

export interface AccessTokenVerifier {
	/**
	 * Checks the signature, the expiry and the claims of an access token.
	 *
	 * @returns The subject of a valid token, or null when the token is
	 *   malformed, forged or expired (the caller answers a generic 401).
	 */
	verifyAccessToken(token: string): AccessTokenSubject | null;
}
