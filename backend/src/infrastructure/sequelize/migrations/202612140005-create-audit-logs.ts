/**
 * Initial migration 5/5: audit log of sensitive actions. Faithful to
 * documentation/schema.dbml.
 *
 * actor_user_id uses ON DELETE SET NULL so audit entries survive the removal
 * of the account that performed the action.
 */
import { DataTypes } from "sequelize";
import { inTransaction, type Migration } from "../migration.js";
import { foreignKey, primaryKey, timestampNow } from "./columns.js";

export const createAuditLogs: Migration = {
	name: "202612140005-create-audit-logs",

	async up({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			await queryInterface.createTable(
				"audit_logs",
				{
					id: primaryKey(),
					// Null for system actions or once the actor has been deleted.
					actor_user_id: foreignKey("users", true, "SET NULL"),
					target_type: { type: DataTypes.STRING(50), allowNull: true },
					target_id: { type: DataTypes.INTEGER, allowNull: true },
					gravity: {
						type: "audit_log_gravity",
						allowNull: false,
						defaultValue: "low",
					},
					action: { type: DataTypes.STRING(100), allowNull: false },
					reason: { type: DataTypes.TEXT, allowNull: true },
					message: { type: DataTypes.TEXT, allowNull: false },
					// Before/after summary; must never contain secrets.
					changes: { type: DataTypes.JSONB, allowNull: true },
					created_at: timestampNow(),
				},
				{ transaction },
			);
		});
	},

	async down({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			await queryInterface.dropTable("audit_logs", { transaction });
		});
	},
};
