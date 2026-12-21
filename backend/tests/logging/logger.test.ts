import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import { describe, it } from "node:test";
import { createApp } from "../../src/app.js";
import { createLogger } from "../../src/config/logger.js";
import {
	createFakeDependencies,
	fakeTokenFor,
} from "../helpers/fake-dependencies.js";

describe("structured logging", () => {
	it("logs HTTP requests without query strings or sensitive values", async () => {
		const lines: string[] = [];
		const destination = new Writable({
			write(chunk, _encoding, callback) {
				lines.push(chunk.toString());
				callback();
			},
		});
		const testLogger = createLogger("debug", destination);
		// A use case failing unexpectedly answers 500, which is not logged.
		const dependencies = createFakeDependencies();
		const failing = {
			execute: async () => {
				throw new Error("unexpected failure");
			},
		} as unknown as typeof dependencies.users.createUser;
		const server = createApp(async () => {}, testLogger, {
			...dependencies,
			users: { ...dependencies.users, createUser: failing },
		}).listen(0);

		try {
			const { port } = server.address() as AddressInfo;
			const response = await fetch(
				`http://127.0.0.1:${port}/missing?token=query-secret`,
				{
					headers: {
						authorization: "Bearer header-secret",
						cookie: "session=cookie-secret",
					},
				},
			);
			await response.text();
			const unimplementedResponse = await fetch(
				`http://127.0.0.1:${port}/api/users`,
				{
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						// The route requires a manager or an admin.
						Authorization: `Bearer ${fakeTokenFor("admin")}`,
					},
					body: JSON.stringify({
						first_name: "Ada",
						last_name: "Lovelace",
						email: "ada@example.com",
						contract_start_date: "2026-01-01",
					}),
				},
			);
			assert.equal(unimplementedResponse.status, 500);

			await new Promise<void>((resolve, reject) => {
				testLogger.flush((error) => {
					if (error) {
						reject(error);
						return;
					}
					resolve();
				});
			});

			const entries = lines.map((line) => JSON.parse(line));
			const requestLog = entries.find((entry) => entry.req?.method === "GET");

			assert.ok(requestLog);
			assert.equal(requestLog.req.url, "/missing");
			assert.equal(requestLog.res.statusCode, 404);
			assert.equal(requestLog.req.headers, undefined);
			assert.equal(entries.length, 1);
			assert.ok(
				!lines.join("").includes("query-secret") &&
					!lines.join("").includes("header-secret") &&
					!lines.join("").includes("cookie-secret") &&
					!lines.join("").includes(fakeTokenFor("admin")),
			);
		} finally {
			await new Promise<void>((resolve, reject) => {
				server.close((error) => {
					if (error) {
						reject(error);
						return;
					}
					resolve();
				});
			});
		}
	});

	it("filters entries below the configured level", async () => {
		const lines: string[] = [];
		const destination = new Writable({
			write(chunk, _encoding, callback) {
				lines.push(chunk.toString());
				callback();
			},
		});
		const testLogger = createLogger("info", destination);

		testLogger.debug("not visible");
		testLogger.info("visible");

		await new Promise<void>((resolve, reject) => {
			testLogger.flush((error) => {
				if (error) {
					reject(error);
					return;
				}
				resolve();
			});
		});

		assert.equal(lines.length, 1);
		assert.equal(JSON.parse(lines[0]).msg, "visible");
	});

	it("redacts common sensitive fields", async () => {
		const lines: string[] = [];
		const destination = new Writable({
			write(chunk, _encoding, callback) {
				lines.push(chunk.toString());
				callback();
			},
		});
		const testLogger = createLogger("debug", destination);

		testLogger.info(
			{
				password: "password-secret",
				credentials: {
					token: "token-secret",
					accessToken: "access-token-secret",
					secret: "secret-value",
				},
			},
			"Sensitive fields",
		);

		await new Promise<void>((resolve, reject) => {
			testLogger.flush((error) => {
				if (error) {
					reject(error);
					return;
				}
				resolve();
			});
		});

		assert.ok(lines[0]);
		const entry = JSON.parse(lines[0]);
		assert.equal(entry.password, "[REDACTED]");
		assert.equal(entry.credentials.token, "[REDACTED]");
		assert.equal(entry.credentials.accessToken, "[REDACTED]");
		assert.equal(entry.credentials.secret, "[REDACTED]");
		assert.ok(!lines[0].includes("password-secret"));
		assert.ok(!lines[0].includes("token-secret"));
		assert.ok(!lines[0].includes("access-token-secret"));
		assert.ok(!lines[0].includes("secret-value"));
	});
});
