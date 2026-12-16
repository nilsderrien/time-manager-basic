/**
 * HTTP tests of the login routes with in-memory use cases (no database): the
 * canonical `/api/auth/login` and its legacy alias `/api/login` must behave
 * identically, answer `{ access_token, user }` (plus the deprecated `token`
 * and `role` the current frontend reads) and set the refresh token cookie
 * with the attributes of the backend plan (D6).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { LoginResponseSchema } from "@time-manager/contracts/auth";
import { createApp } from "../../src/app.js";
import { logger } from "../../src/config/logger.js";
import type { UserCredentials } from "../../src/domain/entities/user.js";
import { LoginCommand } from "../../src/usecases/commands/login.command.js";
import {
	createFakeDependencies,
	fakeUserRepository,
} from "../helpers/fake-dependencies.js";
import { startTestServer, type TestServer } from "../helpers/http.js";
import { createMemorySessions } from "../helpers/memory-sessions.js";

const BOB: UserCredentials = {
	id: 3,
	first_name: "Bob",
	last_name: "Durand",
	email: "bob@test.local",
	role: "manager",
	must_change_password: true,
	passwordHash: "hash",
};

/** Starts an API whose login only knows BOB (password "secret"). */
function startLoginServer(secureCookie: boolean): Promise<TestServer> {
	const { sessions } = createMemorySessions();
	const users = {
		...fakeUserRepository(),
		findActiveCredentialsByEmail: async (email: string) =>
			email === BOB.email ? BOB : null,
	};
	const dependencies = createFakeDependencies({
		login: new LoginCommand({
			users,
			passwords: {
				hash: async () => "hash",
				verify: async (password, hash) =>
					hash === "hash" && password === "secret",
			},
			sessions,
			audit: { record: async () => {} },
		}),
		refreshCookie: { secure: secureCookie },
	});
	return startTestServer(createApp(async () => {}, logger, dependencies));
}

/** Splits a Set-Cookie header into its name=value and lowercased attributes. */
function parseSetCookie(header: string) {
	const [pair = "", ...attributes] = header
		.split(";")
		.map((part) => part.trim());
	return {
		pair,
		attributes: attributes.map((attribute) => attribute.toLowerCase()),
	};
}

describe("login routes", () => {
	let server: TestServer;

	before(async () => {
		server = await startLoginServer(false);
	});

	after(() => server.close());

	/** Sends a login request on `path`. */
	function login(path: string, body: unknown) {
		return server.request("POST", path, { body });
	}

	for (const path of ["/api/auth/login", "/api/login"]) {
		it(`${path} returns the session and the deprecated fields`, async () => {
			const response = await login(path, {
				email: "bob@test.local",
				password: "secret",
			});
			assert.equal(response.status, 200);
			assert.equal(response.headers.get("cache-control"), "no-store");
			assert.deepEqual(response.body, {
				access_token: response.body.access_token,
				token_type: "Bearer",
				expires_in: 900,
				user: {
					id: 3,
					first_name: "Bob",
					last_name: "Durand",
					email: "bob@test.local",
					role: "manager",
					must_change_password: true,
				},
				token: response.body.access_token,
				role: "manager",
			});
			assert.match(response.body.access_token, /^access-3-\d+$/);
			assert.equal(
				LoginResponseSchema.strict().safeParse(response.body).success,
				true,
			);
			// The refresh token only travels in the cookie, never in the body.
			assert.ok(!JSON.stringify(response.body).includes("refresh-"));
		});

		it(`${path} sets an httpOnly, SameSite=Strict refresh cookie`, async () => {
			const response = await login(path, {
				email: "bob@test.local",
				password: "secret",
			});
			const cookies = response.headers.getSetCookie();
			assert.equal(cookies.length, 1);
			const { pair, attributes } = parseSetCookie(cookies[0] ?? "");

			assert.match(pair, /^refresh_token=refresh-\d+$/);
			assert.ok(attributes.includes("httponly"));
			assert.ok(attributes.includes("samesite=strict"));
			assert.ok(attributes.includes("path=/api/auth"));
			assert.ok(attributes.some((value) => value.startsWith("expires=")));
			// Not Secure outside production (local stack served over http).
			assert.ok(!attributes.includes("secure"));
		});

		it(`${path} returns 401 for invalid credentials, without cookie`, async () => {
			const response = await login(path, {
				email: "bob@test.local",
				password: "wrong",
			});
			assert.equal(response.status, 401);
			assert.equal(response.body.error.code, "INVALID_CREDENTIALS");
			assert.deepEqual(response.headers.getSetCookie(), []);
		});

		it(`${path} returns 400 for an invalid body`, async () => {
			const response = await login(path, { email: "nope" });
			assert.equal(response.status, 400);
			assert.equal(response.body.error.code, "INVALID_REQUEST_BODY");
		});
	}

	it("adds the Secure attribute when configured (production)", async () => {
		const secureServer = await startLoginServer(true);
		try {
			const response = await secureServer.request("POST", "/api/auth/login", {
				body: { email: "bob@test.local", password: "secret" },
			});
			const { attributes } = parseSetCookie(
				response.headers.getSetCookie()[0] ?? "",
			);
			assert.ok(attributes.includes("secure"));
		} finally {
			await secureServer.close();
		}
	});
});
