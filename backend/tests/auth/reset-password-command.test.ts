/**
 * Unit tests of the ResetPasswordCommand (KAN-99) with in-memory fakes:
 * the nominal reset (new hash, token consumed, other links and every
 * session revoked, audit), every refusal reason behind the single
 * INVALID_RESET_TOKEN error, the race on the locked re-read, and the
 * failed_attempts counter of recordRejectedBody.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AuditEntry } from "../../src/domain/audit.js";
import {
	MAX_RESET_TOKEN_FAILED_ATTEMPTS,
	RESET_TOKEN_TTL_SECONDS,
	type StoredPasswordResetToken,
} from "../../src/domain/entities/password-reset-token.js";
import type { SessionUser } from "../../src/domain/entities/user.js";
import type { PasswordResetTokenRepository } from "../../src/domain/repositories/password-reset-token.repository.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import { ResetPasswordCommand } from "../../src/usecases/commands/reset-password.command.js";
import {
	FAKE_USERS,
	fakeUserRepository,
} from "../helpers/fake-dependencies.js";
import {
	type MemoryResetTokenRepository,
	memoryResetTokenRepository,
} from "../helpers/memory-reset-tokens.js";
import {
	createMemorySessions,
	immediateTransactions,
} from "../helpers/memory-sessions.js";

const EVE: SessionUser = { ...FAKE_USERS.employee, must_change_password: true };
const NEW_PASSWORD = "Brand-New-Pass-42";

/** Options of `setup`. */
interface SetupOptions {
	/** Whether Eve's account is still active (default true). */
	active?: boolean;
	/** Wraps the repository, to simulate concurrent changes. */
	wrap?: (
		repository: MemoryResetTokenRepository,
	) => PasswordResetTokenRepository;
}

