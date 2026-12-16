/**
 * Unit tests of the `Cookie` header parser used to read the refresh token
 * (controllers/refresh-cookie.ts), written instead of adding cookie-parser.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readCookie } from "../../src/controllers/refresh-cookie.js";

describe("readCookie", () => {
	it("finds a cookie among others, whatever its position", () => {
		assert.equal(readCookie("refresh_token=abc", "refresh_token"), "abc");
		assert.equal(
			readCookie("theme=dark; refresh_token=abc;lang=fr", "refresh_token"),
			"abc",
		);
	});

	it("decodes URI-encoded and quoted values", () => {
		assert.equal(readCookie("t=a%2Bb", "t"), "a+b");
		assert.equal(readCookie('t="abc"', "t"), "abc");
	});

	it("does not match a cookie whose name only contains the wanted one", () => {
		assert.equal(readCookie("old_refresh_token=abc", "refresh_token"), null);
	});

	it("returns null for a missing header, cookie or value", () => {
		assert.equal(readCookie(undefined, "t"), null);
		assert.equal(readCookie("", "t"), null);
		assert.equal(readCookie("other=1", "t"), null);
		assert.equal(readCookie("t=", "t"), null);
		assert.equal(readCookie("t", "t"), null);
	});

	it("returns null for a malformed encoding instead of throwing", () => {
		assert.equal(readCookie("t=%E0%A4%A", "t"), null);
	});
});
