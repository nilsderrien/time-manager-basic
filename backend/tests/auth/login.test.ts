/**
 * Integration tests of the login routes against the migrated test database
 * (see tests/helpers/database.ts: skipped unless DB_HOST and NODE_ENV=test
 * are set). Covers the canonical route, its legacy alias, the refresh
 * token stored as a hash only, and the audit trail written by each attempt.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
	AuditLog,
	RefreshToken,
} from "../../src/infrastructure/sequelize/models/index.js";
import { readRefreshTokenCookie } from "../helpers/auth.js";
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
		it(`${path} opens a session whatever the email case`, async () => {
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
			assert.equal(response.body.user.id, user.id);
			assert.equal(response.body.user.role, "manager");
			assert.equal(response.body.expires_in, 900);
			assert.equal(typeof response.body.access_token, "string");
			// Deprecated fields still read by the current frontend.
			assert.equal(response.body.token, response.body.access_token);
			assert.equal(response.body.role, "manager");

			// Only the SHA-256 of the cookie value is stored.
			const refreshToken = readRefreshTokenCookie(response);
			assert.ok(refreshToken);
			const stored = await RefreshToken.scope("withTokenHash").findAll();
			assert.equal(stored.length, 1);
			assert.equal(stored[0]?.user_id, user.id);
			assert.equal(
				stored[0]?.token_hash,
				createHash("sha256").update(refreshToken).digest("hex"),
			);
			assert.equal(stored[0]?.revoked_at, null);
			const ttl = (stored[0]?.expires_at.getTime() ?? 0) - Date.now();
			assert.ok(ttl > 6.9 * 86_400_000 && ttl <= 7 * 86_400_000);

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
