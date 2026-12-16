/**
 * Unit tests of the login use case with in-memory fakes: no Express, no
 * database. They pin the security properties of the login (generic error,
 * password always verified), the session it opens (access token and hashed
 * refresh token of a new family) and its audit trail (success and failure).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AuditEntry, AuditTrail } from "../../src/domain/audit.js";
import type { UserCredentials } from "../../src/domain/entities/user.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import type { PasswordHasher } from "../../src/domain/services/password-hasher.js";
import { LoginCommand } from "../../src/usecases/commands/login.command.js";
import { createMemorySessions } from "../helpers/memory-sessions.js";

const ALICE: UserCredentials = {
	id: 7,
	first_name: "Alice",
	last_name: "Martin",
	email: "alice@test.local",
	role: "admin",
	must_change_password: false,
	passwordHash: "hash",
};

/** Repository fake that knows a single account. */
function usersWith(account: UserCredentials | null): UserRepository {
	return {
		findActiveCredentialsByEmail: async () => account,
		findActiveSessionUserById: async () => null,
		findActiveCredentialsById: async () => null,
		updatePassword: async () => {},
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

/** Builds the command for one account, with recording fakes. */
function setup(account: UserCredentials | null) {
	const verifications: Array<string | null> = [];
	const audits: AuditEntry[] = [];
	const { sessions, refreshTokens, time } = createMemorySessions();
	const command = new LoginCommand({
		users: usersWith(account),
		passwords: recordingHasher(verifications),
		sessions,
		audit: memoryAudit(audits),
	});
	return { command, verifications, audits, refreshTokens, time };
}

describe("LoginCommand", () => {
	it("opens a session for valid credentials and audits it", async () => {
		const { command, audits, refreshTokens, time } = setup(ALICE);

		const result = await command.execute({ email: "a@x.io", password: "good" });
		const { passwordHash: _hash, ...identity } = ALICE;
		assert.deepEqual(result.user, identity);
		assert.ok(!("passwordHash" in result.user));
		assert.equal(result.accessToken, "access-7-1");
		assert.equal(result.accessTokenExpiresInSeconds, 900);
		assert.equal(result.refreshToken, "refresh-1");
		assert.equal(
			result.refreshTokenExpiresAt.getTime(),
			time.clock().getTime() + 7 * 86_400_000,
		);
		// Only the hash is stored, in a new family.
		assert.deepEqual(
			refreshTokens.rows.map(({ token_hash, family_id, user_id }) => ({
				token_hash,
				family_id,
				user_id,
			})),
			[{ token_hash: "hash:refresh-1", family_id: "family-1", user_id: 7 }],
		);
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

	it("starts a new family at each login", async () => {
		const { command, refreshTokens } = setup(ALICE);

		await command.execute({ email: "a@x.io", password: "good" });
		await command.execute({ email: "a@x.io", password: "good" });
		assert.deepEqual(
			refreshTokens.rows.map((row) => row.family_id),
			["family-1", "family-2"],
		);
	});

	it("rejects a wrong password with the generic error and audits it", async () => {
		const { command, audits, refreshTokens } = setup(ALICE);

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
		assert.equal(refreshTokens.rows.length, 0);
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
