/**
 * Integration tests of the self-service routes on the test database (skipped
 * unless DB_HOST and NODE_ENV=test are set): GET/PATCH/DELETE /api/users/me,
 * with the editable fields, the GDPR anonymization and the last admin guard.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { UserSchema } from "@time-manager/contracts/users";
import { createApp } from "../../src/app.js";
import { createDependencies } from "../../src/composition-root.js";
import { logger } from "../../src/config/logger.js";
import {
	AuditLog,
	OAuthAccount,
	RefreshToken,
	TimeEntry,
	User,
} from "../../src/infrastructure/sequelize/models/index.js";
import {
	loginAllRoles,
	loginAs,
	refreshCookieHeader,
} from "../helpers/auth.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser, TEST_PASSWORD } from "../helpers/factories.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

describe("self-service routes on the database", databaseSuite, () => {
	useTestDatabase();
	let server: TestServer;
	let cast: Awaited<ReturnType<typeof loginAllRoles>>;

	before(async () => {
		server = await startTestServer(
			createApp(async () => {}, logger, createDependencies()),
		);
	});

	after(() => server.close());

	beforeEach(async () => {
		cast = await loginAllRoles(server);
	});

	describe("GET /api/users/me", () => {
		it("returns the profile of the caller, validated", async () => {
			const response = await cast.employee.get("/api/users/me");
			assert.equal(response.status, 200);
			assert.equal(UserSchema.safeParse(response.body).success, true);
			assert.equal(response.body.id, cast.employee.user.id);
			assert.ok(!JSON.stringify(response.body).includes('"password"'));
		});

		it("requires authentication", async () => {
			assert.equal((await server.request("GET", "/api/users/me")).status, 401);
		});
	});

	describe("PATCH /api/users/me", () => {
		it("updates the name and the phone number", async () => {
			const response = await cast.employee.patch("/api/users/me", {
				first_name: "Grace",
				last_name: "Hopper",
				phone_number: "0611223344",
			});
			assert.equal(response.status, 200);
			assert.equal(response.body.first_name, "Grace");
			const row = await User.findByPk(cast.employee.user.id);
			assert.equal(row?.last_name, "Hopper");
			assert.equal(row?.phone_number, "0611223344");
			assert.equal(
				await AuditLog.count({ where: { action: "user.updated" } }),
				1,
			);
		});

		it("refuses the email, the role, the team and any unknown field", async () => {
			for (const body of [
				{ email: "other@example.com" },
				{ role: "admin" },
				{ team_id: cast.team.id },
				{ is_active: false },
				{ first_name: "Ok", role: "admin" },
			]) {
				const response = await cast.employee.patch("/api/users/me", body);
				assert.equal(response.status, 400, JSON.stringify(body));
			}
			const row = await User.findByPk(cast.employee.user.id);
			assert.equal(row?.role, "employee");
			assert.equal(row?.first_name, cast.employee.user.first_name);
		});

		it("requires authentication", async () => {
			const response = await server.request("PATCH", "/api/users/me", {
				body: { first_name: "X" },
			});
			assert.equal(response.status, 401);
		});
	});

	describe("DELETE /api/users/me", () => {
		it("anonymizes the account completely and keeps the time entries", async () => {
			const { user } = cast.employee;
			await user.update({
				phone_number: "0600000000",
				profile_picture: "me.png",
			});
			await OAuthAccount.create({
				user_id: user.id,
				provider: "microsoft",
				provider_user_id: "tenant:oid",
			});
			await TimeEntry.create({
				user_id: user.id,
				h_in: new Date("2026-03-02T08:00:00Z"),
				h_out: new Date("2026-03-02T16:00:00Z"),
				scheduled_start_at: new Date("2026-03-02T08:00:00Z"),
				scheduled_end_at: new Date("2026-03-02T16:00:00Z"),
				date: "2026-03-02",
			});

			const response = await cast.employee.delete("/api/users/me");
			assert.equal(response.status, 204);

			const row = await User.scope("withPassword").findByPk(user.id);
			assert.equal(row?.first_name, "Utilisateur");
			assert.equal(row?.last_name, "supprimé");
			assert.equal(row?.email, `deleted-${user.id}@invalid`);
			assert.equal(row?.phone_number, null);
			assert.equal(row?.profile_picture, null);
			assert.equal(row?.password, null);
			assert.equal(row?.is_active, false);
			assert.equal(
				await OAuthAccount.count({ where: { user_id: user.id } }),
				0,
			);
			assert.equal(
				await RefreshToken.count({
					where: { user_id: user.id, revoked_at: null },
				}),
				0,
			);
			assert.equal(await TimeEntry.count({ where: { user_id: user.id } }), 1);
			const audit = await AuditLog.findOne({
				where: { action: "user.self_deleted" },
			});
			assert.equal(audit?.target_id, user.id);
			assert.ok(!JSON.stringify(audit?.changes ?? {}).includes(user.email));
		});

		it("makes every later access and login impossible", async () => {
			const { user } = cast.employee;
			const email = user.email;
			await cast.employee.delete("/api/users/me");

			assert.equal((await cast.employee.get("/api/users/me")).status, 401);
			const refresh = await server.request("POST", "/api/auth/refresh", {
				headers: refreshCookieHeader(cast.employee.refreshToken),
			});
			assert.equal(refresh.status, 401);
			const login = await server.request("POST", "/api/auth/login", {
				body: { email, password: TEST_PASSWORD },
			});
			assert.equal(login.status, 401);
			const placeholder = await server.request("POST", "/api/auth/login", {
				body: { email: `deleted-${user.id}@invalid`, password: TEST_PASSWORD },
			});
			assert.ok(placeholder.status >= 400);
		});

		it("refuses the last active admin (409) and changes nothing", async () => {
			const response = await cast.admin.delete("/api/users/me");
			assert.equal(response.status, 409);
			assert.equal(response.body.error.code, "LAST_ADMIN");
			const row = await User.findByPk(cast.admin.user.id);
			assert.equal(row?.is_active, true);
			assert.equal(row?.email, cast.admin.user.email);
			assert.equal((await cast.admin.get("/api/users/me")).status, 200);
		});

		it("lets an admin leave when another active admin remains", async () => {
			await loginAs(server, "admin");
			const response = await cast.admin.delete("/api/users/me");
			assert.equal(response.status, 204);
			assert.equal((await User.findByPk(cast.admin.user.id))?.is_active, false);
		});

		it("does not count a deactivated admin as a remaining admin", async () => {
			await createTestUser({ role: "admin", isActive: false });
			assert.equal((await cast.admin.delete("/api/users/me")).status, 409);
		});

		it("requires authentication", async () => {
			assert.equal(
				(await server.request("DELETE", "/api/users/me")).status,
				401,
			);
		});
	});
});
