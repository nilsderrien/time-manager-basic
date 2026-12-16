/**
 * node:crypto implementation of the opaque token port: 256 random bits
 * encoded in base64url (43 characters, cookie and URL safe) and stored as
 * their SHA-256 hex digest (64 characters).
 */
import { createHash, randomBytes } from "node:crypto";
import type { OpaqueTokenGenerator } from "../../domain/services/opaque-token.js";

/** Entropy of a token, in bytes (256 bits, backend plan D6). */
const TOKEN_BYTES = 32;

export const cryptoOpaqueTokenGenerator: OpaqueTokenGenerator = {
	generate() {
		return randomBytes(TOKEN_BYTES).toString("base64url");
	},

	hash(token) {
		return createHash("sha256").update(token, "utf8").digest("hex");
	},
};
