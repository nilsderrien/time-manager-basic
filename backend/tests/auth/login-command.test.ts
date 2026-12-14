/**
 * Unit tests of the login use case with in-memory fakes: no Express, no
 * database. They pin the security properties of the login (generic error,
 * password always verified) and its audit trail (success and failure).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AuditEntry, AuditTrail } from "../../src/domain/audit.js";
import type { UserCredentials } from "../../src/domain/entities/user.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import type { PasswordHasher } from "../../src/domain/services/password-hasher.js";
import { LoginCommand } from "../../src/usecases/commands/login.command.js";

const ALICE: UserCredentials = { id: 7, role: "admin", passwordHash: "hash" };

/** Repository fake that knows a single account. */
function usersWith(account: UserCredentials | null): UserRepository {
	return {
		findActiveCredentialsByEmail: async () => account,
		findActiveSessionUserById: async () => null,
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

/** Audit fake that keeps the recorded entries in memory. */
function memoryAudit(entries: AuditEntry[]): AuditTrail {
	return {
		record: async (entry) => {
			entries.push(entry);
		},
	};
}

const tokens = {
	issueAccessToken: ({ userId, role }: { userId: number; role: string }) => ({
		token: `token-${userId}-${role}`,
		expiresInSeconds: 900,
	}),
};

/** Builds the command for one account, with recording fakes. */
function setup(account: UserCredentials | null) {
	const verifications: Array<string | null> = [];
	const audits: AuditEntry[] = [];
	const command = new LoginCommand({
		users: usersWith(account),
		passwords: recordingHasher(verifications),
		tokens,
		audit: memoryAudit(audits),
	});
	return { command, verifications, audits };
}

describe("LoginCommand", () => {
	it("returns a token and the role for valid credentials", async () => {
		const { command, audits } = setup(ALICE);

		const result = await command.execute({ email: "a@x.io", password: "good" });
		assert.deepEqual(result, { token: "token-7-admin", role: "admin" });
		assert.deepEqual(audits, [
			{
				action: "auth.login.succeeded",
				message: "Connexion réussie",
				actorUserId: 7,
				targetType: "user",
				targetId: 7,
			},
		]);
	});

	it("rejects a wrong password with the generic error and audits it", async () => {
		const { command, audits } = setup(ALICE);

		await assert.rejects(command.execute({ email: "a@x.io", password: "x" }), {
			name: "UnauthorizedError",
			kind: "unauthorized",
			code: "INVALID_CREDENTIALS",
		});
		assert.equal(audits.length, 1);
		assert.equal(audits[0]?.action, "auth.login.failed");
		assert.equal(audits[0]?.gravity, "medium");
		assert.equal(audits[0]?.targetId, 7);
		assert.equal(audits[0]?.reason, "invalid_password");
	});

	it("still verifies a password when the email is unknown", async () => {
		const { command, verifications, audits } = setup(null);

		await assert.rejects(
			command.execute({ email: "?@x.io", password: "good" }),
			{ code: "INVALID_CREDENTIALS" },
		);
		assert.deepEqual(verifications, [null]);
		assert.equal(audits[0]?.action, "auth.login.failed");
		assert.equal(audits[0]?.targetId, null);
	});

	it("never records the attempted email or password", async () => {
		const { command, audits } = setup(ALICE);

		await command.execute({ email: "a@x.io", password: "good" });
		await assert.rejects(command.execute({ email: "a@x.io", password: "bad" }));
		const serialized = JSON.stringify(audits);
		assert.ok(!serialized.includes("a@x.io"));
		assert.ok(!serialized.includes("good") && !serialized.includes("bad"));
	});
});
