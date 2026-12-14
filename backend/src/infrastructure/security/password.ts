/**
 * scrypt implementation of the password hashing port.
 *
 * Stored format: "<salt hex>:<hash hex>" with a random 16-byte salt and a
 * 64-byte derived key. Comparison uses `timingSafeEqual` so it does not leak
 * how many bytes matched.
 */
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { PasswordHasher } from "../../domain/services/password-hasher.js";

const scryptAsync = promisify(scrypt) as (
	password: string,
	salt: Buffer,
	keylen: number,
) => Promise<Buffer>;

const KEY_LENGTH = 64;

/**
 * Well-formed hash verified when there is no real hash to compare with, so an
 * unknown account costs the same scrypt computation as a known one.
 */
const DUMMY_HASH = `${"00".repeat(16)}:${"00".repeat(KEY_LENGTH)}`;

/** Hashes a password with a fresh random salt. */
export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	const hash = await scryptAsync(password, salt, KEY_LENGTH);
	return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

/**
 * Verifies a password against a stored "salt:hash" value. Returns false for a
 * malformed stored value instead of throwing.
 */
export async function verifyPassword(
	password: string,
	stored: string,
): Promise<boolean> {
	const [saltHex, hashHex] = stored.split(":");
	if (!saltHex || !hashHex) return false;
	const expected = Buffer.from(hashHex, "hex");
	const actual = await scryptAsync(
		password,
		Buffer.from(saltHex, "hex"),
		expected.length,
	);
	return timingSafeEqual(actual, expected);
}

/** The scrypt password hasher used by the use cases. */
export const scryptPasswordHasher: PasswordHasher = {
	hash: hashPassword,
	async verify(password, storedHash) {
		if (storedHash === null) {
			// Burn the same CPU time as a real check, then always refuse.
			await verifyPassword(password, DUMMY_HASH);
			return false;
		}
		return verifyPassword(password, storedHash);
	},
};
