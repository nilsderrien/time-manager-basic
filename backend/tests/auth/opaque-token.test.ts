/**
 * Unit tests of the node:crypto opaque token generator (refresh tokens):
 * 256 random bits encoded in base64url, stored as a SHA-256 hex digest.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { cryptoOpaqueTokenGenerator } from "../../src/infrastructure/security/opaque-token.js";

describe("opaque token generator", () => {
	it("generates 256-bit base64url tokens, all different", () => {
		const tokens = new Set<string>();
		for (let index = 0; index < 50; index += 1) {
			const token = cryptoOpaqueTokenGenerator.generate();
			// 32 bytes -> 43 base64url characters, without padding.
			assert.match(token, /^[A-Za-z0-9_-]{43}$/);
			assert.equal(Buffer.from(token, "base64url").length, 32);
			tokens.add(token);
		}
		assert.equal(tokens.size, 50);
	});

	it("hashes a token with SHA-256, deterministically", () => {
		const token = cryptoOpaqueTokenGenerator.generate();
		const hash = cryptoOpaqueTokenGenerator.hash(token);

		assert.match(hash, /^[0-9a-f]{64}$/);
		assert.equal(hash, cryptoOpaqueTokenGenerator.hash(token));
		assert.equal(hash, createHash("sha256").update(token).digest("hex"));
		assert.notEqual(hash, token);
	});
});
