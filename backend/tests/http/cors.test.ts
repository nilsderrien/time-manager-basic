/**
 * Tests of the CORS configuration and middleware (no database): origins come
 * from CORS_ORIGINS, preflight responses allow PATCH, and unknown origins get
 * no CORS header.
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createApp } from "../../src/app.js";
import { createDependencies } from "../../src/composition-root.js";
import { loadCorsConfig } from "../../src/config/cors.js";
import { logger } from "../../src/config/logger.js";

const FRONT = "https://front.example.com";

/** Sends a request with an Origin header and returns the raw response. */
async function send(server: Server, method: string, origin: string) {
	const { port } = server.address() as AddressInfo;
	return fetch(`http://127.0.0.1:${port}/api/health`, {
		method,
		headers: {
			Origin: origin,
			"Access-Control-Request-Method": "PATCH",
		},
	});
}

describe("loadCorsConfig", () => {
	it("parses a comma-separated list of origins", () => {
		assert.deepEqual(
			loadCorsConfig({ CORS_ORIGINS: ` ${FRONT} ,http://localhost:5173,` }),
			{ allowedOrigins: [FRONT, "http://localhost:5173"] },
		);
	});

	it("defaults to the Vite dev server outside production only", () => {
		const development = loadCorsConfig({ NODE_ENV: "development" });
		assert.ok(
			Array.isArray(development.allowedOrigins) &&
				development.allowedOrigins.includes("http://localhost:5173"),
		);
		assert.deepEqual(loadCorsConfig({ NODE_ENV: "production" }), {
			allowedOrigins: [],
		});
	});

	it("supports the * wildcard", () => {
		assert.deepEqual(loadCorsConfig({ CORS_ORIGINS: "*" }), {
			allowedOrigins: "*",
		});
	});

	for (const invalid of ["front.example.com", `${FRONT}/`, "ftp://x.io"]) {
		it(`rejects the invalid origin "${invalid}"`, () => {
			assert.throws(() => loadCorsConfig({ CORS_ORIGINS: invalid }), {
				message: /CORS_ORIGINS/,
			});
		});
	}
});

describe("CORS middleware", () => {
	let server: Server;
	let wildcard: Server;

	before(() => {
		const dependencies = createDependencies();
		server = createApp(async () => {}, logger, dependencies, {
			allowedOrigins: [FRONT],
		}).listen(0);
		wildcard = createApp(async () => {}, logger, dependencies, {
			allowedOrigins: "*",
		}).listen(0);
	});

	after(() => {
		server.close();
		wildcard.close();
	});

	it("answers the preflight of an allowed origin with PATCH allowed", async () => {
		const response = await send(server, "OPTIONS", FRONT);
		assert.equal(response.status, 204);
		assert.equal(response.headers.get("access-control-allow-origin"), FRONT);
		assert.equal(
			response.headers.get("access-control-allow-credentials"),
			"true",
		);
		assert.match(
			response.headers.get("access-control-allow-methods") ?? "",
			/\bPATCH\b/,
		);
		assert.match(response.headers.get("vary") ?? "", /Origin/);
	});

	it("adds the CORS headers to regular requests of an allowed origin", async () => {
		const response = await send(server, "GET", FRONT);
		assert.equal(response.status, 200);
		assert.equal(response.headers.get("access-control-allow-origin"), FRONT);
	});

	it("gives no CORS header to an unknown origin", async () => {
		const preflight = await send(server, "OPTIONS", "https://evil.example");
		assert.equal(preflight.status, 204);
		assert.equal(preflight.headers.get("access-control-allow-origin"), null);
		assert.equal(preflight.headers.get("access-control-allow-methods"), null);

		const response = await send(server, "GET", "https://evil.example");
		assert.equal(response.headers.get("access-control-allow-origin"), null);
	});

	it("never allows credentials with the wildcard", async () => {
		const response = await send(wildcard, "OPTIONS", "https://any.example");
		assert.equal(response.headers.get("access-control-allow-origin"), "*");
		assert.equal(
			response.headers.get("access-control-allow-credentials"),
			null,
		);
		assert.match(
			response.headers.get("access-control-allow-methods") ?? "",
			/\bPATCH\b/,
		);
	});
});
