/**
 * Tests of the Zod validation middlewares on a minimal Express app (no
 * database): params and query are coerced, defaulted, typed and rejected with
 * the API error format when invalid, and the `onInvalid` hook of
 * validateBody runs before the 400 (used by the password reset, KAN-99).
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import {
	idParamsSchema,
	PaginationQuerySchema,
} from "@time-manager/contracts/common";
import express, { type Request } from "express";
import { z } from "zod";
import { errorHandler } from "../../src/middlewares/error-handler.js";
import {
	validateBody,
	validatedParams,
	validatedQuery,
	validateParams,
	validateQuery,
} from "../../src/middlewares/validate-request.js";

const UserParams = idParamsSchema("userId");

/** GET helper returning the status and the JSON body. */
async function get(server: Server, path: string) {
	const { port } = server.address() as AddressInfo;
	const response = await fetch(`http://127.0.0.1:${port}${path}`);
	return { status: response.status, body: await response.json() };
}

describe("validateParams and validateQuery", () => {
	let server: Server;

	before(() => {
		const app = express();
		app.get(
			"/users/:userId",
			validateParams(UserParams),
			validateQuery(PaginationQuerySchema),
			(request, response) => {
				const { userId } = validatedParams(request, UserParams);
				const { page, limit } = validatedQuery(request, PaginationQuerySchema);
				response.json({ userId, page, limit });
			},
		);
		// Route that forgot its validation middleware (programming error).
		app.get("/forgot/:userId", (request, response) => {
			response.json(validatedParams(request, UserParams));
		});
		app.use(errorHandler);
		server = app.listen(0);
	});

	after(() => {
		server.close();
	});

	it("coerces ids and applies the pagination defaults", async () => {
		const response = await get(server, "/users/42");
		assert.equal(response.status, 200);
		assert.deepEqual(response.body, { userId: 42, page: 1, limit: 20 });
	});

	it("accepts explicit page and limit values", async () => {
		const response = await get(server, "/users/1?page=3&limit=100");
		assert.deepEqual(response.body, { userId: 1, page: 3, limit: 100 });
	});

	for (const id of ["0", "-1", "1.5", "abc", "2147483648"]) {
		it(`rejects the id "${id}"`, async () => {
			const response = await get(server, `/users/${id}`);
			assert.equal(response.status, 400);
			assert.equal(response.body.error.code, "INVALID_REQUEST_PARAMS");
			assert.ok(Array.isArray(response.body.error.details));
		});
	}

	for (const query of [
		"limit=101",
		"limit=0",
		"page=0",
		"page=x",
		"page=1&page=2",
		"unknown=1",
	]) {
		it(`rejects the query "${query}"`, async () => {
			const response = await get(server, `/users/1?${query}`);
			assert.equal(response.status, 400);
			assert.equal(response.body.error.code, "INVALID_REQUEST_QUERY");
		});
	}

	it("fails loudly when a route reads params it did not validate", async () => {
		const response = await get(server, "/forgot/1");
		assert.equal(response.status, 500);
		assert.equal(response.body.error.code, "INTERNAL_ERROR");
	});
});

describe("validateBody onInvalid hook", () => {
	const Body = z.strictObject({ name: z.string().min(1) });
	let server: Server;
	/** Bodies seen by the hook, in call order. */
	const seen: unknown[] = [];

	/** POST helper sending a JSON body. */
	async function post(path: string, body: unknown) {
		const { port } = server.address() as AddressInfo;
		const response = await fetch(`http://127.0.0.1:${port}${path}`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
		return { status: response.status, body: await response.json() };
	}

	before(() => {
		const app = express();
		app.use(express.json());
		const record = async (request: Request) => {
			seen.push(request.body);
		};
		app.post("/ok", validateBody(Body, { onInvalid: record }), (req, res) => {
			res.json(req.body);
		});
		app.post(
			"/failing-hook",
			validateBody(Body, {
				onInvalid: async () => {
					throw new Error("hook failure");
				},
			}),
			(_request, response) => {
				response.json({});
			},
		);
		app.use(errorHandler);
		server = app.listen(0);
	});

	after(() => {
		server.close();
	});

	it("does not call the hook for a valid body", async () => {
		const response = await post("/ok", { name: "Ada" });
		assert.equal(response.status, 200);
		assert.deepEqual(response.body, { name: "Ada" });
		assert.deepEqual(seen, []);
	});

	it("calls the hook with the raw body, then answers 400", async () => {
		const response = await post("/ok", { name: "", extra: true });
		assert.equal(response.status, 400);
		assert.equal(response.body.error.code, "INVALID_REQUEST_BODY");
		assert.deepEqual(seen, [{ name: "", extra: true }]);
	});

	it("forwards the hook's own error instead of the 400", async () => {
		const response = await post("/failing-hook", {});
		assert.equal(response.status, 500);
		assert.equal(response.body.error.code, "INTERNAL_ERROR");
	});
});
