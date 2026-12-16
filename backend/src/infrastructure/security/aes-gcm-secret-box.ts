/**
 * node:crypto implementation of the SecretBox port (KAN-38): AES-256-GCM,
 * an authenticated cipher, so a sealed value is both unreadable and
 * tamper-evident.
 *
 * Format of a sealed value: base64url(iv || tag || ciphertext), with a
 * random 96-bit IV per seal (never reused with the same key) and the
 * 128-bit GCM tag. A `purpose` string is bound as additional authenticated
 * data: a value sealed for one purpose cannot be opened for another.
 *
 * The 256-bit key is derived with HKDF-SHA256 from an application secret
 * (JWT_SECRET, see composition-root.ts) and the purpose, so no extra
 * environment variable is needed and the derived key differs from the JWT
 * signing key. The secret is read lazily, on the first seal or open, like
 * the JWT secret: the API still starts without it outside production.
 */
import {
	createCipheriv,
	createDecipheriv,
	hkdfSync,
	randomBytes,
} from "node:crypto";
import type { SecretBox } from "../../domain/services/secret-box.js";

/** Cipher, and the sizes of its parts, in bytes. */
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

/**
 * Derives the 256-bit key of `purpose` from an application secret with
 * HKDF-SHA256 (the purpose is the HKDF "info", so each purpose has its own
 * key). Exported for the tests.
 */
export function deriveSecretBoxKey(secret: string, purpose: string): Buffer {
	return Buffer.from(
		hkdfSync("sha256", secret, "time-manager", purpose, KEY_BYTES),
	);
}

/**
 * Builds an AES-256-GCM secret box.
 *
 * @param getSecret Returns the application secret (throws when missing).
 * @param purpose Label of what is sealed, e.g. "microsoft-oauth-flow".
 */
export function createAesGcmSecretBox(
	getSecret: () => string,
	purpose: string,
): SecretBox {
	// Derived once, on first use, then cached.
	let key: Buffer | undefined;
	const getKey = () => {
		key ??= deriveSecretBoxKey(getSecret(), purpose);
		return key;
	};
	const additionalData = Buffer.from(purpose, "utf8");

	return {
		seal(plaintext) {
			const iv = randomBytes(IV_BYTES);
			const cipher = createCipheriv(ALGORITHM, getKey(), iv);
			cipher.setAAD(additionalData);
			const ciphertext = Buffer.concat([
				cipher.update(plaintext, "utf8"),
				cipher.final(),
			]);
			return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
				"base64url",
			);
		},

		open(sealed) {
			// Reject anything that is not base64url before decoding it.
			if (!/^[\w-]+$/.test(sealed)) return null;
			const bytes = Buffer.from(sealed, "base64url");
			if (bytes.length <= IV_BYTES + TAG_BYTES) return null;
			const decipher = createDecipheriv(
				ALGORITHM,
				getKey(),
				bytes.subarray(0, IV_BYTES),
			);
			decipher.setAAD(additionalData);
			decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
			try {
				// final() throws when the tag does not match (tampered value).
				return Buffer.concat([
					decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
					decipher.final(),
				]).toString("utf8");
			} catch {
				return null;
			}
		},
	};
}
