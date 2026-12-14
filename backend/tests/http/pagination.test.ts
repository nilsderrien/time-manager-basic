/**
 * Unit tests of the pagination helpers and of the shared paginated response
 * schema.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { paginatedResponseSchema } from "@time-manager/contracts/common";
import { z } from "zod";
import {
	createPage,
	mapPage,
	toLimitOffset,
} from "../../src/domain/pagination.js";

describe("pagination helpers", () => {
	it("converts a page request to LIMIT and OFFSET", () => {
		assert.deepEqual(toLimitOffset({ page: 1, limit: 20 }), {
			limit: 20,
			offset: 0,
		});
		assert.deepEqual(toLimitOffset({ page: 3, limit: 10 }), {
			limit: 10,
			offset: 20,
		});
	});

	it("builds the { data, page, limit, total } envelope", () => {
		const page = createPage(
			{ rows: [{ id: 1 }, { id: 2 }], total: 12 },
			{ page: 2, limit: 2 },
		);
		assert.deepEqual(page, {
			data: [{ id: 1 }, { id: 2 }],
			page: 2,
			limit: 2,
			total: 12,
		});
		assert.deepEqual(
			mapPage(page, (item) => item.id),
			{ data: [1, 2], page: 2, limit: 2, total: 12 },
		);
	});

	it("matches the shared paginated response schema", () => {
		const schema = paginatedResponseSchema(z.object({ id: z.number() }));
		const page = createPage(
			{ rows: [{ id: 1 }], total: 1 },
			{ page: 1, limit: 20 },
		);
		assert.equal(schema.safeParse(page).success, true);
		assert.equal(schema.safeParse({ ...page, limit: 1000 }).success, false);
	});
});
