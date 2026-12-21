/**
 * Integration tests of the users routes on the test database (skipped unless
 * DB_HOST and NODE_ENV=test are set): GET/POST /api/users and
 * GET/PATCH/DELETE /api/users/:userId, with the rights matrix, the manager
 * perimeter (404 outside it), the duplicate email (409), the temporary
 * password and the soft deletion.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { UserPageSchema, UserSchema } from "@time-manager/contracts/users";
import { createApp } from "../../src/app.js";
import { createDependencies } from "../../src/composition-root.js";
import { logger } from "../../src/config/logger.js";
import { InMemoryTemporaryPasswordNotifier } from "../../src/infrastructure/notifications/in-memory-temporary-password-notifier.js";
import {
	AuditLog,
	RefreshToken,
	User,
} from "../../src/infrastructure/sequelize/models/index.js";
import { authenticate, loginAllRoles } from "../helpers/auth.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import {
	createTestTeam,
	createTestUser,
	TEST_PASSWORD,
} from "../helpers/factories.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

const NEW_EMPLOYEE = {
	first_name: "Ada",
	last_name: "Lovelace",
	email: "ada@example.com",
	phone_number: "0600000000",
	contract_start_date: "2026-02-01",
};

describe("users routes on the database", databaseSuite, () => {
	useTestDatabase();
	const notifier = new InMemoryTemporaryPasswordNotifier();
	let server: TestServer;
	let cast: Awaited<ReturnType<typeof loginAllRoles>>;

	before(async () => {
		server = await startTestServer(
			createApp(
				async () => {},
				logger,
				createDependencies({ temporaryPasswordNotifier: notifier }),
			),
		);
	});

	after(() => server.close());

	beforeEach(async () => {
		notifier.messages.length = 0;
		cast = await loginAllRoles(server);
	});

	/** An employee of another manager's team. */
	async function outsider() {
		const otherManager = await createTestUser({ role: "manager" });
		const otherTeam = await createTestTeam(otherManager.id);
		return createTestUser({ teamId: otherTeam.id });
	}

	describe("GET /api/users", () => {
		it("gives an admin a validated page of every user", async () => {
			const response = await cast.admin.get("/api/users?limit=2");
			assert.equal(response.status, 200);
			assert.equal(UserPageSchema.safeParse(response.body).success, true);
			assert.equal(response.body.total, 3);
			assert.equal(response.body.data.length, 2);
			assert.ok(!JSON.stringify(response.body).includes('"password"'));
		});

		it("limits a manager to the members of his teams", async () => {
			const stranger = await outsider();
			const response = await cast.manager.get("/api/users");
			assert.equal(response.status, 200);
			const ids = response.body.data.map((user: { id: number }) => user.id);
			assert.ok(ids.includes(cast.employee.user.id));
			assert.ok(!ids.includes(stranger.id));
			assert.ok(!ids.includes(cast.admin.user.id));
		});

		it("filters by search, role, team and activity", async () => {
			await createTestUser({ teamId: cast.team.id, isActive: false });
			const byRole = await cast.admin.get("/api/users?role=manager");
			assert.equal(byRole.body.total, 1);
			const byTeam = await cast.admin.get(`/api/users?teamId=${cast.team.id}`);
			assert.equal(byTeam.body.total, 3);
			const inactive = await cast.admin.get("/api/users?isActive=false");
			assert.equal(inactive.body.total, 1);
			const search = await cast.admin.get(
				`/api/users?search=${encodeURIComponent(cast.employee.user.email.toUpperCase())}`,
			);
			assert.equal(search.body.total, 1);
			const department = await cast.admin.get(
				`/api/users?departmentId=${cast.team.department_id}`,
			);
			assert.equal(department.body.total, 3);
		});

		it("returns 400 for an invalid query", async () => {
			assert.equal((await cast.admin.get("/api/users?limit=0")).status, 400);
			assert.equal((await cast.admin.get("/api/users?role=boss")).status, 400);
		});

		it("returns 401 without token and 403 to an employee", async () => {
			assert.equal((await server.request("GET", "/api/users")).status, 401);
			assert.equal((await cast.employee.get("/api/users")).status, 403);
		});
	});

	describe("POST /api/users", () => {
		it("creates an employee for a manager with a temporary password", async () => {
			const response = await cast.manager.post("/api/users", {
				...NEW_EMPLOYEE,
				team_id: cast.team.id,
			});
			assert.equal(response.status, 201);
			assert.equal(UserSchema.safeParse(response.body).success, true);
			assert.equal(response.body.role, "employee");
			assert.equal(response.body.must_change_password, true);

			const sent = notifier.lastMessageTo("ada@example.com");
			assert.ok(sent);
			const login = await server.request("POST", "/api/auth/login", {
				body: { email: "ada@example.com", password: sent.temporaryPassword },
			});
			assert.equal(login.status, 200);
			assert.equal(login.body.user.must_change_password, true);
			assert.equal(
				await AuditLog.count({ where: { action: "user.created" } }),
				1,
			);
		});

		it("lets an admin create a manager", async () => {
			const response = await cast.admin.post("/api/users", {
				...NEW_EMPLOYEE,
				role: "manager",
			});
			assert.equal(response.status, 201);
			assert.equal(response.body.role, "manager");
		});

		it("returns 403 for a manager creating a manager or outside his teams", async () => {
			const stranger = await outsider();
			const asManager = await cast.manager.post("/api/users", {
				...NEW_EMPLOYEE,
				team_id: cast.team.id,
				role: "manager",
			});
			assert.equal(asManager.status, 403);
			const elsewhere = await cast.manager.post("/api/users", {
				...NEW_EMPLOYEE,
				team_id: stranger.team_id,
			});
			assert.equal(elsewhere.status, 403);
			assert.equal(
				await User.count({ where: { email: "ada@example.com" } }),
				0,
			);
		});

		it("returns 409 for a duplicate email, whatever the case", async () => {
			const email = cast.employee.user.email.toUpperCase();
			const response = await cast.admin.post("/api/users", {
				...NEW_EMPLOYEE,
				email,
			});
			assert.equal(response.status, 409);
		});

		it("returns 400, 401 and 403", async () => {
			assert.equal(
				(await cast.admin.post("/api/users", { email: "nope" })).status,
				400,
			);
			assert.equal(
				(await server.request("POST", "/api/users", { body: NEW_EMPLOYEE }))
					.status,
				401,
			);
			assert.equal(
				(await cast.employee.post("/api/users", NEW_EMPLOYEE)).status,
				403,
			);
		});
	});

	describe("GET /api/users/:userId", () => {
		it("allows himself, his manager and an admin", async () => {
			const id = cast.employee.user.id;
			for (const client of [cast.employee, cast.manager, cast.admin]) {
				const response = await client.get(`/api/users/${id}`);
				assert.equal(response.status, 200);
				assert.equal(UserSchema.safeParse(response.body).success, true);
			}
		});

		it("returns 404, not 403, outside the scope or for a missing user", async () => {
			const stranger = await outsider();
			assert.equal(
				(await cast.manager.get(`/api/users/${stranger.id}`)).status,
				404,
			);
			assert.equal(
				(await cast.employee.get(`/api/users/${cast.manager.user.id}`)).status,
				404,
			);
			assert.equal((await cast.admin.get("/api/users/999999")).status, 404);
		});

		it("returns 400 for an invalid id and 401 without token", async () => {
			assert.equal((await cast.admin.get("/api/users/abc")).status, 400);
			assert.equal((await server.request("GET", "/api/users/1")).status, 401);
		});
	});

	describe("PATCH /api/users/:userId", () => {
		it("lets a manager edit an employee of his team", async () => {
			const response = await cast.manager.patch(
				`/api/users/${cast.employee.user.id}`,
				{ phone_number: "0611111111" },
			);
			assert.equal(response.status, 200);
			assert.equal(response.body.phone_number, "0611111111");
		});

		it("lets only an admin change a role", async () => {
			const path = `/api/users/${cast.employee.user.id}`;
			assert.equal(
				(await cast.manager.patch(path, { role: "manager" })).status,
				403,
			);
			const response = await cast.admin.patch(path, { role: "manager" });
			assert.equal(response.status, 200);
			assert.equal(response.body.role, "manager");
			assert.equal(
				await AuditLog.count({ where: { action: "user.role.changed" } }),
				1,
			);
		});

		it("returns 404 outside the perimeter, 403 for an outside team", async () => {
			const stranger = await outsider();
			assert.equal(
				(
					await cast.manager.patch(`/api/users/${stranger.id}`, {
						last_name: "X",
					})
				).status,
				404,
			);
			assert.equal(
				(
					await cast.manager.patch(`/api/users/${cast.employee.user.id}`, {
						team_id: stranger.team_id,
					})
				).status,
				403,
			);
		});

		it("returns 400, 401, 403 and 409", async () => {
			const path = `/api/users/${cast.employee.user.id}`;
			assert.equal(
				(await cast.admin.patch(path, { email: "nope" })).status,
				400,
			);
			assert.equal(
				(await server.request("PATCH", path, { body: { last_name: "X" } }))
					.status,
				401,
			);
			assert.equal(
				(await cast.employee.patch(path, { last_name: "X" })).status,
				403,
			);
			const conflict = await cast.admin.patch(path, {
				email: cast.admin.user.email,
			});
			assert.equal(conflict.status, 409);
		});
	});

	describe("DELETE /api/users/:userId", () => {
		it("deactivates without deleting and revokes the sessions at once", async () => {
			const id = cast.employee.user.id;
			const response = await cast.manager.delete(`/api/users/${id}`);
			assert.equal(response.status, 204);

			const row = await User.findByPk(id);
			assert.equal(row?.is_active, false);
			assert.equal(
				await RefreshToken.count({ where: { user_id: id, revoked_at: null } }),
				0,
			);
			assert.equal(
				await AuditLog.count({ where: { action: "user.deactivated" } }),
				1,
			);
			// The access token already issued stops working immediately.
			assert.equal((await cast.employee.get("/api/auth/me")).status, 401);
			const login = await server.request("POST", "/api/auth/login", {
				body: { email: cast.employee.user.email, password: TEST_PASSWORD },
			});
			assert.equal(login.status, 401);
		});

		it("reactivates a deactivated user, who can log in again", async () => {
			const id = cast.employee.user.id;
			await cast.manager.delete(`/api/users/${id}`);
			const path = `/api/users/${id}/status`;
			const response = await cast.manager.patch(path, { is_active: true });
			assert.equal(response.status, 200);
			assert.equal(response.body.is_active, true);
			assert.equal(
				await AuditLog.count({ where: { action: "user.activated" } }),
				1,
			);
			const login = await server.request("POST", "/api/auth/login", {
				body: { email: cast.employee.user.email, password: TEST_PASSWORD },
			});
			assert.equal(login.status, 200);
			assert.equal(
				(await cast.manager.patch(path, { is_active: "x" })).status,
				400,
			);
			assert.equal(
				(await cast.employee.patch(path, { is_active: true })).status,
				403,
			);
			assert.equal(
				(await server.request("PATCH", path, { body: {} })).status,
				401,
			);
			const stranger = await outsider();
			assert.equal(
				(
					await cast.manager.patch(`/api/users/${stranger.id}/status`, {
						is_active: true,
					})
				).status,
				404,
			);
		});

		it("returns 404 outside the perimeter and 403 on himself", async () => {
			const stranger = await outsider();
			assert.equal(
				(await cast.manager.delete(`/api/users/${stranger.id}`)).status,
				404,
			);
			assert.equal(
				(await cast.admin.delete(`/api/users/${cast.admin.user.id}`)).status,
				403,
			);
			assert.equal((await User.findByPk(stranger.id))?.is_active, true);
		});

		it("returns 401 without token and 403 to an employee", async () => {
			const path = `/api/users/${cast.manager.user.id}`;
			assert.equal((await server.request("DELETE", path)).status, 401);
			const employee = await authenticate(server, cast.employee.user);
			assert.equal((await employee.delete(path)).status, 403);
		});
	});
});
