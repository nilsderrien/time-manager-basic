/**
 * Port of an authenticated encryption box (KAN-38): seals a short text into
 * an opaque, URL-safe string that only this backend can open, and detects
 * any tampering.
 *
 * It protects the Microsoft sign-in flow cookie, which holds the PKCE code
 * verifier, the nonce, the expected state and, for an account linking, the
 * id of the user who started it. Encryption keeps these values unreadable;
 * authentication stops a forged cookie from, for example, linking an
 * attacker's Microsoft account to someone else's user id.
 */
export interface SecretBox {
	/** Encrypts and authenticates `plaintext`. */
	seal(plaintext: string): string;

	/**
	 * Opens a value produced by `seal`.
	 *
	 * @returns The plaintext, or null when the value is malformed, was
	 *   tampered with or was sealed with another key.
	 */
	open(sealed: string): string | null;
}
