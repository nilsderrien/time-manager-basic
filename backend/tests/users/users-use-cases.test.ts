/**
 * Unit tests of the users use cases on in-memory fakes: scope rules of the
 * rights matrix, role changes, temporary password and soft deletion.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { AuditEntry } from "../../src/domain/audit.js";
import type { Actor } from "../../src/domain/authorization.js";
import { ForbiddenError, NotFoundError } from "../../src/domain/errors.js";
import { InMemoryTemporaryPasswordNotifier } from "../../src/infrastructure/notifications/in-memory-temporary-password-notifier.js";
import { ActivateUserCommand } from "../../src/usecases/commands/activate-user.command.js";
import { CreateUserCommand } from "../../src/usecases/commands/create-user.command.js";
import { DeactivateUserCommand } from "../../src/usecases/commands/deactivate-user.command.js";
import { UpdateUserCommand } from "../../src/usecases/commands/update-user.command.js";
import { GetUserQuery } from "../../src/usecases/queries/get-user.query.js";
import { ListUsersQuery } from "../../src/usecases/queries/list-users.query.js";
import {
	immediateTransactions,
	memoryRefreshTokenRepository,
	sequentialOpaqueTokens,
} from "../helpers/memory-sessions.js";
import { memoryUserRepository, userRecord } from "../helpers/memory-users.js";

const admin: Actor = { id: 1, role: "admin" };
const manager: Actor = { id: 2, role: "manager" };
const otherManager: Actor = { id: 20, role: "manager" };
const employee: Actor = { id: 3, role: "employee" };

/** Team 10 is led by `manager`, team 11 by `otherManager`. */
function setup() {
	const users = memoryUserRepository(
		[
			userRecord({ id: 1, role: "admin", email: "admin@x.test" }),
			userRecord({ id: 2, role: "manager", team_id: 10, email: "m@x.test" }),
			userRecord({
				id: 3,
				team_id: 10,
				first_name: "Eve",
				email: "eve@x.test",
			}),
			userRecord({
				id: 4,
				team_id: 10,
				first_name: "Bob",
				email: "bob@x.test",
			}),
			userRecord({ id: 5, team_id: 11, email: "far@x.test" }),
			userRecord({ id: 20, role: "manager", team_id: 11, email: "m2@x.test" }),
		],
		[
			[10, 2],
			[11, 20],
		],
	);
	const audit: AuditEntry[] = [];
	const auditTrail = {
		record: async (entry: AuditEntry) => void audit.push(entry),
	};
	const notifier = new InMemoryTemporaryPasswordNotifier();
	const refreshTokens = memoryRefreshTokenRepository();
	return {
		users,
		audit,
		notifier,
		refreshTokens,
		list: new ListUsersQuery(users),
		get: new GetUserQuery(users),
		create: new CreateUserCommand({
			users,
			passwords: {
				hash: async (value) => `hashed:${value}`,
				verify: async () => false,
			},
			opaqueTokens: sequentialOpaqueTokens(),
			notifier,
			transactions: immediateTransactions,
			audit: auditTrail,
		}),
		update: new UpdateUserCommand({
			users,
			transactions: immediateTransactions,
			audit: auditTrail,
		}),
		activate: new ActivateUserCommand({
			users,
			transactions: immediateTransactions,
			audit: auditTrail,
		}),
		deactivate: new DeactivateUserCommand({
			users,
			refreshTokens,
			transactions: immediateTransactions,
			clock: () => new Date("2026-06-01T08:00:00Z"),
			audit: auditTrail,
		}),
	};
}

const newEmployee = {
	first_name: "Ada",
	last_name: "Lovelace",
	email: "ada@x.test",
	contract_start_date: "2026-02-01",
};

describe("ListUsersQuery", () => {
	let ctx: ReturnType<typeof setup>;
	beforeEach(() => {
		ctx = setup();
	});

	it("gives an admin every user, paginated", async () => {
		const page = await ctx.list.execute(admin, { page: 2, limit: 4 });
		assert.equal(page.total, 6);
		assert.equal(page.data.length, 2);
		assert.deepEqual([page.page, page.limit], [2, 4]);
	});

	it("limits a manager to the members of his teams", async () => {
		const page = await ctx.list.execute(manager, { page: 1, limit: 20 });
		assert.deepEqual(page.data.map((user) => user.id).sort(), [2, 3, 4]);
	});

	it("applies the filters inside the manager scope", async () => {
		const page = await ctx.list.execute(manager, {
			page: 1,
			limit: 20,
			search: "EVE",
			teamId: 11,
		});
		assert.equal(page.total, 0);
		const found = await ctx.list.execute(manager, {
			page: 1,
			limit: 20,
			search: "EVE",
		});
		assert.deepEqual(
			found.data.map((user) => user.id),
			[3],
		);
	});

	it("returns an empty page to a manager without team", async () => {
		const page = await ctx.list.execute(
			{ id: 99, role: "manager" },
			{ page: 1, limit: 20 },
		);
		assert.deepEqual(page.data, []);
		assert.equal(page.total, 0);
	});
});

