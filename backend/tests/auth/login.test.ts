/**
 * Integration tests of the login routes against the migrated test database
 * (see tests/helpers/database.ts: skipped unless DB_HOST and NODE_ENV=test
 * are set). Covers the canonical route, its legacy alias and the audit
 * trail written by each attempt.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { AuditLog } from "../../src/infrastructure/sequelize/models/index.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser, TEST_PASSWORD } from "../helpers/factories.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

describe("login routes on the database", databaseSuite, () => {
	useTestDatabase();
	let server: TestServer;

	before(async () => {
		server = await startTestServer();
	});

	after(() => server.close());

	/** Sends a login request on the given route. */
	function login(path: string, email: string, password: string) {
		return server.request("POST", path, { body: { email, password } });
	}

	for (const path of ["/api/auth/login", "/api/login"]) {
		it(`${path} returns a token whatever the email case`, async () => {
			const user = await createTestUser({
				role: "manager",
				email: "login.case@test.local",
			});

			const response = await login(
				path,
				"LOGIN.Case@test.local",
				TEST_PASSWORD,
			);
			assert.equal(response.status, 200);
			assert.equal(response.body.role, "manager");
			assert.equal(typeof response.body.token, "string");

			const audit = await AuditLog.findOne({
				where: { action: "auth.login.succeeded" },
			});
			assert.equal(audit?.actor_user_id, user.id);
			assert.equal(audit?.target_id, user.id);
		});
	}

	it("returns 401 for a wrong password and audits the failure", async () => {
		const user = await createTestUser();

		const response = await login("/api/auth/login", user.email, "wrong");
		assert.equal(response.status, 401);
		assert.equal(response.body.error.code, "INVALID_CREDENTIALS");

		const audit = await AuditLog.findOne({
			where: { action: "auth.login.failed" },
		});
		assert.equal(audit?.gravity, "medium");
		assert.equal(audit?.actor_user_id, null);
		assert.equal(audit?.target_id, user.id);
		assert.equal(audit?.reason, "invalid_password");
	});

	it("returns the same 401 for an unknown email or an inactive account", async () => {
		const inactive = await createTestUser({ isActive: false });

		for (const email of ["nobody@test.local", inactive.email]) {
			const response = await login("/api/auth/login", email, TEST_PASSWORD);
			assert.equal(response.status, 401);
			assert.equal(response.body.error.code, "INVALID_CREDENTIALS");
		}
		assert.equal(
			await AuditLog.count({ where: { action: "auth.login.failed" } }),
			2,
		);
	});
});
