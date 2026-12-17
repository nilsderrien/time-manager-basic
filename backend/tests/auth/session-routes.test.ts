/**
 * HTTP tests of the protected session routes with fake dependencies (no
 * database): `GET /api/auth/me`, `POST /api/auth/logout-all` and
 * `PATCH /api/auth/password` require an
 * access token, `POST /api/auth/logout` works with the cookie alone and
 * always clears it.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { MeResponseSchema } from "@time-manager/contracts/auth";
import { createApp } from "../../src/app.js";
import { logger } from "../../src/config/logger.js";
import {
	createFakeDependencies,
	FAKE_USERS,
	fakeTokenFor,
} from "../helpers/fake-dependencies.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

/** True when the response asks the browser to delete the refresh cookie. */
function clearsRefreshCookie(headers: Headers): boolean {
	const cookie = headers.getSetCookie()[0] ?? "";
	return (
		/^refresh_token=;/.test(cookie) &&
		/Path=\/api\/auth/i.test(cookie) &&
		/Expires=Thu, 01 Jan 1970/i.test(cookie)
	);
}

describe("protected session routes", () => {
	let server: TestServer;

	before(async () => {
		server = await startTestServer(
			createApp(async () => {}, logger, createFakeDependencies()),
		);
	});

	after(() => server.close());

	it("GET /api/auth/me returns the identity of the token's user", async () => {
		const response = await server.request("GET", "/api/auth/me", {
			token: fakeTokenFor("manager"),
		});
		assert.equal(response.status, 200);
		assert.deepEqual(response.body, FAKE_USERS.manager);
		assert.equal(
			MeResponseSchema.strict().safeParse(response.body).success,
			true,
		);
	});

	for (const [method, path] of [
		["GET", "/api/auth/me"],
		["POST", "/api/auth/logout-all"],
	] as const) {
		it(`${method} ${path} answers 401 without or with a bad token`, async () => {
			for (const token of [undefined, "nope"]) {
				const response = await server.request(
					method,
					path,
					token === undefined ? {} : { token },
				);
				assert.equal(response.status, 401);
				assert.equal(response.body.error.code, "UNAUTHORIZED");
			}
		});
	}

	it("POST /api/auth/logout-all answers 204 and clears the cookie", async () => {
		const response = await server.request("POST", "/api/auth/logout-all", {
			token: fakeTokenFor("employee"),
		});
		assert.equal(response.status, 204);
		assert.ok(clearsRefreshCookie(response.headers));
	});

	describe("PATCH /api/auth/password", () => {
		/** PATCHes the password route with `body` as `token`. */
		function patchPassword(body: unknown, token?: string) {
			return server.request("PATCH", "/api/auth/password", {
				body,
				...(token === undefined ? {} : { token }),
			});
		}

		it("answers 401 without a valid token, before validating the body", async () => {
			for (const token of [undefined, "nope"]) {
				const response = await patchPassword({}, token);
				assert.equal(response.status, 401);
				assert.equal(response.body.error.code, "UNAUTHORIZED");
			}
		});

		it("answers 400 for a body breaking the policy or the contract", async () => {
			for (const body of [
				{},
				{ current_password: "Old-pass-123", new_password: "short" },
				{ current_password: "Password123!", new_password: "Password123!" },
				{
					current_password: "Old-pass-123",
					new_password: "New-pass-456!",
					extra: true,
				},
			]) {
				const response = await patchPassword(body, fakeTokenFor("employee"));
				assert.equal(response.status, 400, JSON.stringify(body));
				assert.equal(response.body.error.code, "INVALID_REQUEST_BODY");
			}
		});
	});

	it("POST /api/auth/logout answers 204 and clears the cookie, even without session", async () => {
		const response = await server.request("POST", "/api/auth/logout");
		assert.equal(response.status, 204);
		assert.equal(response.body, undefined);
		assert.ok(clearsRefreshCookie(response.headers));
	});
});
