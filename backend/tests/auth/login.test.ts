/**
 * Integration test of POST /api/login against a real migrated database
 * (skipped unless DB_HOST is set). A dedicated user is created with the
 * application's scrypt hash format and removed afterwards, with the audit
 * rows written by the attempts.
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { Op } from "sequelize";
import { createApp } from "../../src/app.js";
import { hashPassword } from "../../src/infrastructure/security/password.js";
import {
	AuditLog,
	User,
} from "../../src/infrastructure/sequelize/models/index.js";
import { sequelize } from "../../src/infrastructure/sequelize/sequelize.js";

const EMAIL = "login.integration@test.local";
const PASSWORD = "Password123!";

/** Sends a login request to the test server. */
async function login(server: Server, email: string, password: string) {
	const { port } = server.address() as AddressInfo;
	const response = await fetch(`http://127.0.0.1:${port}/api/login`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ email, password }),
	});
	return { status: response.status, body: await response.json() };
}

describe("POST /api/login", { skip: !process.env.DB_HOST }, () => {
	let server: Server;
	let userId: number;
	const startedAt = new Date();

	before(async () => {
		process.env.JWT_SECRET ??= "test-only-secret";
		await User.destroy({ where: { email: EMAIL } });
		const user = await User.create({
			first_name: "Login",
			last_name: "Test",
			email: EMAIL,
			password: await hashPassword(PASSWORD),
			role: "manager",
			contract_start_date: "2026-01-01",
		});
		userId = user.id;
		server = createApp().listen(0);
	});

	after(async () => {
		server.close();
		// Audit rows of this test: those about the user, and the anonymous
		// failure of the unknown email.
		await AuditLog.destroy({
			where: {
				[Op.or]: [
					{ target_id: userId, target_type: "user" },
					{ action: "auth.login.failed", target_id: null },
				],
				created_at: { [Op.gte]: startedAt },
			},
		});
		await User.destroy({ where: { email: EMAIL } });
		await sequelize.close();
	});

	it("returns a token for valid credentials, whatever the email case", async () => {
		const response = await login(server, EMAIL.toUpperCase(), PASSWORD);
		assert.equal(response.status, 200);
		assert.equal(response.body.role, "manager");
		assert.equal(typeof response.body.token, "string");

		const audit = await AuditLog.findOne({
			where: { action: "auth.login.succeeded", target_id: userId },
		});
		assert.equal(audit?.actor_user_id, userId);
	});

	it("returns 401 for a wrong password", async () => {
		const response = await login(server, EMAIL, "wrong-password");
		assert.equal(response.status, 401);
		assert.equal(response.body.error.code, "INVALID_CREDENTIALS");

		const audit = await AuditLog.findOne({
			where: { action: "auth.login.failed", target_id: userId },
		});
		assert.equal(audit?.gravity, "medium");
		assert.equal(audit?.actor_user_id, null);
	});

	it("returns 401 for an unknown email", async () => {
		const response = await login(server, "nobody@test.local", PASSWORD);
		assert.equal(response.status, 401);
	});
});
