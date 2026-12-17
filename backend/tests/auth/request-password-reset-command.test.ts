/**
 * Unit tests of the RequestPasswordResetCommand (KAN-99) with in-memory
 * fakes: no enumeration (same outcome for unknown and active accounts),
 * token stored hashed with a 30 minute expiry, previous pending links
 * revoked, raw token handed to the notifier only, delivery failures
 * swallowed and audited.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AuditEntry } from "../../src/domain/audit.js";
import { RESET_TOKEN_TTL_SECONDS } from "../../src/domain/entities/password-reset-token.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import type { PasswordResetNotifier } from "../../src/domain/services/password-reset-notifier.js";
import { InMemoryPasswordResetNotifier } from "../../src/infrastructure/notifications/in-memory-password-reset-notifier.js";
import { RequestPasswordResetCommand } from "../../src/usecases/commands/request-password-reset.command.js";
import {
	FAKE_USERS,
	fakeUserRepository,
} from "../helpers/fake-dependencies.js";
import { memoryResetTokenRepository } from "../helpers/memory-reset-tokens.js";
import {
	immediateTransactions,
	movableClock,
	sequentialOpaqueTokens,
} from "../helpers/memory-sessions.js";

const EVE = FAKE_USERS.employee;

/** Wires the command on fakes; Eve is the only active account. */
function setup(
	notifier: PasswordResetNotifier = new InMemoryPasswordResetNotifier(),
) {
	const resetTokens = memoryResetTokenRepository();
	const time = movableClock();
	const audits: AuditEntry[] = [];
	const lookups: string[] = [];
	const users: UserRepository = {
		...fakeUserRepository(),
		findActiveCredentialsByEmail: async (email) => {
			lookups.push(email);
			return email === EVE.email ? { ...EVE, passwordHash: "hash" } : null;
		},
	};
	const command = new RequestPasswordResetCommand({
		users,
		resetTokens,
		opaqueTokens: sequentialOpaqueTokens(),
		notifier,
		transactions: immediateTransactions,
		clock: time.clock,
		audit: {
			record: async (entry) => {
				audits.push(entry);
			},
		},
	});
	return { command, resetTokens, time, audits, lookups, notifier };
}

describe("RequestPasswordResetCommand", () => {
	it("stores a hashed token valid 30 minutes and notifies the raw token", async () => {
		const notifier = new InMemoryPasswordResetNotifier();
		const { command, resetTokens, time, audits } = setup(notifier);

		await command.execute({ email: EVE.email });

		assert.equal(resetTokens.rows.length, 1);
		const [row] = resetTokens.rows;
		assert.equal(row?.user_id, EVE.id);
		assert.equal(row?.purpose, "reset");
		assert.equal(row?.token_hash, "hash:refresh-1");
		const expected = time.clock().getTime() + RESET_TOKEN_TTL_SECONDS * 1000;
		assert.equal(row?.expires_at.getTime(), expected);

		assert.equal(notifier.messages.length, 1);
		const message = notifier.lastMessageTo(EVE.email);
		assert.equal(message?.token, "refresh-1");
		assert.equal(message?.userId, EVE.id);
		assert.equal(message?.firstName, EVE.first_name);
		assert.equal(message?.expiresAt.getTime(), expected);

		assert.equal(audits.length, 1);
		assert.equal(audits[0]?.action, "auth.password.reset_requested");
		assert.equal(audits[0]?.targetId, EVE.id);
		assert.deepEqual(audits[0]?.changes, {
			expires_at: new Date(expected),
			revoked_previous_links: 0,
		});
		assert.ok(!JSON.stringify(audits).includes("refresh-1"));
	});

	it("revokes the previous pending links of the user", async () => {
		const { command, resetTokens, audits } = setup();

		await command.execute({ email: EVE.email });
		await command.execute({ email: EVE.email });

		assert.equal(resetTokens.rows.length, 2);
		assert.notEqual(resetTokens.rows[0]?.revoked_at, null);
		assert.equal(resetTokens.rows[1]?.revoked_at, null);
		assert.equal(audits[1]?.changes?.revoked_previous_links, 1);
	});

	it("does nothing visible for an unknown or inactive email, but audits", async () => {
		const notifier = new InMemoryPasswordResetNotifier();
		const { command, resetTokens, audits, lookups } = setup(notifier);

		// Resolves exactly like the known email: no error to tell them apart.
		await command.execute({ email: "nobody@test.local" });

		assert.deepEqual(lookups, ["nobody@test.local"]);
		assert.equal(resetTokens.rows.length, 0);
		assert.equal(notifier.messages.length, 0);
		assert.equal(audits.length, 1);
		assert.equal(audits[0]?.action, "auth.password.reset_requested");
		assert.equal(audits[0]?.reason, "unknown_or_inactive_account");
		assert.equal(audits[0]?.targetId, undefined);
		// The attempted email is never written to the journal.
		assert.ok(!JSON.stringify(audits).includes("nobody@test.local"));
	});

	it("swallows a delivery failure and audits it", async () => {
		const failing: PasswordResetNotifier = {
			sendPasswordReset: async () => {
				throw new TypeError("smtp down for eve@test.local");
			},
		};
		const { command, resetTokens, audits } = setup(failing);

		await command.execute({ email: EVE.email });

		// The token was committed before the delivery attempt.
		assert.equal(resetTokens.rows.length, 1);
		const failure = audits.at(-1);
		assert.equal(failure?.action, "auth.password.reset_notification_failed");
		assert.equal(failure?.gravity, "high");
		assert.equal(failure?.reason, "TypeError");
		assert.equal(failure?.targetId, EVE.id);
		assert.ok(!JSON.stringify(audits).includes("eve@test.local"));
	});

	it("records a generic reason when something else than an Error is thrown", async () => {
		const failing: PasswordResetNotifier = {
			sendPasswordReset: () => Promise.reject("boom"),
		};
		const { command, audits } = setup(failing);

		await command.execute({ email: EVE.email });

		assert.equal(audits.at(-1)?.reason, "unknown_error");
	});
});
