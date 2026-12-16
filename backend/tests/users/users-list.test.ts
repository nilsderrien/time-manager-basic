/**
 * Integration test of GET /api/users on the test database (skipped unless
 * DB_HOST and NODE_ENV=test are set): reserved to managers and admins, only
 * active users, only the summary fields, never a credential.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { UserListSchema } from "@time-manager/contracts/users";
import { loginAs } from "../helpers/auth.js";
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
		const manager = await loginAs(server, "manager");
		await createTestUser({ isActive: false });

		const response = await manager.get("/api/users");
		assert.equal(response.status, 200);
		assert.deepEqual(response.body, [
			{
				id: manager.user.id,
				first_name: manager.user.first_name,
				last_name: manager.user.last_name,
				role: "manager",
			},
		]);
		assert.equal(UserListSchema.safeParse(response.body).success, true);
		assert.ok(!JSON.stringify(response.body).includes("password"));
	});

	it("is open to admins", async () => {
		const admin = await loginAs(server, "admin");
		assert.equal((await admin.get("/api/users")).status, 200);
	});

	it("returns 401 without a token", async () => {
		const response = await server.request("GET", "/api/users");
		assert.equal(response.status, 401);
		assert.equal(response.body.error.code, "UNAUTHORIZED");
	});

	it("returns 403 to an employee", async () => {
		const employee = await loginAs(server, "employee");
		const response = await employee.get("/api/users");
		assert.equal(response.status, 403);
		assert.equal(response.body.error.code, "FORBIDDEN");
	});
});
