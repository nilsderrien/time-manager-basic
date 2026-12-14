/**
 * Integration tests of the audit service against PostgreSQL: rows are
 * written through the Sequelize model, with secrets redacted, and an entry
 * recorded inside a transaction disappears when that transaction rolls back.
 * Skipped unless DB_HOST is set; no row is left behind.
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type { TransactionHandle } from "../../src/domain/transaction.js";
import { AuditLog } from "../../src/infrastructure/sequelize/models/index.js";
import { SequelizeAuditLogRepository } from "../../src/infrastructure/sequelize/repositories/sequelize-audit-log.repository.js";
import { sequelize } from "../../src/infrastructure/sequelize/sequelize.js";
import {
	SequelizeTransactionManager,
	toSequelizeTransaction,
} from "../../src/infrastructure/sequelize/transaction-manager.js";
import { AuditService } from "../../src/usecases/services/audit.service.js";

const audit = new AuditService(new SequelizeAuditLogRepository());
const transactions = new SequelizeTransactionManager(sequelize);

/** Error used to force a rollback in the tests. */
class Rollback extends Error {}

describe("audit service on PostgreSQL", { skip: !process.env.DB_HOST }, () => {
	after(() => sequelize.close());

	it("stores the entry with redacted changes inside the transaction", async () => {
		await assert.rejects(
			transactions.run(async (transaction: TransactionHandle) => {
				await audit.record(
					{
						action: "test.audit.inside",
						message: "Inside a transaction",
						gravity: "high",
						changes: { token_hash: "abcdef", is_active: false },
					},
					{ transaction },
				);

				// Visible inside the transaction...
				const inside = await AuditLog.findOne({
					where: { action: "test.audit.inside" },
					transaction: toSequelizeTransaction(transaction) ?? null,
				});
				assert.equal(inside?.gravity, "high");
				assert.deepEqual(inside?.changes, {
					token_hash: "[REDACTED]",
					is_active: false,
				});

				// ...but not from another connection before the commit.
				const outside = await AuditLog.count({
					where: { action: "test.audit.inside" },
				});
				assert.equal(outside, 0);
				throw new Rollback();
			}),
			Rollback,
		);

		// Rolled back with the transaction.
		assert.equal(
			await AuditLog.count({ where: { action: "test.audit.inside" } }),
			0,
		);
	});
});
