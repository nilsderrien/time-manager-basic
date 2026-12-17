/**
 * Unit tests of the ChangePasswordCommand with in-memory fakes: current
 * password check, new hash stored with must_change_password cleared, which
 * sessions are revoked (the current one kept when identifiable), and the
 * audit trail.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AuditEntry } from "../../src/domain/audit.js";
import type { UserCredentials } from "../../src/domain/entities/user.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import type { PasswordHasher } from "../../src/domain/services/password-hasher.js";
import { ChangePasswordCommand } from "../../src/usecases/commands/change-password.command.js";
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
const MAX = FAKE_USERS.manager;

/** Hasher fake: "hashed:<password>", verified by string comparison. */
const hasher: PasswordHasher = {
	hash: async (password) => `hashed:${password}`,
	verify: async (password, storedHash) => storedHash === `hashed:${password}`,
};

/** Everything a test needs: Eve's account (password "Old-pass-123"). */
function setup(account: UserCredentials | null = null) {
	const memory = createMemorySessions();
	const audits: AuditEntry[] = [];
	const updates: Array<{ id: number; hash: string }> = [];
	const credentials: UserCredentials | null = account ?? {
		...EVE,
		must_change_password: true,
		passwordHash: "hashed:Old-pass-123",
	};
	const users: UserRepository = {
		...fakeUserRepository(),
		findActiveCredentialsById: async (id) =>
			credentials && credentials.id === id ? credentials : null,
		updatePassword: async (id, hash) => {
			updates.push({ id, hash });
		},
	};
	const command = new ChangePasswordCommand({
		users,
		passwords: hasher,
		refreshTokens: memory.refreshTokens,
		opaqueTokens: memory.opaqueTokens,
		transactions: immediateTransactions,
		clock: memory.time.clock,
		audit: {
			record: async (entry) => {
				audits.push(entry);
			},
		},
	});
	return { ...memory, command, audits, updates };
}

/** True when the refresh token row `id` is still active. */
function isActive(
	rows: Array<{ id: number; revoked_at: Date | null }>,
	id: number,
): boolean {
	return rows.find((row) => row.id === id)?.revoked_at === null;
}

describe("ChangePasswordCommand", () => {
	it("stores the new hash, keeps the current session and revokes the others", async () => {
		const { command, sessions, refreshTokens, updates, audits } = setup();
		const current = await sessions.issue(EVE);
		const otherDevice = await sessions.issue(EVE);
		const someoneElse = await sessions.issue(MAX);

		const result = await command.execute({
			user: EVE,
			currentPassword: "Old-pass-123",
			newPassword: "New-pass-456!",
			refreshToken: current.refreshToken,
		});

		assert.deepEqual(result, { revokedCount: 1, keptCurrentSession: true });
		assert.deepEqual(updates, [{ id: EVE.id, hash: "hashed:New-pass-456!" }]);
		const { rows } = refreshTokens;
		assert.equal(isActive(rows, current.storedRefreshToken.id), true);
		assert.equal(isActive(rows, otherDevice.storedRefreshToken.id), false);
		assert.equal(isActive(rows, someoneElse.storedRefreshToken.id), true);
		assert.deepEqual(audits, [
			{
				action: "auth.password.changed",
				gravity: "medium",
				message: "Mot de passe modifié",
				actorUserId: EVE.id,
				targetType: "user",
				targetId: EVE.id,
				changes: {
					must_change_password: { from: true, to: false },
					revoked_count: 1,
					kept_current_session: true,
				},
			},
		]);
	});

	it("revokes every session when the current one cannot be identified", async () => {
		const { command, sessions, refreshTokens, time } = setup();
		const first = await sessions.issue(EVE);
		const second = await sessions.issue(EVE);
		const foreign = await sessions.issue(MAX);
		const base = {
			user: EVE,
			currentPassword: "Old-pass-123",
			newPassword: "New-pass-456!",
		};

		// No cookie, an unknown cookie, or another user's cookie.
		for (const refreshToken of [null, "forged", foreign.refreshToken]) {
			const result = await command.execute({ ...base, refreshToken });
			assert.equal(result.keptCurrentSession, false);
		}
		assert.equal(
			isActive(refreshTokens.rows, first.storedRefreshToken.id),
			false,
		);
		assert.equal(
			isActive(refreshTokens.rows, second.storedRefreshToken.id),
			false,
		);

		// An expired cookie does not identify a live session either.
		const stale = await sessions.issue(EVE);
		time.advance(TEST_REFRESH_TTL_SECONDS + 1);
		const result = await command.execute({
			...base,
			refreshToken: stale.refreshToken,
		});
		assert.deepEqual(result, { revokedCount: 1, keptCurrentSession: false });
	});

	it("answers 401 INVALID_CURRENT_PASSWORD and audits a wrong current password", async () => {
		const { command, updates, audits } = setup();

		await assert.rejects(
			command.execute({
				user: EVE,
				currentPassword: "wrong",
				newPassword: "New-pass-456!",
				refreshToken: null,
			}),
			{ kind: "unauthorized", code: "INVALID_CURRENT_PASSWORD" },
		);
		assert.equal(updates.length, 0);
		assert.equal(audits[0]?.action, "auth.password.change_failed");
		assert.equal(audits[0]?.reason, "invalid_current_password");
	});

	it("refuses an account without password (OAuth only)", async () => {
		const { command, updates } = setup({ ...EVE, passwordHash: null });

		await assert.rejects(
			command.execute({
				user: EVE,
				currentPassword: "anything",
				newPassword: "New-pass-456!",
				refreshToken: null,
			}),
			{ code: "INVALID_CURRENT_PASSWORD" },
		);
		assert.equal(updates.length, 0);
	});

	it("answers 400 PASSWORD_UNCHANGED when the new password is the current one", async () => {
		const { command, updates } = setup();

		await assert.rejects(
			command.execute({
				user: EVE,
				currentPassword: "Old-pass-123",
				newPassword: "Old-pass-123",
				refreshToken: null,
			}),
			{ kind: "validation", code: "PASSWORD_UNCHANGED" },
		);
		assert.equal(updates.length, 0);
	});

	it("answers 401 UNAUTHORIZED when the account was deactivated meanwhile", async () => {
		const { command } = setup({ ...MAX, passwordHash: "hashed:x" });

		await assert.rejects(
			command.execute({
				user: EVE,
				currentPassword: "Old-pass-123",
				newPassword: "New-pass-456!",
				refreshToken: null,
			}),
			{ code: "UNAUTHORIZED" },
		);
	});
});
