/**
 * Integration test of GET /api/users on the test database (skipped unless
 * DB_HOST and NODE_ENV=test are set): only active users, only the summary
 * fields, never a credential.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { UserListSchema } from "@time-manager/contracts/users";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser } from "../helpers/factories.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

describe("GET /api/users on the database", databaseSuite, () => {
	useTestDatabase();
	let server: TestServer;

	before(async () => {
		server = await startTestServer();
	});

	after(() => server.close());

	it("lists active users with their summary fields only", async () => {
		const active = await createTestUser({ role: "manager" });
		await createTestUser({ isActive: false });

		const response = await server.request("GET", "/api/users");
		assert.equal(response.status, 200);
		assert.deepEqual(response.body, [
			{
				id: active.id,
				first_name: active.first_name,
				last_name: active.last_name,
				role: "manager",
			},
		]);
		assert.equal(UserListSchema.safeParse(response.body).success, true);
		assert.ok(!JSON.stringify(response.body).includes("password"));
	});
});
