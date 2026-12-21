/**
 * Unit tests of the audit service with an in-memory repository (no
 * database): defaults, redaction and transaction forwarding.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
	AuditLogRepository,
	NewAuditLog,
} from "../../src/domain/repositories/audit-log.repository.js";
import type {
	TransactionHandle,
	TransactionOptions,
} from "../../src/domain/transaction.js";
import { AuditService } from "../../src/usecases/services/audit.service.js";

/** Repository fake that keeps the inserted rows and their options. */
function memoryRepository() {
	const rows: Array<{ log: NewAuditLog; options?: TransactionOptions }> = [];
	const repository: AuditLogRepository = {
		create: async (log, options) => {
			rows.push(options === undefined ? { log } : { log, options });
		},
		list: async () => ({ rows: [], total: 0 }),
	};
	return { rows, repository };
}

describe("AuditService", () => {
	it("fills the defaults of an entry", async () => {
		const { rows, repository } = memoryRepository();
		await new AuditService(repository).record({
			action: "auth.login.succeeded",
			message: "Connexion réussie",
		});

		assert.deepEqual(rows[0]?.log, {
			actor_user_id: null,
			target_type: null,
			target_id: null,
			gravity: "low",
			action: "auth.login.succeeded",
			reason: null,
			message: "Connexion réussie",
			changes: null,
		});
	});

	it("redacts secrets from changes and reason", async () => {
		const { rows, repository } = memoryRepository();
		await new AuditService(repository).record({
			action: "user.password.changed",
			message: "Mot de passe modifié",
			reason: "Bearer leaked-token",
			changes: { password: { before: "old", after: "new" }, role: "admin" },
		});

		assert.equal(rows[0]?.log.reason, "[REDACTED]");
		assert.deepEqual(rows[0]?.log.changes, {
			password: "[REDACTED]",
			role: "admin",
		});
	});

	it("writes inside the caller's transaction", async () => {
		const { rows, repository } = memoryRepository();
		const transaction = {} as TransactionHandle;
		await new AuditService(repository).record(
			{ action: "team.created", message: "Équipe créée" },
			{ transaction },
		);

		assert.equal(rows[0]?.options?.transaction, transaction);
	});

	it("refuses an action longer than its column", async () => {
		const { repository } = memoryRepository();
		await assert.rejects(
			new AuditService(repository).record({
				action: "x".repeat(101),
				message: "too long",
			}),
			{ message: /too long/ },
		);
	});
});
