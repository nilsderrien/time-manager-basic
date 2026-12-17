/**
 * Unit tests of the UnlinkMicrosoftAccountCommand (KAN-38) with in-memory
 * fakes: removal and audit of the link, 404 without link, 409 when
 * Microsoft is the only way to sign in, 401 for an account deactivated
 * meanwhile.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AUDIT_ACTIONS, type AuditEntry } from "../../src/domain/audit.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import { UnlinkMicrosoftAccountCommand } from "../../src/usecases/commands/unlink-microsoft-account.command.js";
import {
	FAKE_USERS,
	fakeUserRepository,
} from "../helpers/fake-dependencies.js";
import { memoryOAuthAccountRepository } from "../helpers/memory-oauth-accounts.js";
import { immediateTransactions } from "../helpers/memory-sessions.js";

const EVE = FAKE_USERS.employee;

/** Wires the command; Eve has a Microsoft link unless `linked` is false. */
function setup({
	linked = true,
	passwordHash = "hash" as string | null,
	active = true,
} = {}) {
	const oauthAccounts = memoryOAuthAccountRepository(
		linked
			? [
					{ user_id: EVE.id, provider: "microsoft", provider_user_id: "t:o" },
					{ user_id: EVE.id, provider: "google", provider_user_id: "g" },
				]
			: [],
	);
	const audits: AuditEntry[] = [];
	const users: UserRepository = {
		...fakeUserRepository(),
		findActiveCredentialsById: async (id) =>
			active && id === EVE.id ? { ...EVE, passwordHash } : null,
	};
	const command = new UnlinkMicrosoftAccountCommand({
		users,
		oauthAccounts,
		transactions: immediateTransactions,
		audit: {
			record: async (entry) => {
				audits.push(entry);
			},
		},
	});
	return { command, oauthAccounts, audits };
}

describe("UnlinkMicrosoftAccountCommand", () => {
	it("deletes the Microsoft link only, and audits it", async () => {
		const { command, oauthAccounts, audits } = setup();

		await command.execute(EVE);

		assert.deepEqual(
			oauthAccounts.rows.map((row) => row.provider),
			["google"],
		);
		assert.equal(audits.length, 1);
		assert.equal(audits[0]?.action, AUDIT_ACTIONS.microsoftUnlinked);
		assert.equal(audits[0]?.actorUserId, EVE.id);
	});

	it("answers 404 MICROSOFT_LINK_NOT_FOUND without link", async () => {
		const { command, audits } = setup({ linked: false });

		await assert.rejects(command.execute(EVE), {
			kind: "not_found",
			code: "MICROSOFT_LINK_NOT_FOUND",
		});
		assert.equal(audits.length, 0);
	});

	it("answers 409 LAST_LOGIN_METHOD when the account has no password", async () => {
		const { command, oauthAccounts } = setup({ passwordHash: null });

		await assert.rejects(command.execute(EVE), {
			kind: "conflict",
			code: "LAST_LOGIN_METHOD",
		});
		assert.equal(oauthAccounts.rows.length, 2);
	});

	it("answers 401 when the account was deactivated meanwhile", async () => {
		const { command } = setup({ active: false });

		await assert.rejects(command.execute(EVE), { kind: "unauthorized" });
	});
});
