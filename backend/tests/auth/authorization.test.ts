/**
 * Unit tests of the authorization layer without a database: the
 * `requireRole` middleware (on a minimal Express application with fake
 * authentication) and the scope policies of domain/authorization.ts.
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import express from "express";
import {
	canAccessUser,
	canManageTeam,
} from "../../src/domain/authorization.js";
import { createRequireAuth } from "../../src/middlewares/authenticate.js";
import { requireRole } from "../../src/middlewares/authorize.js";
import { errorHandler } from "../../src/middlewares/error-handler.js";
import {
	createFakeDependencies,
	fakeTokenFor,
} from "../helpers/fake-dependencies.js";

describe("requireRole middleware", () => {
	let server: Server;
	let baseUrl: string;

	before(async () => {
		const app = express();
		const requireAuth = createRequireAuth(
			createFakeDependencies().authenticate,
		);
		app.get(
			"/managers",
			requireAuth,
			requireRole("manager", "admin"),
			(_q, r) => {
				r.json({ ok: true });
			},
		);
		// Without requireAuth first, requireRole must fail rather than allow.
		app.get("/misconfigured", requireRole("admin"), (_q, r) => {
			r.json({ ok: true });
		});
		app.use(errorHandler);
		server = await new Promise((resolve) => {
			const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
		});
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	after(() => {
		server.close();
	});

	/** GETs `path`, authenticated with the fake token of `role` if given. */
	async function get(path: string, role?: "admin" | "manager" | "employee") {
		const response = await fetch(`${baseUrl}${path}`, {
			headers: role ? { Authorization: `Bearer ${fakeTokenFor(role)}` } : {},
		});
		return { status: response.status, body: await response.json() };
	}

	it("lets the allowed roles through", async () => {
		for (const role of ["manager", "admin"] as const) {
			assert.equal((await get("/managers", role)).status, 200);
		}
	});

	it("answers 403 FORBIDDEN to another role", async () => {
		const response = await get("/managers", "employee");
		assert.equal(response.status, 403);
		assert.deepEqual(response.body, {
			error: { code: "FORBIDDEN", message: "Accès refusé" },
		});
	});

	it("answers 401 before checking the role of an anonymous caller", async () => {
		assert.equal((await get("/managers")).status, 401);
	});

	it("fails with a 500 when requireAuth did not run first", async () => {
		assert.equal((await get("/misconfigured", "admin")).status, 500);
	});

	it("refuses to build a middleware without any role", () => {
		assert.throws(() => requireRole(), /at least one role/);
	});
});

describe("scope policies", () => {
	const admin = { id: 1, role: "admin" } as const;
	const manager = { id: 2, role: "manager" } as const;
	const employee = { id: 3, role: "employee" } as const;
	const ownTeam = { id_manager: 2 };
	const otherTeam = { id_manager: 9 };

	it("canManageTeam: admin always, manager only his teams, employee never", () => {
		assert.equal(canManageTeam(admin, otherTeam), true);
		assert.equal(canManageTeam(manager, ownTeam), true);
		assert.equal(canManageTeam(manager, otherTeam), false);
		assert.equal(canManageTeam(manager, { id_manager: null }), false);
		assert.equal(canManageTeam(employee, { id_manager: 3 }), false);
	});

	it("canAccessUser: himself, an admin or the manager of the user's team", () => {
		assert.equal(canAccessUser(employee, 3, otherTeam), true);
		assert.equal(canAccessUser(employee, 4, ownTeam), false);
		assert.equal(canAccessUser(manager, 4, ownTeam), true);
		assert.equal(canAccessUser(manager, 4, otherTeam), false);
		assert.equal(canAccessUser(manager, 4, null), false);
		assert.equal(canAccessUser(admin, 4, null), true);
	});
});
