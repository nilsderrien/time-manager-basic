import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createApp } from "../../src/app.js";
import { logger } from "../../src/config/logger.js";
import type { AuditLogListFilters } from "../../src/domain/repositories/audit-log.repository.js";
import { ListAuditLogsQuery } from "../../src/usecases/queries/list-audit-logs.query.js";
import {
	createFakeDependencies,
	fakeTokenFor,
} from "../helpers/fake-dependencies.js";

describe("GET /api/audit-logs", () => {
	let server: Server;
	const receivedFilters: AuditLogListFilters[] = [];

	before(() => {
		const listAuditLogs = new ListAuditLogsQuery({
			create: async () => {},
			list: async (filters) => {
				receivedFilters.push(filters);
				return { rows: [], total: 0 };
			},
		});
		server = createApp(
			async () => {},
			logger,
			createFakeDependencies({ listAuditLogs }),
		).listen(0);
	});

	after(() => {
		server.close();
	});

	async function get(path: string, role?: "admin" | "manager" | "employee") {
		const { port } = server.address() as AddressInfo;
		const response = await fetch(`http://127.0.0.1:${port}/api${path}`, {
			headers: role
				? { Authorization: `Bearer ${fakeTokenFor(role)}` }
				: undefined,
		});
		return { status: response.status, body: await response.json() };
	}

	it("requires authentication before validating the query", async () => {
		const response = await get("/audit-logs?page=invalid");

		assert.equal(response.status, 401);
		assert.equal(response.body.error.code, "UNAUTHORIZED");
	});

	for (const role of ["manager", "employee"] as const) {
		it(`returns 403 to ${role} before validating the query`, async () => {
			const response = await get("/audit-logs?page=invalid", role);

			assert.equal(response.status, 403);
			assert.equal(response.body.error.code, "FORBIDDEN");
		});
	}

	it("validates the query and passes parsed filters to the use case", async () => {
		const response = await get(
			"/audit-logs?actorId=3&action=user.updated&resourceType=user&resourceId=8&gravity=high&from=2026-12-01T00%3A00%3A00Z&to=2026-12-31T23%3A59%3A59Z&page=2&limit=10",
			"admin",
		);

		assert.equal(response.status, 200);
		assert.deepEqual(response.body, {
			data: [],
			page: 2,
			limit: 10,
			total: 0,
		});
		assert.deepEqual(receivedFilters, [
			{
				actorId: 3,
				action: "user.updated",
				resourceType: "user",
				resourceId: 8,
				gravity: "high",
				from: "2026-12-01T00:00:00Z",
				to: "2026-12-31T23:59:59Z",
				page: 2,
				limit: 10,
			},
		]);
	});

	it("rejects invalid filters for an admin", async () => {
		const response = await get("/audit-logs?page=invalid", "admin");

		assert.equal(response.status, 400);
		assert.equal(response.body.error.code, "INVALID_REQUEST_QUERY");
	});

	it("rejects an unsupported gravity for an admin", async () => {
		const response = await get("/audit-logs?gravity=urgent", "admin");

		assert.equal(response.status, 400);
		assert.equal(response.body.error.code, "INVALID_REQUEST_QUERY");
	});
});
