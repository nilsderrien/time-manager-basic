/**
 * Unit tests of the secret redaction helper used before writing the audit
 * log.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	isSensitiveKey,
	REDACTED,
	redactSecrets,
} from "../../src/domain/redaction.js";

describe("redactSecrets", () => {
	it("detects sensitive keys whatever their case style", () => {
		for (const key of [
			"password",
			"newPassword",
			"token_hash",
			"refreshToken",
			"access_token",
			"client_secret",
			"Authorization",
			"cookie",
			"apiKey",
			"code_verifier",
		]) {
			assert.equal(isSensitiveKey(key), true, key);
		}
		for (const key of ["email", "role", "must_change_password", "tokenizer"]) {
			assert.equal(isSensitiveKey(key), false, key);
		}
	});

	it("redacts nested secrets and keeps the other values", () => {
		const input = {
			role: { before: "employee", after: "manager" },
			password: "Password123!",
			nested: [{ refresh_token: "abc", id: 3 }],
			must_change_password: true,
		};

		assert.deepEqual(redactSecrets(input), {
			role: { before: "employee", after: "manager" },
			password: REDACTED,
			nested: [{ refresh_token: REDACTED, id: 3 }],
			must_change_password: true,
		});
		// The input is not modified.
		assert.equal(input.password, "Password123!");
	});

	it("redacts values that are credentials by themselves", () => {
		assert.deepEqual(
			redactSecrets({
				note: "Bearer abc.def",
				jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl",
				text: "a normal sentence",
			}),
			{ note: REDACTED, jwt: REDACTED, text: "a normal sentence" },
		);
	});

	it("returns JSON-compatible values only", () => {
		const cyclic: Record<string, unknown> = { name: "loop" };
		cyclic.self = cyclic;
		const shared = { id: 1 };

		assert.deepEqual(
			redactSecrets({
				at: new Date("2026-01-05T09:00:00.000Z"),
				big: 10n,
				fn: () => 1,
				nan: Number.NaN,
				cyclic,
				pair: [shared, shared],
			}),
			{
				at: "2026-01-05T09:00:00.000Z",
				big: "10",
				nan: null,
				cyclic: { name: "loop", self: "[CIRCULAR]" },
				pair: [{ id: 1 }, { id: 1 }],
			},
		);
	});
});
