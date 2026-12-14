/**
 * Unit tests of the startup validation of the authentication secrets.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertAuthConfig, getJwtSecret } from "../../src/config/auth.js";

describe("authentication configuration", () => {
	it("crashes in production when JWT_SECRET is missing", () => {
		assert.throws(() => assertAuthConfig({ NODE_ENV: "production" }), {
			message: /JWT_SECRET/,
		});
	});

	it("only reports the problem outside production", () => {
		assert.deepEqual(assertAuthConfig({ NODE_ENV: "development" }), [
			"JWT_SECRET is not set",
		]);
		assert.deepEqual(
			assertAuthConfig({ NODE_ENV: "production", JWT_SECRET: "s" }),
			[],
		);
	});

	it("returns the secret or throws when it is empty", () => {
		assert.equal(getJwtSecret({ JWT_SECRET: "s" }), "s");
		assert.throws(() => getJwtSecret({ JWT_SECRET: "" }));
	});
});
