/**
 * Unit tests of the AES-256-GCM secret box (KAN-38) protecting the
 * Microsoft sign-in flow cookie: round trip, random IV, tamper detection,
 * key and purpose separation, malformed input, and the lazy, cached key
 * derivation.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	createAesGcmSecretBox,
	deriveSecretBoxKey,
} from "../../src/infrastructure/security/aes-gcm-secret-box.js";

const SECRET = "test-only-secret"; // gitleaks:allow

describe("createAesGcmSecretBox", () => {
	it("opens what it sealed, and the sealed value hides the plaintext", () => {
		const box = createAesGcmSecretBox(() => SECRET, "flow");
		const sealed = box.seal('{"user_id":42}');

		assert.match(sealed, /^[\w-]+$/);
		assert.ok(!sealed.includes("user_id"));
		assert.equal(box.open(sealed), '{"user_id":42}');
	});

	it("uses a random IV: the same plaintext seals differently", () => {
		const box = createAesGcmSecretBox(() => SECRET, "flow");
		assert.notEqual(box.seal("same"), box.seal("same"));
	});

	it("refuses a tampered value", () => {
		const box = createAesGcmSecretBox(() => SECRET, "flow");
		const bytes = Buffer.from(box.seal("payload"), "base64url");
		// Flip one bit of the last ciphertext byte.
		bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1;

		assert.equal(box.open(bytes.toString("base64url")), null);
	});

	it("refuses a value sealed with another secret or for another purpose", () => {
		const sealed = createAesGcmSecretBox(() => SECRET, "flow").seal("x");

		assert.equal(
			createAesGcmSecretBox(() => "other-secret", "flow").open(sealed),
			null,
		);
		assert.equal(
			createAesGcmSecretBox(() => SECRET, "other-purpose").open(sealed),
			null,
		);
	});

	it("refuses malformed values", () => {
		const box = createAesGcmSecretBox(() => SECRET, "flow");
		for (const value of ["", "not base64url!", "abc", "a".repeat(37)]) {
			assert.equal(box.open(value), null, value);
		}
	});

	it("reads the secret lazily, once", () => {
		let reads = 0;
		const box = createAesGcmSecretBox(() => {
			reads += 1;
			return SECRET;
		}, "flow");
		assert.equal(reads, 0);

		box.open(box.seal("x"));
		box.seal("y");

		assert.equal(reads, 1);
	});

	it("propagates a missing secret", () => {
		const box = createAesGcmSecretBox(() => {
			throw new Error("JWT_SECRET is not set");
		}, "flow");

		assert.throws(() => box.seal("x"), /JWT_SECRET/);
	});
});

describe("deriveSecretBoxKey", () => {
	it("derives a distinct 256-bit key per secret and purpose", () => {
		const key = deriveSecretBoxKey(SECRET, "flow");

		assert.equal(key.length, 32);
		assert.deepEqual(deriveSecretBoxKey(SECRET, "flow"), key);
		assert.notDeepEqual(deriveSecretBoxKey(SECRET, "other"), key);
		assert.notDeepEqual(deriveSecretBoxKey("other", "flow"), key);
		// Never the secret itself.
		assert.notDeepEqual(key, Buffer.from(SECRET));
	});
});
