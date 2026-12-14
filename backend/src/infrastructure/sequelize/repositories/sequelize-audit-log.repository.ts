/**
 * Sequelize implementation of the AuditLogRepository port: inserts rows in
 * `audit_logs` through the AuditLog model, inside the caller's transaction
 * when one is given.
 */
import type {
	AuditLogRepository,
	NewAuditLog,
} from "../../../domain/repositories/audit-log.repository.js";
import type { TransactionOptions } from "../../../domain/transaction.js";
import { AuditLog } from "../models/index.js";
import { toSequelizeTransaction } from "../transaction-manager.js";

export class SequelizeAuditLogRepository implements AuditLogRepository {
	async create(
		log: NewAuditLog,
		{ transaction }: TransactionOptions = {},
	): Promise<void> {
		const sequelizeTransaction = toSequelizeTransaction(transaction);
		await AuditLog.create(
			log,
			sequelizeTransaction ? { transaction: sequelizeTransaction } : {},
		);
	}
}
