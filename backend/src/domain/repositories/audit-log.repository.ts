/**
 * Port of the `audit_logs` persistence (append-only: no update, no delete).
 * Implemented in infrastructure/sequelize/repositories.
 */
import type { AuditGravity } from "../audit.js";
import type { JsonObject } from "../redaction.js";
import type { TransactionOptions } from "../transaction.js";

/** A row ready to be inserted; `changes` has already been redacted. */
export interface NewAuditLog {
	actor_user_id: number | null;
	target_type: string | null;
	target_id: number | null;
	gravity: AuditGravity;
	action: string;
	reason: string | null;
	message: string;
	changes: JsonObject | null;
}

export interface AuditLogRepository {
	/** Inserts one audit row, inside the given transaction when there is one. */
	create(log: NewAuditLog, options?: TransactionOptions): Promise<void>;
}
