/**
 * HTTP tests of the login routes with a fake use case (no database): the
 * canonical `/api/auth/login` and its legacy alias `/api/login` must behave
 * identically.
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createApp } from "../../src/app.js";
import { logger } from "../../src/config/logger.js";
import { LoginCommand } from "../../src/usecases/commands/login.command.js";
import { AuthenticateAccessTokenQuery } from "../../src/usecases/queries/authenticate-access-token.query.js";
import { ListActiveUsersQuery } from "../../src/usecases/queries/list-active-users.query.js";

/** Sends a JSON POST request to the test server. */
async function post(server: Server, path: string, body: unknown) {
	const { port } = server.address() as AddressInfo;
	const response = await fetch(`http://127.0.0.1:${port}${path}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	return { status: response.status, body: await response.json() };
}

describe("login routes", () => {
	let server: Server;

	before(() => {
		const users = {
			findActiveCredentialsByEmail: async (email: string) =>
				email === "bob@test.local"
					? { id: 3, role: "manager" as const, passwordHash: "hash" }
					: null,
			findActiveSessionUserById: async () => null,
			listActiveSummaries: async () => [],
		};
		const dependencies = {
			login: new LoginCommand({
				users,
				passwords: {
					hash: async () => "hash",
					verify: async (password, hash) =>
						hash === "hash" && password === "secret",
				},
				tokens: {
					issueAccessToken: () => ({
						token: "signed-token",
						expiresInSeconds: 900,
					}),
				},
				audit: { record: async () => {} },
			}),
			authenticate: new AuthenticateAccessTokenQuery({
				tokens: { verifyAccessToken: () => null },
				users,
			}),
			listActiveUsers: new ListActiveUsersQuery(users),
		};
		server = createApp(async () => {}, logger, dependencies).listen(0);
	});

	after(() => {
		server.close();
	});

	for (const path of ["/api/auth/login", "/api/login"]) {
		it(`${path} returns the token for valid credentials`, async () => {
			const response = await post(server, path, {
				email: "bob@test.local",
				password: "secret",
			});
			assert.equal(response.status, 200);
			assert.deepEqual(response.body, {
				token: "signed-token",
				role: "manager",
			});
		});

		it(`${path} returns 401 for invalid credentials`, async () => {
			const response = await post(server, path, {
				email: "bob@test.local",
				password: "wrong",
			});
			assert.equal(response.status, 401);
			assert.equal(response.body.error.code, "INVALID_CREDENTIALS");
		});

		it(`${path} returns 400 for an invalid body`, async () => {
			const response = await post(server, path, { email: "nope" });
			assert.equal(response.status, 400);
			assert.equal(response.body.error.code, "INVALID_REQUEST_BODY");
		});
	}
});
