/**
 * HTTP tests of POST /api/users without a database (fake dependencies):
 * authentication and role are checked before the body validation, then the
 * body is validated before reaching the (not yet implemented) handler.
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createApp } from "../../src/app.js";
import { logger } from "../../src/config/logger.js";
import type { UserRole } from "../../src/domain/entities/user.js";
import {
	createFakeDependencies,
	fakeTokenFor,
} from "../helpers/fake-dependencies.js";

/** POSTs `body` to /api/users as `role` (anonymous when omitted). */
async function post(server: Server, body: unknown, role?: UserRole) {
	const { port } = server.address() as AddressInfo;
	const response = await fetch(`http://127.0.0.1:${port}/api/users`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			...(role ? { Authorization: `Bearer ${fakeTokenFor(role)}` } : {}),
		},
		body: JSON.stringify(body),
	});
	return { status: response.status, body: await response.json() };
}

describe("POST /api/users request validation", () => {
	let server: Server;

	before(() => {
		server = createApp(async () => {}, logger, createFakeDependencies()).listen(
			0,
		);
	});

	after(() => {
		server.close();
	});

	it("returns 401 to an anonymous caller, even with an invalid body", async () => {
		const response = await post(server, { email: "not-an-email" });
		assert.equal(response.status, 401);
		assert.equal(response.body.error.code, "UNAUTHORIZED");
	});

	it("returns 403 to an employee", async () => {
		const response = await post(server, {}, "employee");
		assert.equal(response.status, 403);
		assert.equal(response.body.error.code, "FORBIDDEN");
	});

	it("returns validation details for an invalid request body", async () => {
		const response = await post(
			server,
			{ first_name: "", email: "not-an-email" },
			"manager",
		);

		assert.equal(response.status, 400);
		assert.equal(response.body.error.code, "INVALID_REQUEST_BODY");
		assert.ok(Array.isArray(response.body.error.details));
	});

	it("passes a valid request body to the route handler", async () => {
		const response = await post(
			server,
			{
				first_name: "Ada",
				last_name: "Lovelace",
				email: "ada@example.com",
				contract_start_date: "2026-01-01",
			},
			"admin",
		);

		assert.equal(response.status, 501);
		assert.equal(response.body.error.code, "NOT_IMPLEMENTED");
	});
});
