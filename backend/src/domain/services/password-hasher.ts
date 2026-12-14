/**
 * Port of the password hashing algorithm (implemented with scrypt in
 * infrastructure/security/password.ts).
 */
export interface PasswordHasher {
	/** Hashes a clear-text password with a random salt. */
	hash(password: string): Promise<string>;

	/**
	 * Checks a clear-text password against a stored hash.
	 *
	 * When `storedHash` is null (unknown account or account without
	 * password), implementations must still spend the same time as a real
	 * verification and return false, so response times do not reveal whether
	 * an account exists.
	 */
	verify(password: string, storedHash: string | null): Promise<boolean>;
}
