/**
 * Unit tests of the login use case with in-memory fakes: no Express, no
 * database. They pin the security properties of the login (generic error,
 * password always verified).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { UserCredentials } from "../../src/domain/entities/user.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import type { PasswordHasher } from "../../src/domain/services/password-hasher.js";
import { LoginCommand } from "../../src/usecases/commands/login.command.js";

const ALICE: UserCredentials = { id: 7, role: "admin", passwordHash: "hash" };

/** Repository fake that knows a single account. */
function usersWith(account: UserCredentials | null): UserRepository {
	return {
		findActiveCredentialsByEmail: async () => account,
		listActiveSummaries: async () => [],
	};
}

/** Hasher fake that records every verification. */
function recordingHasher(calls: Array<string | null>): PasswordHasher {
	return {
		hash: async (password) => `hashed:${password}`,
		verify: async (password, storedHash) => {
			calls.push(storedHash);
			return storedHash === "hash" && password === "good";
		},
	};
}

const tokens = {
	issueAccessToken: ({ userId, role }: { userId: number; role: string }) =>
		`token-${userId}-${role}`,
};

describe("LoginCommand", () => {
	it("returns a token and the role for valid credentials", async () => {
		const command = new LoginCommand({
			users: usersWith(ALICE),
			passwords: recordingHasher([]),
			tokens,
		});

		const result = await command.execute({ email: "a@x.io", password: "good" });
		assert.deepEqual(result, { token: "token-7-admin", role: "admin" });
	});

	it("rejects a wrong password with the generic error", async () => {
		const command = new LoginCommand({
			users: usersWith(ALICE),
			passwords: recordingHasher([]),
			tokens,
		});

		await assert.rejects(command.execute({ email: "a@x.io", password: "x" }), {
			name: "UnauthorizedError",
			kind: "unauthorized",
			code: "INVALID_CREDENTIALS",
		});
	});

	it("still verifies a password when the email is unknown", async () => {
		const calls: Array<string | null> = [];
		const command = new LoginCommand({
			users: usersWith(null),
			passwords: recordingHasher(calls),
			tokens,
		});

		await assert.rejects(
			command.execute({ email: "?@x.io", password: "good" }),
			{
				code: "INVALID_CREDENTIALS",
			},
		);
		assert.deepEqual(calls, [null]);
	});
});
