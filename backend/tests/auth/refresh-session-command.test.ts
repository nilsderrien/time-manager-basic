/**
 * Unit tests of the refresh use case with in-memory fakes (no Express, no
 * database): rotation inside a family, reuse detection revoking the whole
 * family (and auditing it), and the generic 401 of every other failure.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AuditEntry } from "../../src/domain/audit.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import { RefreshSessionCommand } from "../../src/usecases/commands/refresh-session.command.js";
import {
	FAKE_USERS,
	fakeUserRepository,
} from "../helpers/fake-dependencies.js";
import {
	createMemorySessions,
	immediateTransactions,
	TEST_REFRESH_TTL_SECONDS,
} from "../helpers/memory-sessions.js";

const EVE = FAKE_USERS.employee;

/** Builds the command and logs EVE in once (refresh token "refresh-1"). */
async function setup(users: UserRepository = fakeUserRepository()) {
	const memory = createMemorySessions();
	const audits: AuditEntry[] = [];
	const command = new RefreshSessionCommand({
		refreshTokens: memory.refreshTokens,
		opaqueTokens: memory.opaqueTokens,
		users,
		sessions: memory.sessions,
		transactions: immediateTransactions,
		clock: memory.time.clock,
		audit: {
			record: async (entry) => {
				audits.push(entry);
			},
		},
	});
	const login = await memory.sessions.issue(EVE);
	return { ...memory, command, audits, login };
}

/** Expected rejection of every refresh failure. */
const INVALID = {
	kind: "unauthorized",
	code: "INVALID_REFRESH_TOKEN",
};

describe("RefreshSessionCommand", () => {
	it("rotates the token inside its family and returns a new session", async () => {
		const { command, refreshTokens, login, time } = await setup();
		time.advance(60);

		const session = await command.execute(login.refreshToken);

		assert.equal(session.refreshToken, "refresh-2");
		assert.notEqual(session.accessToken, login.accessToken);
		assert.deepEqual(session.user, EVE);
		assert.equal(
			session.refreshTokenExpiresAt.getTime(),
			time.clock().getTime() + TEST_REFRESH_TTL_SECONDS * 1000,
		);
		const [first, second] = refreshTokens.rows;
		// The presented token is revoked and linked to its successor.
		assert.equal(first?.revoked_at?.getTime(), time.clock().getTime());
		assert.equal(first?.replaced_by_id, second?.id);
		assert.equal(second?.family_id, first?.family_id);
		assert.equal(second?.revoked_at, null);
		assert.equal(second?.token_hash, "hash:refresh-2");
	});

	it("chains rotations: each new token can be refreshed once", async () => {
		const { command, login } = await setup();

		const second = await command.execute(login.refreshToken);
		const third = await command.execute(second.refreshToken);
		assert.equal(third.refreshToken, "refresh-3");
	});

	it("revokes the whole family when a rotated token is reused, and audits it", async () => {
		const { command, refreshTokens, audits, login } = await setup();
		const current = await command.execute(login.refreshToken);

		await assert.rejects(command.execute(login.refreshToken), INVALID);

		assert.ok(refreshTokens.rows.every((row) => row.revoked_at !== null));
		// The legitimate successor is dead too: the thief and the victim are
		// both logged out.
		await assert.rejects(command.execute(current.refreshToken), INVALID);
		assert.equal(audits[0]?.action, "auth.refresh.reused");
		assert.equal(audits[0]?.gravity, "high");
		assert.equal(audits[0]?.targetId, EVE.id);
		assert.deepEqual(audits[0]?.changes, {
			family_id: "family-1",
			revoked_count: 1,
		});
	});

	it("only revokes the family of the reused token", async () => {
		const { command, refreshTokens, sessions, login } = await setup();
		const otherDevice = await sessions.issue(EVE);
		await command.execute(login.refreshToken);

		await assert.rejects(command.execute(login.refreshToken), INVALID);

		const otherRow = refreshTokens.rows.find(
			(row) => row.id === otherDevice.storedRefreshToken.id,
		);
		assert.equal(otherRow?.revoked_at, null);
		await command.execute(otherDevice.refreshToken);
	});

	it("rejects an expired token without revoking its family", async () => {
		const { command, refreshTokens, audits, login, time } = await setup();
		time.advance(TEST_REFRESH_TTL_SECONDS);

		await assert.rejects(command.execute(login.refreshToken), INVALID);
		assert.equal(refreshTokens.rows[0]?.revoked_at, null);
		assert.equal(audits.length, 0);
	});

	it("rejects a missing or unknown token", async () => {
		const { command, audits } = await setup();

		await assert.rejects(command.execute(null), INVALID);
		await assert.rejects(command.execute(""), INVALID);
		await assert.rejects(command.execute("forged"), INVALID);
		assert.equal(audits.length, 0);
	});

	it("rejects and revokes the session of an account deactivated since the login", async () => {
		const { command, refreshTokens, login } = await setup({
			...fakeUserRepository(),
			findActiveSessionUserById: async () => null,
		});

		await assert.rejects(command.execute(login.refreshToken), INVALID);
		assert.notEqual(refreshTokens.rows[0]?.revoked_at, null);
		assert.equal(refreshTokens.rows.length, 1);
	});
});
