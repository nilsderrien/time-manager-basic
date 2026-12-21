/**
 * Read-only query use case for the audit journal. It maps selected rows to
 * the public DTO and redacts legacy values before they leave the backend.
 */
import type { AuditLog } from "@time-manager/contracts";
import type { Page } from "../../domain/pagination.js";
import { createPage, mapPage } from "../../domain/pagination.js";
import { redactSecrets } from "../../domain/redaction.js";
import type {
	AuditLogListFilters,
	AuditLogRepository,
} from "../../domain/repositories/audit-log.repository.js";

export class ListAuditLogsQuery {
	constructor(private readonly logs: AuditLogRepository) {}

	async execute(filters: AuditLogListFilters): Promise<Page<AuditLog>> {
		const { page, limit } = filters;
		const result = await this.logs.list(filters);
		return mapPage(createPage(result, { page, limit }), (row) => ({
			id: row.id,
			actor_user_id: row.actor_user_id,
			target_type: row.target_type,
			target_id: row.target_id,
			gravity: row.gravity,
			action: row.action,
			reason: row.reason === null ? null : String(redactSecrets(row.reason)),
			message: String(redactSecrets(row.message)),
			changes: row.changes === null ? null : redactSecrets(row.changes),
			created_at: row.created_at.toISOString(),
		}));
	}
}
