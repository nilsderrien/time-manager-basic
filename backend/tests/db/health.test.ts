/**
 * Tests of GET /api/health and GET /api/health/db with stubbed probes, plus a check against a real
 * migrated database when DB_HOST is set (see tests/db/models.test.ts).
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createApp } from "../../src/app.js";
import {
	checkDatabase,
	sequelize,
} from "../../src/infrastructure/sequelize/sequelize.js";

async function get(server: Server, path: string) {
	const { port } = server.address() as AddressInfo;
	const response = await fetch(`http://127.0.0.1:${port}${path}`);
	return { status: response.status, body: await response.json() };
}

describe("GET /api/health", () => {
	let server: Server;

	before(() => {
		// The liveness check must not depend on the database: the probe fails.
		server = createApp(async () => {
			throw new Error("down");
		}).listen(0);
	});

	after(() => {
		server.close();
	});

	it("returns 200 without querying the database", async () => {
		const res = await get(server, "/api/health");
		assert.equal(res.status, 200);
		assert.deepEqual(res.body, { status: "ok" });
	});
});

describe("GET /api/health/db", () => {
	let ok: Server;
	let ko: Server;

	before(() => {
		ok = createApp(async () => {}).listen(0);
		ko = createApp(async () => {
			throw new Error("down");
		}).listen(0);
	});

	after(() => {
		ok.close();
		ko.close();
	});

	it("returns 200 when the database is reachable", async () => {
		const res = await get(ok, "/api/health/db");
		assert.equal(res.status, 200);
		assert.equal(res.body.database, "up");
	});

	it("returns 503 when the database is unreachable", async () => {
		const res = await get(ko, "/api/health/db");
		assert.equal(res.status, 503);
		assert.equal(res.body.database, "down");
	});
});

describe("real database access", { skip: !process.env.DB_HOST }, () => {
	after(() => sequelize.close());

	it("answers SELECT 1 and has the migrated schema", async () => {
		await checkDatabase();
		const [rows] = await sequelize.query(
			"SELECT to_regclass('public.users') AS users, to_regclass('public.leave_requests') AS leave_requests",
		);
		const [row] = rows as Array<{
			users: string | null;
			leave_requests: string | null;
		}>;
		assert.ok(row?.users);
		assert.ok(row?.leave_requests);
	});
});