describe("GetUserQuery", () => {
	const ctx = setup();

	it("allows himself, the team manager and an admin", async () => {
		assert.equal((await ctx.get.execute(employee, 3)).id, 3);
		assert.equal((await ctx.get.execute(manager, 3)).id, 3);
		assert.equal((await ctx.get.execute(admin, 3)).id, 3);
	});

	it("answers not found, not forbidden, outside the scope", async () => {
		await assert.rejects(ctx.get.execute(employee, 4), NotFoundError);
		await assert.rejects(ctx.get.execute(otherManager, 3), NotFoundError);
		await assert.rejects(ctx.get.execute(admin, 999), NotFoundError);
	});
});

describe("CreateUserCommand", () => {
	let ctx: ReturnType<typeof setup>;
	beforeEach(() => {
		ctx = setup();
	});

	it("lets a manager create an employee in his team with a temporary password", async () => {
		const user = await ctx.create.execute(manager, {
			...newEmployee,
			team_id: 10,
		});
		assert.equal(user.role, "employee");
		assert.equal(user.must_change_password, true);
		const sent = ctx.notifier.lastMessageTo("ada@x.test");
		assert.ok(sent?.temporaryPassword);
		assert.equal(
			ctx.users.passwordHashes.get(user.id),
			`hashed:${sent.temporaryPassword}`,
		);
		assert.equal(ctx.audit[0]?.action, "user.created");
	});

	it("refuses a manager a team he does not lead, no team, or another role", async () => {
		await assert.rejects(
			ctx.create.execute(manager, { ...newEmployee, team_id: 11 }),
			ForbiddenError,
		);
		await assert.rejects(
			ctx.create.execute(manager, newEmployee),
			ForbiddenError,
		);
		await assert.rejects(
			ctx.create.execute(manager, {
				...newEmployee,
				team_id: 10,
				role: "manager",
			}),
			ForbiddenError,
		);
	});

	it("refuses an employee and lets an admin create any role", async () => {
		await assert.rejects(
			ctx.create.execute(employee, newEmployee),
			ForbiddenError,
		);
		const user = await ctx.create.execute(admin, {
			...newEmployee,
			role: "manager",
		});
		assert.equal(user.role, "manager");
	});

	it("keeps the account when the delivery fails and audits it", async () => {
		ctx.notifier.sendTemporaryPassword = async () => {
			throw new Error("smtp down");
		};
		const user = await ctx.create.execute(admin, newEmployee);
		assert.ok(ctx.users.rows.some((row) => row.id === user.id));
		assert.equal(
			ctx.audit.at(-1)?.action,
			"user.temporary_password.notification_failed",
		);
	});
});

describe("UpdateUserCommand", () => {
	let ctx: ReturnType<typeof setup>;
	beforeEach(() => {
		ctx = setup();
	});

	it("lets a manager edit an employee of his team", async () => {
		const user = await ctx.update.execute(manager, 3, { phone_number: "0600" });
		assert.equal(user.phone_number, "0600");
	});

	it("answers not found for an employee outside the manager's teams", async () => {
		await assert.rejects(
			ctx.update.execute(manager, 5, { phone_number: "1" }),
			NotFoundError,
		);
	});

	it("refuses a manager a role change or a move to another team", async () => {
		await assert.rejects(
			ctx.update.execute(manager, 3, { role: "manager" }),
			ForbiddenError,
		);
		await assert.rejects(
			ctx.update.execute(manager, 3, { team_id: 11 }),
			ForbiddenError,
		);
	});

	it("lets an admin change a role, audited as high gravity", async () => {
		const user = await ctx.update.execute(admin, 3, { role: "manager" });
		assert.equal(user.role, "manager");
		assert.equal(ctx.audit[0]?.action, "user.role.changed");
		assert.equal(ctx.audit[0]?.gravity, "high");
	});

	it("refuses an employee", async () => {
		await assert.rejects(
			ctx.update.execute(employee, 3, { phone_number: "1" }),
			NotFoundError,
		);
	});
});

describe("DeactivateUserCommand", () => {
	let ctx: ReturnType<typeof setup>;
	beforeEach(() => {
		ctx = setup();
	});

	it("deactivates without deleting, revokes the sessions and audits", async () => {
		let revokedFor: number | null = null;
		ctx.refreshTokens.revokeAllForUser = async (userId) => {
			revokedFor = userId;
			return 2;
		};
		await ctx.deactivate.execute(manager, 3);
		assert.equal(ctx.users.rows.find((row) => row.id === 3)?.is_active, false);
		assert.equal(revokedFor, 3);
		assert.equal(ctx.audit[0]?.action, "user.deactivated");
	});

	it("refuses to deactivate himself and hides out-of-scope users", async () => {
		await assert.rejects(ctx.deactivate.execute(admin, 1), ForbiddenError);
		await assert.rejects(ctx.deactivate.execute(manager, 5), NotFoundError);
		await assert.rejects(ctx.deactivate.execute(employee, 4), NotFoundError);
	});
});

describe("ActivateUserCommand", () => {
	it("reactivates a deactivated user in scope and audits it", async () => {
		const ctx = setup();
		await ctx.deactivate.execute(manager, 3);
		const user = await ctx.activate.execute(manager, 3);
		assert.equal(user.is_active, true);
		assert.equal(ctx.audit.at(-1)?.action, "user.activated");
	});

	it("hides out-of-scope users and refuses employees", async () => {
		const ctx = setup();
		await assert.rejects(ctx.activate.execute(manager, 5), NotFoundError);
		await assert.rejects(ctx.activate.execute(employee, 4), NotFoundError);
	});
});
