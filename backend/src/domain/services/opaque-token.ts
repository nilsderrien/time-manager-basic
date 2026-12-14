/**
 * Port of the opaque secret tokens (refresh tokens today, password reset
 * tokens later): generation of an unguessable value and the one-way hash
 * that is the only thing stored. Implemented with node:crypto in
 * infrastructure/security/opaque-token.ts.
 */
export interface OpaqueTokenGenerator {
	/** Returns a new random token, safe to put in a cookie or a URL. */
	generate(): string;

	/**
	 * Returns the deterministic hash under which a token is stored and looked
	 * up. A fast hash is enough: the token has 256 bits of entropy, so it
	 * cannot be brute-forced like a password.
	 */
	hash(token: string): string;
}
