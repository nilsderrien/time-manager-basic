/**
 * Integration tests of the session routes with the production wiring
 * against the migrated test database (skipped unless DB_HOST and
 * NODE_ENV=test are set): refresh token rotation through the cookie, reuse
 * detection revoking the whole family, logout, logout-all, /auth/me and the
 * audit trail.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	AuditLog,
	RefreshToken,
} from "../../src/infrastructure/sequelize/models/index.js";
import {
	authenticate,
	readRefreshTokenCookie,
	refreshCookieHeader,
} from "../helpers/auth.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser } from "../helpers/factories.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

describe("session routes on the database", databaseSuite, () => {
	useTestDatabase();
	let server: TestServer;

	before(async () => {
		server = await startTestServer();
	});

	after(() => server.close());

	/** POST /api/auth/refresh with the given refresh token cookie. */
	function refresh(refreshToken?: string) {
		return server.request("POST", "/api/auth/refresh", {
			headers: refreshToken ? refreshCookieHeader(refreshToken) : {},
		});
	}

	describe("POST /api/auth/refresh", () => {
		it("rotates the cookie and returns a working access token", async () => {
			const user = await createTestUser({ role: "manager" });
			const client = await authenticate(server, user);

			const response = await refresh(client.refreshToken);
			assert.equal(response.status, 200);
			assert.equal(response.headers.get("cache-control"), "no-store");
			assert.equal(response.body.token_type, "Bearer");
			assert.equal(response.body.user.id, user.id);
			assert.ok(!("token" in response.body));

			const rotated = readRefreshTokenCookie(response);
			assert.ok(rotated);
			assert.notEqual(rotated, client.refreshToken);

			// Same family, old token revoked and linked to its successor.
			const rows = await RefreshToken.findAll({ order: [["id", "ASC"]] });
			assert.equal(rows.length, 2);
			assert.equal(rows[0]?.family_id, rows[1]?.family_id);
			assert.notEqual(rows[0]?.revoked_at, null);
			assert.equal(rows[0]?.replaced_by_id, rows[1]?.id);
			assert.equal(rows[1]?.revoked_at, null);

			// The new access token authenticates on a protected route.
			const users = await server.request("GET", "/api/users", {
				token: response.body.access_token,
			});
			assert.equal(users.status, 200);
		});

		it("revokes the whole family when a rotated token is reused", async () => {
			const user = await createTestUser();
			const client = await authenticate(server, user);
			const otherDevice = await authenticate(server, user);
			const rotated = readRefreshTokenCookie(
				await refresh(client.refreshToken),
			);
			assert.ok(rotated);

			const reuse = await refresh(client.refreshToken);
			assert.equal(reuse.status, 401);
			assert.equal(reuse.body.error.code, "INVALID_REFRESH_TOKEN");
			// The failed refresh clears the cookie.
			assert.equal(readRefreshTokenCookie(reuse), null);
			assert.match(reuse.headers.getSetCookie()[0] ?? "", /^refresh_token=;/);

			// The legitimate successor is revoked too...
			assert.equal((await refresh(rotated)).status, 401);
			// ...but not the session of the other device.
			assert.equal((await refresh(otherDevice.refreshToken)).status, 200);

			const audit = await AuditLog.findOne({
				where: { action: "auth.refresh.reused" },
			});
			assert.equal(audit?.gravity, "high");
			assert.equal(audit?.target_id, user.id);
		});

		it("answers 401 without cookie or with an unknown token", async () => {
			for (const response of [await refresh(), await refresh("forged")]) {
				assert.equal(response.status, 401);
				assert.equal(response.body.error.code, "INVALID_REFRESH_TOKEN");
			}
		});

		it("answers 401 for an expired token", async () => {
			const client = await authenticate(server, await createTestUser());
			await RefreshToken.update(
				{ expires_at: new Date(Date.now() - 1000) },
				{ where: {} },
			);

			assert.equal((await refresh(client.refreshToken)).status, 401);
		});

		it("answers 401 once the account is deactivated", async () => {
			const user = await createTestUser();
			const client = await authenticate(server, user);
			await user.update({ is_active: false });

			assert.equal((await refresh(client.refreshToken)).status, 401);
			assert.equal(
				await RefreshToken.count({ where: { revoked_at: null } }),
				0,
			);
		});
	});

	describe("POST /api/auth/logout", () => {
		it("revokes the current session only and audits it", async () => {
			const user = await createTestUser();
			const client = await authenticate(server, user);
			const otherDevice = await authenticate(server, user);

			const response = await server.request("POST", "/api/auth/logout", {
				headers: refreshCookieHeader(client.refreshToken),
			});
			assert.equal(response.status, 204);
			assert.match(
				response.headers.getSetCookie()[0] ?? "",
				/^refresh_token=;/,
			);

			assert.equal((await refresh(client.refreshToken)).status, 401);
			assert.equal((await refresh(otherDevice.refreshToken)).status, 200);
			const audit = await AuditLog.findOne({
				where: { action: "auth.logout.succeeded" },
			});
			assert.equal(audit?.actor_user_id, user.id);
		});

		it("does not count a refresh after logout as a reuse of a rotated token", async () => {
			const client = await authenticate(server, await createTestUser());
			await server.request("POST", "/api/auth/logout", {
				headers: refreshCookieHeader(client.refreshToken),
			});

			assert.equal((await refresh(client.refreshToken)).status, 401);
			// The replay is still journaled: the token was revoked.
			assert.equal(
				await AuditLog.count({ where: { action: "auth.refresh.reused" } }),
				1,
			);
		});
	});

	describe("POST /api/auth/logout-all", () => {
		it("revokes every session of the user only and audits it", async () => {
			const user = await createTestUser();
			const first = await authenticate(server, user);
			const second = await authenticate(server, user);
			const other = await authenticate(server, await createTestUser());

			const response = await first.post("/api/auth/logout-all");
			assert.equal(response.status, 204);

			assert.equal((await refresh(first.refreshToken)).status, 401);
			assert.equal((await refresh(second.refreshToken)).status, 401);
			assert.equal((await refresh(other.refreshToken)).status, 200);
			const audit = await AuditLog.findOne({
				where: { action: "auth.logout_all.succeeded" },
			});
			assert.equal(audit?.actor_user_id, user.id);
			assert.deepEqual(audit?.changes, { revoked_count: 2 });
		});

		it("answers 401 without access token", async () => {
			const response = await server.request("POST", "/api/auth/logout-all");
			assert.equal(response.status, 401);
		});
	});

	describe("GET /api/auth/me", () => {
		it("returns the current identity, re-read from the database", async () => {
			const user = await createTestUser({
				role: "manager",
				mustChangePassword: true,
			});
			const client = await authenticate(server, user);
			await user.update({ role: "employee" });

			const response = await client.get("/api/auth/me");
			assert.equal(response.status, 200);
			assert.deepEqual(response.body, {
				id: user.id,
				first_name: user.first_name,
				last_name: user.last_name,
				email: user.email,
				role: "employee",
				must_change_password: true,
			});
		});

		it("answers 401 without access token", async () => {
			const response = await server.request("GET", "/api/auth/me");
			assert.equal(response.status, 401);
		});
	});
});
