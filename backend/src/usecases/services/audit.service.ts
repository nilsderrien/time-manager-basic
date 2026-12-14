/**
 * Audit service: the AuditTrail implementation used by every use case.
 *
 * It normalizes an AuditEntry into an `audit_logs` row, redacts every secret
 * from `changes` (and from the reason) before it reaches the database, then
 * delegates the insert to the repository, inside the caller's transaction
 * when one is given.
 */
import {
	AUDIT_LIMITS,
	type AuditEntry,
	type AuditTrail,
} from "../../domain/audit.js";
import { redactObject, redactSecrets } from "../../domain/redaction.js";
import type { AuditLogRepository } from "../../domain/repositories/audit-log.repository.js";
import type { TransactionOptions } from "../../domain/transaction.js";

export class AuditService implements AuditTrail {
	constructor(private readonly logs: AuditLogRepository) {}

	/**
	 * @throws Error when the action or target type exceeds its column size
	 *   (a programming error, caught by the tests rather than truncated).
	 */
	async record(
		entry: AuditEntry,
		options: TransactionOptions = {},
	): Promise<void> {
		if (entry.action.length > AUDIT_LIMITS.action) {
			throw new Error(`Audit action too long: ${entry.action}`);
		}
		if ((entry.targetType?.length ?? 0) > AUDIT_LIMITS.targetType) {
			throw new Error(`Audit target type too long: ${entry.targetType}`);
		}

		const reason = entry.reason ?? null;
		await this.logs.create(
			{
				actor_user_id: entry.actorUserId ?? null,
				target_type: entry.targetType ?? null,
				target_id: entry.targetId ?? null,
				gravity: entry.gravity ?? "low",
				action: entry.action,
				// A free-text reason that is a credential by itself is hidden too.
				reason: reason === null ? null : String(redactSecrets(reason)),
				message: entry.message,
				changes: entry.changes ? redactObject(entry.changes) : null,
			},
			options,
		);
	}
}
