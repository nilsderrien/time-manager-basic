/**
 * Integration tests of the self-service routes on the test database (skipped
 * unless DB_HOST and NODE_ENV=test are set): GET/PATCH/DELETE /api/users/me,
 * with the editable fields, the GDPR anonymization and the last admin guard.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import {
	AccountHandoverSchema,
	UserPageSchema,
	UserSchema,
} from "@time-manager/contracts/users";
import { createApp } from "../../src/app.js";
import { createDependencies } from "../../src/composition-root.js";
import { logger } from "../../src/config/logger.js";
import { InMemoryManagerReplacementNotifier } from "../../src/infrastructure/notifications/in-memory-manager-replacement-notifier.js";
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
	const notifier = new InMemoryManagerReplacementNotifier();

	before(async () => {
		server = await startTestServer(
			createApp(
				async () => {},
				logger,
				createDependencies({ managerReplacementNotifier: notifier }),
			),
		);
	});

	after(() => server.close());

	beforeEach(async () => {
		notifier.messages.length = 0;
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
			assert.equal(row?.team_id, null);
			assert.equal(notifier.messages.length, 0);
			const removal = await AuditLog.findOne({
				where: { action: "team.member.removed" },
			});
			assert.equal(removal?.target_id, cast.team.id);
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

		it("keeps the users list readable by the clients", async () => {
			await cast.employee.delete("/api/users/me");

			const response = await cast.admin.get("/api/users");
			assert.equal(response.status, 200);
			assert.equal(UserPageSchema.safeParse(response.body).success, true);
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

	describe("manager handover", () => {
		const successors = (managerId: number) => ({
			body: {
				successors: [{ team_id: cast.team.id, manager_id: managerId }],
			},
		});
		const leave = (options?: { body: unknown }) =>
			cast.manager.request("DELETE", "/api/users/me", options);

		it("lists the led teams and the other active managers", async () => {
			const other = await createTestUser({ role: "manager" });
			await createTestUser({ role: "manager", isActive: false });

			const response = await cast.manager.get("/api/users/me/handover");
			assert.equal(response.status, 200);
			assert.equal(
				AccountHandoverSchema.safeParse(response.body).success,
				true,
			);
			assert.deepEqual(
				response.body.teams.map((team: { id: number }) => team.id),
				[cast.team.id],
			);
			assert.deepEqual(
				response.body.candidates.map((user: { id: number }) => user.id),
				[other.id],
			);
			assert.deepEqual(
				(await cast.employee.get("/api/users/me/handover")).body,
				{ teams: [], candidates: [] },
			);
		});

		it("requires a successor when another manager exists", async () => {
			await createTestUser({ role: "manager" });
			const response = await leave();
			assert.equal(response.status, 409);
			assert.equal(response.body.error.code, "SUCCESSOR_REQUIRED");
			const row = await User.findByPk(cast.manager.user.id);
			assert.equal(row?.is_active, true);
			assert.equal(notifier.messages.length, 0);
		});

		it("refuses a successor who is not another active manager", async () => {
			const other = await createTestUser({ role: "manager" });
			const wrongTeam = {
				body: { successors: [{ team_id: 999, manager_id: other.id }] },
			};
			for (const options of [
				successors(cast.employee.user.id),
				successors(cast.manager.user.id),
				wrongTeam,
			]) {
				const response = await leave(options);
				assert.equal(response.status, 400);
				assert.equal(response.body.error.code, "INVALID_SUCCESSOR");
			}
		});

		it("waits for an admin to validate the proposed successor", async () => {
			const other = await loginAs(server, "manager");
			assert.equal((await leave(successors(other.user.id))).status, 204);

			const row = await User.findByPk(cast.manager.user.id);
			assert.equal(row?.team_id, null);
			assert.deepEqual(
				notifier.messages.map((message) => [message.adminId, message.teams]),
				[
					[
						cast.admin.user.id,
						[
							{
								teamId: cast.team.id,
								teamName: cast.team.name,
								proposedManagerId: other.user.id,
							},
						],
					],
				],
			);
			const audit = await AuditLog.findOne({
				where: { action: "team.manager.replacement_requested" },
			});
			assert.equal(audit?.target_id, cast.team.id);

			const vacant = await cast.admin.get("/api/teams?needsManager=true");
			assert.equal(vacant.body.total, 1);
			assert.equal(vacant.body.data[0].proposed_manager_id, other.user.id);
			assert.equal(vacant.body.data[0].needs_manager, true);
			// A proposal gives no right before the validation.
			const teamUrl = `/api/teams/${cast.team.id}`;
			assert.equal((await other.patch(teamUrl, { name: "No" })).status, 404);

			const validated = await cast.admin.patch(`${teamUrl}/manager`, {
				id_manager: other.user.id,
			});
			assert.equal(validated.body.needs_manager, false);
			assert.equal(validated.body.proposed_manager_id, null);
			assert.equal((await other.patch(teamUrl, { name: "Yes" })).status, 200);
		});

		it("warns the admins even without any possible successor", async () => {
			assert.equal((await leave()).status, 204);
			assert.equal(notifier.messages[0]?.teams[0]?.proposedManagerId, null);
			const team = await cast.admin.get(`/api/teams/${cast.team.id}`);
			assert.equal(team.body.needs_manager, true);
			assert.equal(team.body.proposed_manager_id, null);
		});

		it("drops a proposal when the proposed successor leaves too", async () => {
			const other = await loginAs(server, "manager");
			await leave(successors(other.user.id));
			assert.equal((await other.delete("/api/users/me")).status, 204);

			const team = await cast.admin.get(`/api/teams/${cast.team.id}`);
			assert.equal(team.body.proposed_manager_id, null);
		});

		it("keeps an anonymized account out of every team", async () => {
			await cast.employee.delete("/api/users/me");
			const response = await cast.admin.patch(
				`/api/users/${cast.employee.user.id}`,
				{ team_id: cast.team.id },
			);
			assert.equal(response.status, 409);
			assert.equal(response.body.error.code, "ACCOUNT_ANONYMIZED");
		});
	});
});
