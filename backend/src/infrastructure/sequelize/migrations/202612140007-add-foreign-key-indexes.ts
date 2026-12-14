/**
 * Adds indexes on foreign key columns used by frequent lookups.
 *
 * PostgreSQL does not index foreign keys automatically. Without these
 * indexes, filtering by team/user/manager scans whole tables and every
 * DELETE or key update on a referenced row has to scan the referencing table.
 * Columns already covered by the leading column of a unique constraint or of
 * an existing index (e.g. time_entries.user_id, employee_schedules.user_id,
 * user_stats.user_id, leave_requests.user_id/manager_id,
 * late_justifications.time_entry_id) are skipped.
 */
import { inTransaction, type Migration } from "../migration.js";

/** Index name -> [table, columns]. */
const INDEXES: Record<string, [string, string[]]> = {
	users_team_id_idx: ["users", ["team_id"]],
	teams_id_manager_idx: ["teams", ["id_manager"]],
	teams_department_id_idx: ["teams", ["department_id"]],
	time_entry_corrections_time_entry_id_idx: [
		"time_entry_corrections",
		["time_entry_id"],
	],
	time_entry_corrections_corrected_by_idx: [
		"time_entry_corrections",
		["corrected_by"],
	],
	late_justifications_user_id_idx: ["late_justifications", ["user_id"]],
	late_justifications_manager_id_status_idx: [
		"late_justifications",
		["manager_id", "status"],
	],
	refresh_tokens_user_id_idx: ["refresh_tokens", ["user_id"]],
	password_reset_tokens_user_id_idx: ["password_reset_tokens", ["user_id"]],
	oauth_accounts_user_id_idx: ["oauth_accounts", ["user_id"]],
	audit_logs_actor_user_id_idx: ["audit_logs", ["actor_user_id"]],
	// Audit logs are listed by period, most recent first (GET /audit-logs).
	audit_logs_created_at_idx: ["audit_logs", ["created_at"]],
};

export const addForeignKeyIndexes: Migration = {
	name: "202612140007-add-foreign-key-indexes",

	async up({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			for (const [name, [table, fields]] of Object.entries(INDEXES)) {
				await queryInterface.addIndex(table, fields, { name, transaction });
			}
		});
	},

	async down({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			for (const [name, [table]] of Object.entries(INDEXES)) {
				await queryInterface.removeIndex(table, name, { transaction });
			}
		});
	},
};
