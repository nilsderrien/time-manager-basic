/**
 * Initial migration 3/5: late justifications and leave requests submitted by
 * employees and reviewed by their manager. Faithful to
 * documentation/schema.dbml.
 *
 * Foreign key behaviour on delete:
 * - late_justifications.time_entry_id: CASCADE, a justification belongs to
 *   exactly one time entry (one-to-one, enforced by a UNIQUE constraint).
 * - user_id / manager_id: RESTRICT, requests are part of the HR history and
 *   must not vanish with an account (accounts are deactivated instead).
 */
import { DataTypes } from "sequelize";
import { inTransaction, type Migration } from "../migration.js";
import { foreignKey, primaryKey, timestampNow } from "./columns.js";

export const createRequests: Migration = {
	name: "202612140003-create-requests",

	async up({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			await queryInterface.createTable(
				"late_justifications",
				{
					id: primaryKey(),
					time_entry_id: {
						...foreignKey("time_entries", false, "CASCADE"),
						unique: true,
					},
					user_id: foreignKey("users", false, "RESTRICT"),
					manager_id: foreignKey("users", false, "RESTRICT"),
					reason: { type: DataTypes.TEXT, allowNull: false },
					status: {
						type: "late_justification_status",
						allowNull: false,
						defaultValue: "pending",
					},
					manager_comment: { type: DataTypes.TEXT, allowNull: true },
					reviewed_at: { type: DataTypes.DATE, allowNull: true },
					created_at: timestampNow(),
				},
				{ transaction },
			);

			// No free-text reason on purpose: avoids collecting health data (GDPR).
			await queryInterface.createTable(
				"leave_requests",
				{
					id: primaryKey(),
					user_id: foreignKey("users", false, "RESTRICT"),
					manager_id: foreignKey("users", false, "RESTRICT"),
					start_date: { type: DataTypes.DATEONLY, allowNull: false },
					end_date: { type: DataTypes.DATEONLY, allowNull: false },
					status: {
						type: "leave_request_status",
						allowNull: false,
						defaultValue: "pending",
					},
					manager_comment: { type: DataTypes.TEXT, allowNull: true },
					reviewed_at: { type: DataTypes.DATE, allowNull: true },
					created_at: timestampNow(),
				},
				{ transaction },
			);
			await queryInterface.sequelize.query(
				`ALTER TABLE leave_requests
					ADD CONSTRAINT leave_requests_date_range_check CHECK (end_date >= start_date)`,
				{ transaction },
			);
			await queryInterface.addIndex(
				"leave_requests",
				["user_id", "created_at"],
				{ name: "leave_requests_user_id_created_at_idx", transaction },
			);
			await queryInterface.addIndex(
				"leave_requests",
				["manager_id", "status"],
				{
					name: "leave_requests_manager_id_status_idx",
					transaction,
				},
			);
		});
	},

	async down({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			await queryInterface.dropTable("leave_requests", { transaction });
			await queryInterface.dropTable("late_justifications", { transaction });
		});
	},
};
