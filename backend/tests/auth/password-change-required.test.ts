/**
 * HTTP tests of the temporary password guard (KAN-39) with fake
 * dependencies (no database): a user with must_change_password=true only
 * reaches GET /auth/me, PATCH /auth/password, POST /auth/logout-all and
 * POST /auth/logout; every other protected route answers 403
 * PASSWORD_CHANGE_REQUIRED, while other users are unaffected.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createApp } from "../../src/app.js";
import { logger } from "../../src/config/logger.js";
import type { SessionUser } from "../../src/domain/entities/user.js";
import { AuthenticateAccessTokenQuery } from "../../src/usecases/queries/authenticate-access-token.query.js";
import {
	createFakeDependencies,
	FAKE_USERS,
	fakeTokenFor,
	fakeUserRepository,
} from "../helpers/fake-dependencies.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

/** A manager still holding the temporary password set at account creation. */
const TEMPORARY: SessionUser = {
	id: 9,
	first_name: "Tom",
	last_name: "Temporary",
	email: "temporary@test.local",
	role: "manager",
	must_change_password: true,
};
const TEMPORARY_TOKEN = "fake-token-temporary";

describe("temporary password guard", () => {
	let server: TestServer;

	before(async () => {
		const users = fakeUserRepository();
		// Authentication knowing the FAKE_USERS plus TEMPORARY.
		const authenticate = new AuthenticateAccessTokenQuery({
			tokens: {
				verifyAccessToken: (token) => {
					if (token === TEMPORARY_TOKEN) {
						return { userId: TEMPORARY.id, role: TEMPORARY.role };
					}
					const user = Object.values(FAKE_USERS).find(
						(candidate) => fakeTokenFor(candidate.role) === token,
					);
					return user ? { userId: user.id, role: user.role } : null;
				},
			},
			users: {
				...users,
				findActiveSessionUserById: async (id) =>
					id === TEMPORARY.id ? TEMPORARY : users.findActiveSessionUserById(id),
			},
		});
		server = await startTestServer(
			createApp(
				async () => {},
				logger,
				createFakeDependencies({ authenticate }),
			),
		);
	});

	after(() => server.close());

	it("answers 403 PASSWORD_CHANGE_REQUIRED on the other protected routes", async () => {
		for (const [method, path] of [
			["GET", "/api/users"],
			["POST", "/api/users"],
		] as const) {
			const response = await server.request(method, path, {
				token: TEMPORARY_TOKEN,
				// fetch refuses a body on GET.
				...(method === "GET" ? {} : { body: {} }),
			});
			assert.equal(response.status, 403, `${method} ${path}`);
			assert.equal(response.body.error.code, "PASSWORD_CHANGE_REQUIRED");
		}
	});

	it("still serves GET /api/auth/me, with must_change_password=true", async () => {
		const response = await server.request("GET", "/api/auth/me", {
			token: TEMPORARY_TOKEN,
		});
		assert.equal(response.status, 200);
		assert.deepEqual(response.body, TEMPORARY);
	});

	it("lets PATCH /api/auth/password through to its body validation", async () => {
		const response = await server.request("PATCH", "/api/auth/password", {
			token: TEMPORARY_TOKEN,
			body: {},
		});
		assert.equal(response.status, 400);
		assert.equal(response.body.error.code, "INVALID_REQUEST_BODY");
	});

	it("still allows POST /api/auth/logout-all and POST /api/auth/logout", async () => {
		const logoutAll = await server.request("POST", "/api/auth/logout-all", {
			token: TEMPORARY_TOKEN,
		});
		assert.equal(logoutAll.status, 204);
		const logout = await server.request("POST", "/api/auth/logout", {
			token: TEMPORARY_TOKEN,
		});
		assert.equal(logout.status, 204);
	});

	it("does not affect users without a temporary password", async () => {
		const response = await server.request("GET", "/api/users", {
			token: fakeTokenFor("manager"),
		});
		assert.equal(response.status, 200);
	});
});
