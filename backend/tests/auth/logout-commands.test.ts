/**
 * Unit tests of the logout and logout-all use cases with in-memory fakes:
 * which tokens they revoke, their idempotence and their audit trail.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AuditEntry, AuditTrail } from "../../src/domain/audit.js";
import { LogoutCommand } from "../../src/usecases/commands/logout.command.js";
import { LogoutAllCommand } from "../../src/usecases/commands/logout-all.command.js";
import { FAKE_USERS } from "../helpers/fake-dependencies.js";
import { createMemorySessions } from "../helpers/memory-sessions.js";

const EVE = FAKE_USERS.employee;
const MAX = FAKE_USERS.manager;

/** Audit fake keeping the entries in memory. */
function memoryAudit(entries: AuditEntry[]): AuditTrail {
	return {
		record: async (entry) => {
			entries.push(entry);
		},
	};
}

describe("LogoutCommand", () => {
	/** In-memory sessions plus the logout command. */
	function setup() {
		const memory = createMemorySessions();
		const audits: AuditEntry[] = [];
		const command = new LogoutCommand({
			refreshTokens: memory.refreshTokens,
			opaqueTokens: memory.opaqueTokens,
			clock: memory.time.clock,
			audit: memoryAudit(audits),
		});
		return { ...memory, command, audits };
	}

	it("revokes the family of the presented token only, and audits it", async () => {
		const { command, sessions, refreshTokens, audits } = setup();
		const current = await sessions.issue(EVE);
		const otherDevice = await sessions.issue(EVE);

		await command.execute(current.refreshToken);

		assert.notEqual(refreshTokens.rows[0]?.revoked_at, null);
		assert.equal(
			refreshTokens.rows.find(
				(row) => row.id === otherDevice.storedRefreshToken.id,
			)?.revoked_at,
			null,
		);
		assert.deepEqual(audits, [
			{
				action: "auth.logout.succeeded",
				message: "Déconnexion",
				actorUserId: EVE.id,
				targetType: "user",
				targetId: EVE.id,
			},
		]);
	});

	it("is idempotent for a missing, unknown or already revoked token", async () => {
		const { command, sessions, audits } = setup();
		const current = await sessions.issue(EVE);

		await command.execute(current.refreshToken);
		await command.execute(current.refreshToken);
		await command.execute(null);
		await command.execute("forged");
		assert.equal(audits.length, 1);
	});
});

describe("LogoutAllCommand", () => {
	it("revokes every session of the user only, and audits the count", async () => {
		const memory = createMemorySessions();
		const audits: AuditEntry[] = [];
		const command = new LogoutAllCommand({
			refreshTokens: memory.refreshTokens,
			clock: memory.time.clock,
			audit: memoryAudit(audits),
		});
		await memory.sessions.issue(EVE);
		await memory.sessions.issue(EVE);
		const other = await memory.sessions.issue(MAX);

		assert.equal(await command.execute(EVE), 2);

		for (const row of memory.refreshTokens.rows) {
			const expected = row.id === other.storedRefreshToken.id;
			assert.equal(row.revoked_at === null, expected);
		}
		assert.equal(audits[0]?.action, "auth.logout_all.succeeded");
		assert.equal(audits[0]?.actorUserId, EVE.id);
		assert.deepEqual(audits[0]?.changes, { revoked_count: 2 });
		// Nothing left to revoke the second time.
		assert.equal(await command.execute(EVE), 0);
	});
});
