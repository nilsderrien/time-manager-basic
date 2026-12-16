/**
 * Unit tests of the authentication configuration: startup validation of the
 * secrets, and parsing of the session lifetimes and cookie flag.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	assertAuthConfig,
	getJwtSecret,
	loadSessionConfig,
	parseDurationSeconds,
} from "../../src/config/auth.js";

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

describe("session configuration", () => {
	it("defaults to a 15 minute access token and a 7 day refresh token", () => {
		assert.deepEqual(loadSessionConfig({}), {
			accessTokenTtlSeconds: 900,
			refreshTokenTtlSeconds: 604_800,
			refreshCookieSecure: false,
		});
	});

	it("reads the lifetimes from the environment", () => {
		const config = loadSessionConfig({
			JWT_ACCESS_TTL: "5m",
			REFRESH_TOKEN_TTL: "30d",
		});
		assert.equal(config.accessTokenTtlSeconds, 300);
		assert.equal(config.refreshTokenTtlSeconds, 2_592_000);
	});

	it("marks the refresh cookie Secure in production only, unless overridden", () => {
		assert.equal(
			loadSessionConfig({ NODE_ENV: "production" }).refreshCookieSecure,
			true,
		);
		assert.equal(
			loadSessionConfig({ NODE_ENV: "development" }).refreshCookieSecure,
			false,
		);
		assert.equal(
			loadSessionConfig({
				NODE_ENV: "production",
				REFRESH_COOKIE_SECURE: "false",
			}).refreshCookieSecure,
			false,
		);
		assert.throws(() => loadSessionConfig({ REFRESH_COOKIE_SECURE: "yes" }), {
			message: /REFRESH_COOKIE_SECURE/,
		});
	});

	it("parses durations with or without a unit", () => {
		assert.equal(parseDurationSeconds("900", "X"), 900);
		assert.equal(parseDurationSeconds("15m", "X"), 900);
		assert.equal(parseDurationSeconds("2h", "X"), 7200);
		assert.equal(parseDurationSeconds(" 1d ", "X"), 86_400);
	});

	it("rejects malformed or non-positive durations", () => {
		for (const value of ["", "0", "-5m", "15x", "1.5h", "abc"]) {
			assert.throws(() => parseDurationSeconds(value, "JWT_ACCESS_TTL"), {
				message: /JWT_ACCESS_TTL/,
			});
		}
	});

	it("refuses a refresh token that would not outlive the access token", () => {
		assert.throws(
			() =>
				loadSessionConfig({ JWT_ACCESS_TTL: "1h", REFRESH_TOKEN_TTL: "1h" }),
			{ message: /REFRESH_TOKEN_TTL/ },
		);
	});

	it("makes a malformed session setting fatal at startup", () => {
		assert.throws(
			() => assertAuthConfig({ JWT_SECRET: "s", JWT_ACCESS_TTL: "soon" }),
			{ message: /JWT_ACCESS_TTL/ },
		);
	});
});
