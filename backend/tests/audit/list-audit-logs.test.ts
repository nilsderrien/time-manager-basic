import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
	AuditLogListFilters,
	AuditLogRecord,
	AuditLogRepository,
	NewAuditLog,
} from "../../src/domain/repositories/audit-log.repository.js";
import type { TransactionOptions } from "../../src/domain/transaction.js";
import { ListAuditLogsQuery } from "../../src/usecases/queries/list-audit-logs.query.js";

describe("ListAuditLogsQuery", () => {
	it("returns a paginated DTO and redacts legacy secrets", async () => {
		let receivedFilters: AuditLogListFilters | undefined;
		const row: AuditLogRecord = {
			id: 12,
			actor_user_id: 3,
			target_type: "user",
			target_id: 8,
			gravity: "high",
			action: "user.updated",
			reason: "Bearer leaked-token",
			message: "eyJheader.payload.signature",
			changes: {
				password: "old-password",
				profile: { refreshToken: "old-token" },
			},
			created_at: new Date("2026-12-20T10:00:00.000Z"),
		};
		const repository: AuditLogRepository = {
			create: async (_log: NewAuditLog, _options?: TransactionOptions) => {},
			list: async (filters) => {
				receivedFilters = filters;
				return { rows: [row], total: 25 };
			},
		};
		const filters: AuditLogListFilters = {
			actorId: 3,
			action: "user.updated",
			resourceType: "user",
			resourceId: 8,
			gravity: "high",
			from: "2026-12-01T00:00:00.000Z",
			to: "2026-12-31T23:59:59.999Z",
			page: 2,
			limit: 10,
		};

		const result = await new ListAuditLogsQuery(repository).execute(filters);

		assert.deepEqual(receivedFilters, filters);
		assert.equal(result.page, 2);
		assert.equal(result.limit, 10);
		assert.equal(result.total, 25);
		assert.deepEqual(result.data[0], {
			id: 12,
			actor_user_id: 3,
			target_type: "user",
			target_id: 8,
			gravity: "high",
			action: "user.updated",
			reason: "[REDACTED]",
			message: "[REDACTED]",
			changes: {
				password: "[REDACTED]",
				profile: { refreshToken: "[REDACTED]" },
			},
			created_at: "2026-12-20T10:00:00.000Z",
		});
	});
});
