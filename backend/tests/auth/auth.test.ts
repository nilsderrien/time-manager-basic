import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { createApp } from "../../src/app.js";

process.env.JWT_SECRET = "test-secret";

const tokenFor = (role: string) =>
	jwt.sign({ sub: "1", role }, "test-secret", { expiresIn: "1h" });

describe("GET /api/users protection", () => {
	let server: Server;

	before(() => {
		server = createApp(async () => {}).listen(0);
	});

	after(() => {
		server.close();
	});

	async function getUsers(token?: string) {
		const { port } = server.address() as AddressInfo;
		const response = await fetch(`http://127.0.0.1:${port}/api/users`, {
			headers: token ? { Authorization: `Bearer ${token}` } : {},
		});
		return response.status;
	}

	it("refuse une requête sans jeton (401)", async () => {
		assert.equal(await getUsers(), 401);
	});

	it("refuse un jeton invalide (401)", async () => {
		assert.equal(await getUsers("faux-jeton"), 401);
	});

	it("refuse un employé (403)", async () => {
		assert.equal(await getUsers(tokenFor("employee")), 403);
	});
});
