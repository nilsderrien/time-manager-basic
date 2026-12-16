/**
 * Integration tests of the password change and of the temporary password
 * guard (KAN-39) with the production wiring against the migrated test
 * database (skipped unless DB_HOST and NODE_ENV=test are set).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	AuditLog,
	User,
} from "../../src/infrastructure/sequelize/models/index.js";
import {
	type AuthenticatedClient,
	authenticate,
	refreshCookieHeader,
} from "../helpers/auth.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser, TEST_PASSWORD } from "../helpers/factories.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

const NEW_PASSWORD = "Brand-New-Pass-42";

describe("password change on the database", databaseSuite, () => {
	useTestDatabase();
	let server: TestServer;

	before(async () => {
		server = await startTestServer();
	});

	after(() => server.close());

	/** PATCH /api/auth/password as `client`, with or without its cookie. */
	function changePassword(
		client: AuthenticatedClient,
		body: unknown,
		withCookie = true,
	) {
		return client.request("PATCH", "/api/auth/password", {
			body,
			headers: withCookie ? refreshCookieHeader(client.refreshToken) : {},
		});
	}

	/** POST /api/auth/refresh with the given refresh token. */
	function refresh(refreshToken: string) {
		return server.request("POST", "/api/auth/refresh", {
			headers: refreshCookieHeader(refreshToken),
		});
	}

	/** POST /api/auth/login with `password`. */
	function login(email: string, password: string) {
		return server.request("POST", "/api/auth/login", {
			body: { email, password },
		});
	}

	it("unlocks a temporary password account right after the change", async () => {
		const user = await createTestUser({
			role: "manager",
			mustChangePassword: true,
		});
		const client = await authenticate(server, user);
		const otherDevice = await authenticate(server, user);

		// Login, then /auth/me, expose the flag; other routes are locked.
		const me = await client.get("/api/auth/me");
		assert.equal(me.status, 200);
		assert.equal(me.body.must_change_password, true);
		const locked = await client.get("/api/users");
		assert.equal(locked.status, 403);
		assert.equal(locked.body.error.code, "PASSWORD_CHANGE_REQUIRED");

		const response = await changePassword(client, {
			current_password: TEST_PASSWORD,
			new_password: NEW_PASSWORD,
		});
		assert.equal(response.status, 204);

		// Same access token: the flag is read from the database, so the
		// account is unlocked on the very next request.
		assert.equal((await client.get("/api/users")).status, 200);
		const after = await client.get("/api/auth/me");
		assert.equal(after.body.must_change_password, false);

		// The current session survives, the other device is logged out.
		assert.equal((await refresh(client.refreshToken)).status, 200);
		assert.equal((await refresh(otherDevice.refreshToken)).status, 401);

		// Only the new password logs in, and the login exposes the flag.
		assert.equal((await login(user.email, TEST_PASSWORD)).status, 401);
		const relogin = await login(user.email, NEW_PASSWORD);
		assert.equal(relogin.status, 200);
		assert.equal(relogin.body.user.must_change_password, false);

		// Audited, without any secret.
		const audit = await AuditLog.findOne({
			where: { action: "auth.password.changed" },
		});
		assert.equal(audit?.actor_user_id, user.id);
		assert.deepEqual(audit?.changes, {
			must_change_password: { from: true, to: false },
			revoked_count: 1,
			kept_current_session: true,
		});
		assert.ok(!JSON.stringify(audit?.changes).includes(NEW_PASSWORD));
	});

	it("revokes every session when the refresh cookie is not sent", async () => {
		const user = await createTestUser();
		const client = await authenticate(server, user);

		const response = await changePassword(
			client,
			{ current_password: TEST_PASSWORD, new_password: NEW_PASSWORD },
			false,
		);
		assert.equal(response.status, 204);
		assert.equal((await refresh(client.refreshToken)).status, 401);
	});

	it("answers 401 INVALID_CURRENT_PASSWORD and keeps the old password", async () => {
		const user = await createTestUser();
		const client = await authenticate(server, user);

		const response = await changePassword(client, {
			current_password: "Wrong-Pass-123", // gitleaks:allow (test fixture)
			new_password: NEW_PASSWORD,
		});
		assert.equal(response.status, 401);
		assert.equal(response.body.error.code, "INVALID_CURRENT_PASSWORD");
		assert.equal((await login(user.email, TEST_PASSWORD)).status, 200);
		assert.equal(
			await AuditLog.count({
				where: { action: "auth.password.change_failed" },
			}),
			1,
		);
		// Nothing was revoked: the session still refreshes.
		assert.equal((await refresh(client.refreshToken)).status, 200);
	});

	it("answers 400 for a new password breaking the policy", async () => {
		const user = await createTestUser({ mustChangePassword: true });
		const client = await authenticate(server, user);

		const response = await changePassword(client, {
			current_password: TEST_PASSWORD,
			new_password: "weakpassword",
		});
		assert.equal(response.status, 400);
		assert.equal(response.body.error.code, "INVALID_REQUEST_BODY");
		const stored = await User.findByPk(user.id);
		assert.equal(stored?.must_change_password, true);
	});
});
