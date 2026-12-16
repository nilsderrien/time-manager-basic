/**
 * Unit test of the ListActiveUsersQuery use case with a repository fake: it
 * returns the repository's active user summaries unchanged.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ListActiveUsersQuery } from "../../src/usecases/queries/list-active-users.query.js";
import { fakeUserRepository } from "../helpers/fake-dependencies.js";

describe("ListActiveUsersQuery", () => {
	it("returns the active user summaries of the repository", async () => {
		const users = fakeUserRepository();
		const expected = await users.listActiveSummaries();

		const result = await new ListActiveUsersQuery(users).execute();

		assert.deepEqual(result, expected);
		assert.ok(result.length > 0);
	});

	it("returns an empty list when there is no active user", async () => {
		const users = {
			...fakeUserRepository(),
			listActiveSummaries: async () => [],
		};
		assert.deepEqual(await new ListActiveUsersQuery(users).execute(), []);
	});
});
