import assert from "node:assert/strict";
import test from "node:test";
import {
	hashPassword,
	verifyPassword,
} from "../../src/infrastructure/security/password.js";

test("hashPassword salts and verifyPassword checks the hash", async () => {
	const first = await hashPassword("secret");
	const second = await hashPassword("secret");

	assert.notEqual(first, second);
	assert.notEqual(first, "secret");
	assert.equal(await verifyPassword("secret", first), true);
	assert.equal(await verifyPassword("wrong", first), false);
	assert.equal(await verifyPassword("secret", "invalid"), false);
});
