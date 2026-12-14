/**
 * Tests of the test infrastructure itself (KAN-54): the test database is
 * migrated, emptied between tests, and the role helpers return working
 * authenticated clients. Skipped unless DB_HOST and NODE_ENV=test are set,
 * except the checks of the skip logic, which need no database.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { User } from "../../src/infrastructure/sequelize/models/index.js";
import { authenticate, loginAllRoles } from "../helpers/auth.js";
import {
	databaseSkipReason,
	databaseSuite,
	useTestDatabase,
} from "../helpers/database.js";
import { createTestUser } from "../helpers/factories.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

describe("databaseSkipReason", () => {
	it("skips without a database or outside NODE_ENV=test", () => {
		assert.match(String(databaseSkipReason({})), /DB_HOST/);
		assert.match(
			String(databaseSkipReason({ DB_HOST: "db", NODE_ENV: "development" })),
			/NODE_ENV=test/,
		);
		assert.equal(
			databaseSkipReason({ DB_HOST: "db", NODE_ENV: "test" }),
			false,
		);
	});
});

describe("test database helpers", databaseSuite, () => {
	useTestDatabase();
	let server: TestServer;

	before(async () => {
		server = await startTestServer();
	});

	after(() => server.close());

	it("starts every test with empty tables and fresh ids (1/2)", async () => {
		const user = await createTestUser();
		assert.equal(user.id, 1);
	});

	it("starts every test with empty tables and fresh ids (2/2)", async () => {
		assert.equal(await User.count(), 0);
		const user = await createTestUser();
		assert.equal(user.id, 1);
	});

	it("logs in one user per role with a token carrying its identity", async () => {
		const { admin, manager, employee, team } = await loginAllRoles(server);

		for (const [client, role] of [
			[admin, "admin"],
			[manager, "manager"],
			[employee, "employee"],
		] as const) {
			const claims = jwt.decode(client.token) as { sub: string; role: string };
			assert.equal(claims.sub, String(client.user.id));
			assert.equal(claims.role, role);
		}
		assert.equal(team.id_manager, manager.user.id);
		assert.equal(employee.user.team_id, team.id);
	});

	it("sends the bearer token with every request of a client", async () => {
		const user = await createTestUser();
		const client = await authenticate(server, user);

		// Echo server: answers with the Authorization header it received.
		const echoApp = express();
		echoApp.use((request, response) => {
			response.json({ authorization: request.headers.authorization ?? null });
		});
		const echo = await startTestServer(echoApp);
		try {
			const response = await echo.request("PATCH", "/anything", {
				token: client.token,
				body: {},
			});
			assert.equal(response.body.authorization, `Bearer ${client.token}`);
		} finally {
			await echo.close();
		}
	});
});
