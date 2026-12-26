/**
 * Integration tests of the teams routes on the test database (skipped unless
 * DB_HOST and NODE_ENV=test are set): every route for each kind of caller
 * (admin, manager of the team, manager of another team, member, outsider),
 * the 409 cases and the audit trail.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { TeamSchema } from "@time-manager/contracts/database";
import { TeamPageSchema } from "@time-manager/contracts/teams";
import { UserPageSchema } from "@time-manager/contracts/users";
import { createApp } from "../../src/app.js";
import { createDependencies } from "../../src/composition-root.js";
import { logger } from "../../src/config/logger.js";
import {
	AuditLog,
	Team,
	User,
} from "../../src/infrastructure/sequelize/models/index.js";
import {
	type AuthenticatedClient,
	authenticate,
	loginAllRoles,
	loginAs,
} from "../helpers/auth.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import {
	createTestDepartment,
	createTestTeam,
	createTestUser,
} from "../helpers/factories.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

/** Last audit entry of an action, as plain values. */
async function lastAudit(action: string) {
	const entry = await AuditLog.findOne({
		where: { action },
		order: [["id", "DESC"]],
	});
	assert.ok(entry, `no audit entry ${action}`);
	return entry.get({ plain: true });
}

describe("teams routes on the database", databaseSuite, () => {
	useTestDatabase();
	let server: TestServer;
	/** `manager` leads `team`, `employee` is a member of it. */
	let cast: Awaited<ReturnType<typeof loginAllRoles>>;
	let otherManager: AuthenticatedClient;
	let outsider: AuthenticatedClient;
	let otherTeam: Team;
	let teamUrl: string;

	before(async () => {
		server = await startTestServer(
			createApp(async () => {}, logger, createDependencies()),
		);
	});

	after(() => server.close());

	beforeEach(async () => {
		cast = await loginAllRoles(server);
		const otherManagerUser = await createTestUser({ role: "manager" });
		otherTeam = await createTestTeam(otherManagerUser.id);
		otherManager = await authenticate(server, otherManagerUser);
		outsider = await loginAs(server, "employee");
		teamUrl = `/api/teams/${cast.team.id}`;
	});

	it("answers 401 to an anonymous caller on every route", async () => {
		const routes = [
			["GET", "/api/teams"],
			["POST", "/api/teams"],
			["GET", teamUrl],
			["PATCH", teamUrl],
			["DELETE", teamUrl],
			["GET", `${teamUrl}/members`],
			["GET", `${teamUrl}/candidates`],
			["POST", `${teamUrl}/members`],
			["DELETE", `${teamUrl}/members/1`],
			["PATCH", `${teamUrl}/manager`],
		] as const;
		for (const [method, path] of routes) {
			const response = await server.request(method, path);
			assert.equal(response.status, 401, `${method} ${path}`);
		}
	});

	it("keeps the admin routes from managers and the writes from employees", async () => {
		const forbidden = [
			[cast.manager, "POST", "/api/teams"],
			[cast.manager, "DELETE", teamUrl],
			[cast.manager, "PATCH", `${teamUrl}/manager`],
			[cast.employee, "POST", "/api/teams"],
			[cast.employee, "PATCH", teamUrl],
			[cast.employee, "DELETE", teamUrl],
			[cast.employee, "POST", `${teamUrl}/members`],
			[cast.employee, "DELETE", `${teamUrl}/members/1`],
			[cast.employee, "PATCH", `${teamUrl}/manager`],
		] as const;
		for (const [client, method, path] of forbidden) {
			const response = await client.request(method, path, { body: {} });
			assert.equal(response.status, 403, `${method} ${path}`);
		}
	});

	describe("GET /api/teams", () => {
		const ids = (body: { data: { id: number }[] }) =>
			body.data.map((team) => team.id);

		it("lists every team to a manager or an admin, the own team to an employee", async () => {
			const all = [cast.team.id, otherTeam.id];
			for (const client of [cast.admin, cast.manager, otherManager]) {
				const response = await client.get("/api/teams");
				assert.equal(response.status, 200);
				assert.equal(TeamPageSchema.safeParse(response.body).success, true);
				assert.deepEqual(ids(response.body), all);
			}
			assert.deepEqual(ids((await cast.employee.get("/api/teams")).body), [
				cast.team.id,
			]);
			assert.deepEqual(ids((await outsider.get("/api/teams")).body), []);
		});

		it("filters and paginates", async () => {
			const byManager = await cast.admin.get(
				`/api/teams?managerId=${cast.manager.user.id}`,
			);
			assert.deepEqual(ids(byManager.body), [cast.team.id]);

			const byDepartment = await cast.admin.get(
				`/api/teams?departmentId=${otherTeam.department_id}`,
			);
			assert.deepEqual(ids(byDepartment.body), [otherTeam.id]);

			const second = await cast.admin.get("/api/teams?page=2&limit=1");
			assert.deepEqual(ids(second.body), [otherTeam.id]);
			assert.equal(second.body.total, 2);

			// A filter never widens the scope of an employee.
			const hidden = await cast.employee.get(
				`/api/teams?managerId=${otherTeam.id_manager}`,
			);
			assert.deepEqual(ids(hidden.body), []);
		});

		it("rejects an unknown parameter", async () => {
			assert.equal((await cast.admin.get("/api/teams?name=x")).status, 400);
		});
	});

	describe("GET /api/teams/:teamId", () => {
		it("is readable by members, managers and admins only", async () => {
			for (const client of [
				cast.admin,
				cast.manager,
				otherManager,
				cast.employee,
			]) {
				const response = await client.get(teamUrl);
				assert.equal(response.status, 200);
				assert.equal(TeamSchema.safeParse(response.body).success, true);
			}
			assert.equal((await outsider.get(teamUrl)).status, 404);
			assert.equal(
				(await cast.employee.get(`/api/teams/${otherTeam.id}`)).status,
				404,
			);
		});

		it("answers 404 for an unknown team and 400 for a bad id", async () => {
			assert.equal((await cast.admin.get("/api/teams/999")).status, 404);
			assert.equal((await cast.admin.get("/api/teams/abc")).status, 400);
		});
	});

	describe("POST /api/teams", () => {
		const body = async () => ({
			name: "Support",
			description: "Niveau 1",
			department_id: (await createTestDepartment()).id,
			id_manager: cast.manager.user.id,
		});

		it("creates a team, audited", async () => {
			const response = await cast.admin.post("/api/teams", await body());
			assert.equal(response.status, 201);
			assert.equal(TeamSchema.safeParse(response.body).success, true);
			assert.equal(response.body.description, "Niveau 1");

			const audit = await lastAudit("team.created");
			assert.equal(audit.target_id, response.body.id);
			assert.equal(audit.actor_user_id, cast.admin.user.id);
		});

		it("refuses a manager without the role or deactivated", async () => {
			const inactive = await createTestUser({
				role: "manager",
				isActive: false,
			});
			for (const id_manager of [cast.employee.user.id, inactive.id, 999]) {
				const response = await cast.admin.post("/api/teams", {
					...(await body()),
					id_manager,
				});
				assert.equal(response.status, 400);
				assert.equal(response.body.error.code, "INVALID_MANAGER");
			}
		});

		it("refuses an unknown department or an invalid body", async () => {
			const unknown = await cast.admin.post("/api/teams", {
				...(await body()),
				department_id: 999,
			});
			assert.equal(unknown.status, 400);
			assert.equal(unknown.body.error.code, "INVALID_REFERENCE");
			assert.equal(
				(await cast.admin.post("/api/teams", { name: " " })).status,
				400,
			);
			assert.equal(await Team.count(), 2);
		});
	});

	describe("PATCH /api/teams/:teamId", () => {
		it("lets its manager and an admin edit the name and description", async () => {
			const renamed = await cast.manager.patch(teamUrl, { name: "Renamed" });
			assert.equal(renamed.status, 200);
			assert.equal(renamed.body.name, "Renamed");
			assert.equal(renamed.body.description, "Created by the tests");

			const cleared = await cast.admin.patch(teamUrl, { description: null });
			assert.equal(cleared.status, 200);
			assert.equal(cleared.body.description, null);
			assert.equal((await lastAudit("team.updated")).target_id, cast.team.id);
		});

		it("hides the team from the manager of another team", async () => {
			const response = await otherManager.patch(teamUrl, { name: "Stolen" });
			assert.equal(response.status, 404);
			assert.notEqual((await Team.findByPk(cast.team.id))?.name, "Stolen");
		});

		it("refuses to change the manager or the department", async () => {
			for (const input of [{ id_manager: 1 }, { department_id: 1 }]) {
				assert.equal((await cast.admin.patch(teamUrl, input)).status, 400);
			}
		});
	});

	describe("DELETE /api/teams/:teamId", () => {
		it("answers 409 while members remain, even deactivated", async () => {
			await User.update(
				{ is_active: false },
				{ where: { id: cast.employee.user.id } },
			);
			await User.update(
				{ team_id: null },
				{ where: { id: cast.manager.user.id } },
			);
			const response = await cast.admin.delete(teamUrl);
			assert.equal(response.status, 409);
			assert.equal(response.body.error.code, "TEAM_NOT_EMPTY");
			const row = await User.findByPk(cast.employee.user.id);
			assert.equal(row?.team_id, cast.team.id);
		});

		it("deletes an empty team, audited", async () => {
			const response = await cast.admin.delete(`/api/teams/${otherTeam.id}`);
			assert.equal(response.status, 204);
			assert.equal(await Team.findByPk(otherTeam.id), null);
			assert.equal((await lastAudit("team.deleted")).target_id, otherTeam.id);
		});

		it("answers 404 for an unknown team", async () => {
			assert.equal((await cast.admin.delete("/api/teams/999")).status, 404);
		});
	});

	describe("GET /api/teams/:teamId/members", () => {
		it("gives full profiles to its manager and an admin", async () => {
			for (const client of [cast.manager, cast.admin]) {
				const response = await client.get(`${teamUrl}/members`);
				assert.equal(response.status, 200);
				assert.equal(UserPageSchema.safeParse(response.body).success, true);
				assert.equal(response.body.total, 2);
			}
		});

		it("gives a member the summary of his active colleagues", async () => {
			await createTestUser({ teamId: cast.team.id, isActive: false });
			const response = await cast.employee.get(`${teamUrl}/members`);
			assert.equal(response.status, 200);
			assert.equal(response.body.total, 2);
			assert.deepEqual(Object.keys(response.body.data[0]), [
				"id",
				"first_name",
				"last_name",
				"role",
			]);
		});

		it("answers 404 to anyone else", async () => {
			for (const client of [otherManager, outsider]) {
				assert.equal((await client.get(`${teamUrl}/members`)).status, 404);
			}
		});
	});

	describe("GET /api/teams/:teamId/candidates", () => {
		const ids = (body: { data: { id: number }[] }) =>
			body.data.map((user) => user.id);

		it("lists the active accounts without a team, employees only for a manager", async () => {
			await createTestUser({ isActive: false });
			const forManager = await cast.manager.get(`${teamUrl}/candidates`);
			assert.equal(forManager.status, 200);
			assert.deepEqual(ids(forManager.body), [outsider.user.id]);
			assert.equal("email" in forManager.body.data[0], false);

			// The admin and the manager of the other team have no team either.
			const forAdmin = await cast.admin.get(`${teamUrl}/candidates`);
			assert.deepEqual(ids(forAdmin.body), [
				cast.admin.user.id,
				otherManager.user.id,
				outsider.user.id,
			]);
		});

		it("searches by name", async () => {
			const found = await cast.admin.get(
				`${teamUrl}/candidates?search=${outsider.user.first_name}`,
			);
			assert.deepEqual(ids(found.body), [outsider.user.id]);
		});

		it("is closed to employees and to the manager of another team", async () => {
			const path = `${teamUrl}/candidates`;
			assert.equal((await cast.employee.get(path)).status, 403);
			assert.equal((await otherManager.get(path)).status, 404);
		});
	});

	describe("POST /api/teams/:teamId/members", () => {
		const add = (client: AuthenticatedClient, user_id: number) =>
			client.post(`${teamUrl}/members`, { user_id });

		it("lets its manager add an employee, audited", async () => {
			const response = await add(cast.manager, outsider.user.id);
			assert.equal(response.status, 201);
			assert.equal(response.body.team_id, cast.team.id);
			const row = await User.findByPk(outsider.user.id);
			assert.equal(row?.team_id, cast.team.id);

			const audit = await lastAudit("team.member.added");
			assert.equal(audit.target_id, cast.team.id);
			assert.deepEqual(audit.changes, { user_id: outsider.user.id });
		});

		it("answers 409 for a user who already has a team", async () => {
			const taken = await createTestUser({ teamId: otherTeam.id });
			for (const userId of [taken.id, cast.employee.user.id]) {
				const response = await add(cast.admin, userId);
				assert.equal(response.status, 409);
				assert.equal(response.body.error.code, "USER_ALREADY_IN_TEAM");
			}
			assert.equal((await User.findByPk(taken.id))?.team_id, otherTeam.id);
		});

		it("accepts only one of two concurrent additions", async () => {
			const statuses = await Promise.all(
				[cast.team.id, otherTeam.id].map(async (teamId) => {
					const response = await cast.admin.post(
						`/api/teams/${teamId}/members`,
						{ user_id: outsider.user.id },
					);
					return response.status;
				}),
			);
			assert.deepEqual(statuses.sort(), [201, 409]);
		});

		it("hides the team from the manager of another team", async () => {
			const response = await add(otherManager, outsider.user.id);
			assert.equal(response.status, 404);
			assert.equal((await User.findByPk(outsider.user.id))?.team_id, null);
		});

		it("lets only an admin add a non-employee", async () => {
			const admin = await createTestUser({ role: "admin" });
			assert.equal((await add(cast.manager, admin.id)).status, 403);
			assert.equal((await add(cast.admin, admin.id)).status, 201);
		});

		it("refuses an unknown or deactivated account", async () => {
			const inactive = await createTestUser({ isActive: false });
			for (const userId of [inactive.id, 999]) {
				const response = await add(cast.admin, userId);
				assert.equal(response.status, 400);
				assert.equal(response.body.error.code, "INVALID_MEMBER");
			}
		});
	});

	describe("DELETE /api/teams/:teamId/members/:userId", () => {
		it("lets its manager and an admin remove a member, audited", async () => {
			const second = await createTestUser({ teamId: cast.team.id });
			for (const [client, userId] of [
				[cast.manager, cast.employee.user.id],
				[cast.admin, second.id],
			] as const) {
				const response = await client.delete(`${teamUrl}/members/${userId}`);
				assert.equal(response.status, 204);
				assert.equal((await User.findByPk(userId))?.team_id, null);
				const audit = await lastAudit("team.member.removed");
				assert.deepEqual(audit.changes, { user_id: userId });
			}
		});

		it("answers 404 for a user who is not a member", async () => {
			const response = await cast.admin.delete(
				`${teamUrl}/members/${outsider.user.id}`,
			);
			assert.equal(response.status, 404);
		});

		it("hides the team from the manager of another team", async () => {
			const response = await otherManager.delete(
				`${teamUrl}/members/${cast.employee.user.id}`,
			);
			assert.equal(response.status, 404);
			const row = await User.findByPk(cast.employee.user.id);
			assert.equal(row?.team_id, cast.team.id);
		});
	});

	describe("PATCH /api/teams/:teamId/manager", () => {
		it("moves the management rights to the new manager, audited", async () => {
			const response = await cast.admin.patch(`${teamUrl}/manager`, {
				id_manager: otherManager.user.id,
			});
			assert.equal(response.status, 200);
			assert.equal(response.body.id_manager, otherManager.user.id);
			assert.deepEqual((await lastAudit("team.manager.changed")).changes, {
				id_manager: {
					from: cast.manager.user.id,
					to: otherManager.user.id,
				},
			});

			const change = { name: "New" };
			assert.equal((await otherManager.patch(teamUrl, change)).status, 200);
			assert.equal((await cast.manager.patch(teamUrl, change)).status, 404);
		});

		it("refuses a user without the manager role", async () => {
			for (const id_manager of [outsider.user.id, cast.admin.user.id]) {
				const response = await cast.admin.patch(`${teamUrl}/manager`, {
					id_manager,
				});
				assert.equal(response.status, 400);
				assert.equal(response.body.error.code, "INVALID_MANAGER");
			}
		});

		it("answers 404 for an unknown team", async () => {
			const response = await cast.admin.patch("/api/teams/999/manager", {
				id_manager: cast.manager.user.id,
			});
			assert.equal(response.status, 404);
		});
	});
});