/** Wires the command on fakes, with one live reset token "reset-token" for Eve. */
async function setup({ active = true, wrap }: SetupOptions = {}) {
	const memory = createMemorySessions();
	const resetTokens = memoryResetTokenRepository();
	const audits: AuditEntry[] = [];
	const updates: Array<{ id: number; hash: string }> = [];
	const hashed: string[] = [];
	const users: UserRepository = {
		...fakeUserRepository(),
		findActiveSessionUserById: async (id) =>
			active && id === EVE.id ? EVE : null,
		updatePassword: async (id, hash) => {
			updates.push({ id, hash });
		},
	};
	const now = memory.time.clock();
	const token = await resetTokens.create({
		user_id: EVE.id,
		token_hash: "hash:reset-token",
		purpose: "reset",
		expires_at: new Date(now.getTime() + RESET_TOKEN_TTL_SECONDS * 1000),
	});
	// Two sessions of Eve (two devices) and one of another user.
	await memory.sessions.issue(EVE);
	await memory.sessions.issue(EVE);
	await memory.sessions.issue(FAKE_USERS.manager);

	const command = new ResetPasswordCommand({
		users,
		passwords: {
			hash: async (password) => {
				hashed.push(password);
				return `hashed:${password}`;
			},
			verify: async () => false,
		},
		resetTokens: wrap ? wrap(resetTokens) : resetTokens,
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
	return { command, memory, resetTokens, token, audits, updates, hashed };
}

/** Asserts the generic refusal and returns the audited reason. */
async function assertRefused(
	promise: Promise<unknown>,
	audits: AuditEntry[],
): Promise<string | null | undefined> {
	await assert.rejects(promise, (error: unknown) => {
		assert.equal((error as { code?: string }).code, "INVALID_RESET_TOKEN");
		assert.equal((error as { kind?: string }).kind, "validation");
		return true;
	});
	const entry = audits.at(-1);
	assert.equal(entry?.action, "auth.password.reset_failed");
	return entry?.reason;
}

/** Updates the single token row of the setup. */
function patchToken(
	resetTokens: MemoryResetTokenRepository,
	patch: Partial<StoredPasswordResetToken>,
) {
	Object.assign(resetTokens.rows[0] ?? {}, patch);
}

describe("ResetPasswordCommand.execute", () => {
	it("resets the password, consumes the token and revokes every session", async () => {
		const { command, memory, resetTokens, audits, updates } = await setup();
		// Another pending link of Eve, sent earlier.
		await resetTokens.create({
			user_id: EVE.id,
			token_hash: "hash:older-link",
			purpose: "reset",
			expires_at: new Date(memory.time.clock().getTime() + 60_000),
		});

		const result = await command.execute({
			token: "reset-token",
			newPassword: NEW_PASSWORD,
		});

		assert.deepEqual(result, { userId: EVE.id, revokedSessions: 2 });
		assert.deepEqual(updates, [{ id: EVE.id, hash: `hashed:${NEW_PASSWORD}` }]);
		const [used, older] = resetTokens.rows;
		assert.equal(used?.used_at?.getTime(), memory.time.clock().getTime());
		assert.equal(used?.revoked_at, null);
		assert.notEqual(older?.revoked_at, null);
		// Every session of Eve is revoked, the manager's one is not.
		const eveSessions = memory.refreshTokens.rows.filter(
			(row) => row.user_id === EVE.id,
		);
		assert.ok(eveSessions.every((row) => row.revoked_at !== null));
		const other = memory.refreshTokens.rows.find(
			(row) => row.user_id === FAKE_USERS.manager.id,
		);
		assert.equal(other?.revoked_at, null);
		// The locked re-read happened.
		assert.equal(resetTokens.lockedLookups, 1);

		assert.equal(audits.length, 1);
		assert.equal(audits[0]?.action, "auth.password.reset");
		assert.equal(audits[0]?.actorUserId, EVE.id);
		assert.deepEqual(audits[0]?.changes, {
			must_change_password: { from: true, to: false },
			revoked_count: 2,
			revoked_other_links: 1,
		});
		assert.ok(!JSON.stringify(audits).includes(NEW_PASSWORD));
	});

	it("refuses an unknown token without hashing the password", async () => {
		const { command, audits, hashed, updates } = await setup();

		const reason = await assertRefused(
			command.execute({ token: "unknown", newPassword: NEW_PASSWORD }),
			audits,
		);

		assert.equal(reason, "unknown_token");
		assert.equal(audits.at(-1)?.targetType, null);
		assert.equal(audits.at(-1)?.targetId, null);
		assert.deepEqual(hashed, []);
		assert.deepEqual(updates, []);
	});

	it("refuses a token once its 30 minutes are over", async () => {
		const { command, memory, audits, updates } = await setup();
		memory.time.advance(RESET_TOKEN_TTL_SECONDS);

		const reason = await assertRefused(
			command.execute({ token: "reset-token", newPassword: NEW_PASSWORD }),
			audits,
		);

		assert.equal(reason, "expired");
		assert.equal(audits.at(-1)?.targetId, EVE.id);
		assert.deepEqual(updates, []);
	});

	it("accepts a token one second before it expires", async () => {
		const { command, memory } = await setup();
		memory.time.advance(RESET_TOKEN_TTL_SECONDS - 1);

		const result = await command.execute({
			token: "reset-token",
			newPassword: NEW_PASSWORD,
		});
		assert.equal(result.userId, EVE.id);
	});

	it("refuses a token used, revoked, exhausted or of another purpose", async () => {
		const cases: Array<[Partial<StoredPasswordResetToken>, string]> = [
			[{ used_at: new Date() }, "used"],
			[{ revoked_at: new Date() }, "revoked"],
			[
				{ failed_attempts: MAX_RESET_TOKEN_FAILED_ATTEMPTS },
				"too_many_attempts",
			],
			[{ purpose: "invitation" }, "wrong_purpose"],
		];
		for (const [patch, expected] of cases) {
			const { command, resetTokens, audits, updates } = await setup();
			patchToken(resetTokens, patch);

			const reason = await assertRefused(
				command.execute({ token: "reset-token", newPassword: NEW_PASSWORD }),
				audits,
			);
			assert.equal(reason, expected);
			assert.deepEqual(updates, [], expected);
		}
	});

	it("refuses a token used twice (single use)", async () => {
		const { command, audits } = await setup();
		await command.execute({ token: "reset-token", newPassword: NEW_PASSWORD });

		const reason = await assertRefused(
			command.execute({ token: "reset-token", newPassword: "Other-Pass-123!" }),
			audits,
		);
		assert.equal(reason, "used");
	});

	it("refuses the token of a deactivated account", async () => {
		const { command, resetTokens, audits, updates } = await setup({
			active: false,
		});

		const reason = await assertRefused(
			command.execute({ token: "reset-token", newPassword: NEW_PASSWORD }),
			audits,
		);

		assert.equal(reason, "inactive_account");
		assert.deepEqual(updates, []);
		assert.equal(resetTokens.rows[0]?.used_at, null);
	});

	it("refuses when a concurrent reset consumed the token meanwhile", async () => {
		const { command, audits, updates } = await setup({
			// The locked re-read sees the token already used.
			wrap: (repository) => ({
				...repository,
				findByHash: async (hash, options) => {
					const found = await repository.findByHash(hash, options);
					return options?.lock && found
						? { ...found, used_at: new Date() }
						: found;
				},
			}),
		});

		const reason = await assertRefused(
			command.execute({ token: "reset-token", newPassword: NEW_PASSWORD }),
			audits,
		);
		assert.equal(reason, "used");
		assert.deepEqual(updates, []);
	});

	it("refuses when the token row disappeared before the locked re-read", async () => {
		const { command, audits } = await setup({
			wrap: (repository) => ({
				...repository,
				findByHash: async (hash, options) =>
					options?.lock ? null : repository.findByHash(hash, options),
			}),
		});

		const reason = await assertRefused(
			command.execute({ token: "reset-token", newPassword: NEW_PASSWORD }),
			audits,
		);
		assert.equal(reason, "unknown_token");
	});
});

describe("ResetPasswordCommand.recordRejectedBody (failed_attempts)", () => {
	it("counts a rejected body on a live token and audits it", async () => {
		const { command, resetTokens, audits } = await setup();

		assert.equal(await command.recordRejectedBody("reset-token"), 1);

		assert.equal(resetTokens.rows[0]?.failed_attempts, 1);
		assert.equal(resetTokens.rows[0]?.revoked_at, null);
		assert.equal(audits.at(-1)?.action, "auth.password.reset_failed");
		assert.equal(audits.at(-1)?.reason, "invalid_request_body");
		assert.equal(audits.at(-1)?.gravity, "medium");
		assert.deepEqual(audits.at(-1)?.changes, {
			failed_attempts: 1,
			revoked: false,
		});
	});

	it(`revokes the token at the ${MAX_RESET_TOKEN_FAILED_ATTEMPTS}th failure`, async () => {
		const { command, memory, resetTokens, audits } = await setup();

		for (
			let attempt = 1;
			attempt < MAX_RESET_TOKEN_FAILED_ATTEMPTS;
			attempt++
		) {
			assert.equal(await command.recordRejectedBody("reset-token"), attempt);
			assert.equal(resetTokens.rows[0]?.revoked_at, null);
		}
		assert.equal(
			await command.recordRejectedBody("reset-token"),
			MAX_RESET_TOKEN_FAILED_ATTEMPTS,
		);

		assert.equal(
			resetTokens.rows[0]?.revoked_at?.getTime(),
			memory.time.clock().getTime(),
		);
		assert.equal(audits.at(-1)?.reason, "too_many_attempts");
		assert.equal(audits.at(-1)?.gravity, "high");

		// Dead now: not counted any more, and a valid body is refused.
		assert.equal(await command.recordRejectedBody("reset-token"), null);
		assert.equal(
			resetTokens.rows[0]?.failed_attempts,
			MAX_RESET_TOKEN_FAILED_ATTEMPTS,
		);
		const reason = await assertRefused(
			command.execute({ token: "reset-token", newPassword: NEW_PASSWORD }),
			audits,
		);
		assert.equal(reason, "revoked");
	});

	it("ignores unknown and dead tokens", async () => {
		const { command, memory, resetTokens, audits } = await setup();

		assert.equal(await command.recordRejectedBody("unknown"), null);
		memory.time.advance(RESET_TOKEN_TTL_SECONDS);
		assert.equal(await command.recordRejectedBody("reset-token"), null);

		assert.equal(resetTokens.rows[0]?.failed_attempts, 0);
		assert.equal(audits.length, 0);
	});

	it("still allows the reset while under the limit", async () => {
		const { command } = await setup();
		await command.recordRejectedBody("reset-token");

		const result = await command.execute({
			token: "reset-token",
			newPassword: NEW_PASSWORD,
		});
		assert.equal(result.userId, EVE.id);
	});
});
