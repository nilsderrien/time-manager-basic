/**
 * Sequelize implementation of the AuditLogRepository port: inserts rows in
 * `audit_logs` through the AuditLog model, inside the caller's transaction
 * when one is given.
 */

import { Op, type WhereOptions } from "sequelize";
import type { PageSlice } from "../../../domain/pagination.js";
import { toLimitOffset } from "../../../domain/pagination.js";
import type {
	AuditLogListFilters,
	AuditLogRecord,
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

	async list(filters: AuditLogListFilters): Promise<PageSlice<AuditLogRecord>> {
		const { limit, offset } = toLimitOffset(filters);
		const conditions: WhereOptions[] = [];

		if (filters.actorId !== undefined) {
			conditions.push({ actor_user_id: filters.actorId });
		}
		if (filters.action !== undefined) {
			conditions.push({ action: filters.action });
		}
		if (filters.resourceType !== undefined) {
			conditions.push({ target_type: filters.resourceType });
		}
		if (filters.resourceId !== undefined) {
			conditions.push({ target_id: filters.resourceId });
		}
		if (filters.gravity !== undefined) {
			conditions.push({ gravity: filters.gravity });
		}
		if (filters.from !== undefined) {
			conditions.push({ created_at: { [Op.gte]: new Date(filters.from) } });
		}
		if (filters.to !== undefined) {
			conditions.push({ created_at: { [Op.lte]: new Date(filters.to) } });
		}

		const { rows, count } = await AuditLog.findAndCountAll({
			attributes: [
				"id",
				"actor_user_id",
				"target_type",
				"target_id",
				"gravity",
				"action",
				"reason",
				"message",
				"changes",
				"created_at",
			],
			where: conditions.length === 0 ? {} : { [Op.and]: conditions },
			order: [
				["created_at", "DESC"],
				["id", "DESC"],
			],
			limit,
			offset,
		});

		return {
			rows: rows.map((row) => ({
				id: row.id,
				actor_user_id: row.actor_user_id,
				target_type: row.target_type,
				target_id: row.target_id,
				gravity: row.gravity,
				action: row.action,
				reason: row.reason,
				message: row.message,
				changes: row.changes,
				created_at: row.created_at,
			})),
			total: count,
		};
	}
}
