/**
 * Tests of the error handler (no database): typed business errors, Sequelize
 * constraint errors and unknown errors are all answered in the API format
 * `{ error: { code, message, details? } }` with the right status.
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import express from "express";
import {
	ForeignKeyConstraintError,
	type Model,
	ValidationError as SequelizeValidationError,
	UniqueConstraintError,
	ValidationErrorItem,
} from "sequelize";
import {
	ConflictError,
	ForbiddenError,
	NotFoundError,
	UnauthorizedError,
	ValidationError,
} from "../../src/domain/errors.js";
import { errorHandler } from "../../src/middlewares/error-handler.js";
import { notFound } from "../../src/middlewares/not-found.js";

/** Fake driver error, as raised by `pg` for a constraint violation. */
function postgresError(code: string, message: string) {
	return Object.assign(new Error(message), { code, sql: "<sql>" });
}

/** Errors thrown by the test routes, by route name. */
const ERRORS: Record<string, () => unknown> = {
	validation: () =>
		new ValidationError(undefined, { details: [{ field: "name" }] }),
	unauthorized: () => new UnauthorizedError(),
	forbidden: () => new ForbiddenError(),
	"not-found": () => new NotFoundError("Équipe introuvable"),
	conflict: () => new ConflictError(),
	unique: () =>
		new UniqueConstraintError({
			message: "Validation error",
			fields: { "lower(email::text)": "secret@test.local" },
			parent: postgresError("23505", "duplicate key value"),
		}),
	"fk-missing": () =>
		new ForeignKeyConstraintError({
			parent: postgresError(
				"23503",
				'insert or update on table "teams" violates foreign key constraint "x"',
			),
		}),
	"fk-in-use": () =>
		new ForeignKeyConstraintError({
			parent: postgresError(
				"23503",
				'update or delete on table "departments" violates foreign key constraint "x"',
			),
		}),
	"model-validation": () =>
		new SequelizeValidationError("Validation error", [
			new ValidationErrorItem(
				"Validation isEmail on email failed",
				"validation error",
				"email",
				"not-an-email",
				// The model instance is irrelevant to the translation.
				null as unknown as Model,
				"isEmail",
				"isEmail",
				[],
			),
		]),
	unknown: () => new Error("SELECT * FROM users -- internal detail"),
};

/** GET helper returning the status and the JSON body. */
async function get(server: Server, path: string) {
	const { port } = server.address() as AddressInfo;
	const response = await fetch(`http://127.0.0.1:${port}${path}`);
	return { status: response.status, body: await response.json() };
}

describe("error handler", () => {
	let server: Server;

	before(() => {
		const app = express();
		app.get("/throw/:name", (request) => {
			const build = ERRORS[request.params.name ?? ""];
			throw build?.();
		});
		app.use(notFound);
		app.use(errorHandler);
		server = app.listen(0);
	});

	after(() => {
		server.close();
	});

	const expectations: Array<[string, number, string]> = [
		["validation", 400, "VALIDATION_ERROR"],
		["unauthorized", 401, "UNAUTHORIZED"],
		["forbidden", 403, "FORBIDDEN"],
		["not-found", 404, "NOT_FOUND"],
		["conflict", 409, "CONFLICT"],
		["unique", 409, "RESOURCE_ALREADY_EXISTS"],
		["fk-missing", 400, "INVALID_REFERENCE"],
		["fk-in-use", 409, "RESOURCE_IN_USE"],
		["model-validation", 400, "VALIDATION_ERROR"],
		["unknown", 500, "INTERNAL_ERROR"],
	];

	for (const [name, status, code] of expectations) {
		it(`maps "${name}" to ${status} ${code}`, async () => {
			const response = await get(server, `/throw/${name}`);
			assert.equal(response.status, status);
			assert.equal(response.body.error.code, code);
			assert.equal(typeof response.body.error.message, "string");
		});
	}

	it("returns column names but never the conflicting values", async () => {
		const response = await get(server, "/throw/unique");
		assert.deepEqual(response.body.error.details, [{ field: "email" }]);
		assert.ok(!JSON.stringify(response.body).includes("secret@test.local"));
	});

	it("returns the failing field and rule of a model validation", async () => {
		const response = await get(server, "/throw/model-validation");
		assert.deepEqual(response.body.error.details, [
			{ field: "email", rule: "isEmail" },
		]);
		assert.ok(!JSON.stringify(response.body).includes("not-an-email"));
	});

	it("never leaks the message of an unknown error", async () => {
		const response = await get(server, "/throw/unknown");
		assert.ok(!JSON.stringify(response.body).includes("SELECT"));
		assert.equal(response.body.error.details, undefined);
	});

	it("answers 404 NOT_FOUND for an unknown route", async () => {
		const response = await get(server, "/nowhere");
		assert.equal(response.status, 404);
		assert.equal(response.body.error.code, "NOT_FOUND");
	});
});
