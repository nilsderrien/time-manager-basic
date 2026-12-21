/**
 * Port of the `audit_logs` persistence (append-only: no update, no delete).
 * Implemented in infrastructure/sequelize/repositories.
 */
import type { AuditGravity } from "../audit.js";
import type { PageRequest, PageSlice } from "../pagination.js";
import type { JsonObject } from "../redaction.js";
import type { TransactionOptions } from "../transaction.js";

/** A selected audit row, without a Sequelize model instance. */
export interface AuditLogRecord {
	id: number;
	actor_user_id: number | null;
	target_type: string | null;
	target_id: number | null;
	gravity: AuditGravity;
	action: string;
	reason: string | null;
	message: string;
	changes: unknown;
	created_at: Date;
}

/** Filters and pagination for a read-only audit log listing. */
export interface AuditLogListFilters extends PageRequest {
	actorId?: number | undefined;
	action?: string | undefined;
	resourceType?: string | undefined;
	resourceId?: number | undefined;
	gravity?: AuditGravity | undefined;
	from?: string | undefined;
	to?: string | undefined;
}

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

	/** Lists matching audit rows, newest first, with the matching total. */
	list(filters: AuditLogListFilters): Promise<PageSlice<AuditLogRecord>>;
}
