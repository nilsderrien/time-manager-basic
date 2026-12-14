/**
 * Initial migration 1/5: PostgreSQL enum types, users, departments and teams.
 *
 * Faithful to documentation/schema.dbml. `users.team_id` and
 * `teams.id_manager` reference each other, so the users -> teams foreign key
 * is added once both tables exist.
 *
 * Foreign key behaviour on delete:
 * - teams.id_manager / teams.department_id: RESTRICT, a manager or a
 *   department still in use cannot be deleted (users are deactivated, not
 *   deleted; see PLAN-DEV-BACKEND D11).
 * - users.team_id: SET NULL, deleting a team detaches its members.
 */
import { DataTypes } from "sequelize";
import { inTransaction, type Migration } from "../migration.js";
import { foreignKey, primaryKey, timestampNow } from "./columns.js";

/** Enum types created by this migration, with their allowed values. */
const ENUM_TYPES = {
	user_role: ["admin", "manager", "employee"],
	late_justification_status: ["pending", "approved", "rejected"],
	leave_request_status: ["pending", "approved", "rejected"],
	audit_log_gravity: ["low", "medium", "high", "fatal"],
} as const;

export const createEnumsAndOrganization: Migration = {
	name: "202612140001-create-enums-and-organization",

	async up({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			// Enum types are created with static SQL so they keep the names of
			// schema.dbml (Sequelize would otherwise generate "enum_<table>_<col>").
			// The values are constants of this file, never user input.
			for (const [typeName, values] of Object.entries(ENUM_TYPES)) {
				const labels = values.map((value) => `'${value}'`).join(", ");
				await queryInterface.sequelize.query(
					`CREATE TYPE ${typeName} AS ENUM (${labels})`,
					{ transaction },
				);
			}

			await queryInterface.createTable(
				"users",
				{
					id: primaryKey(),
					first_name: { type: DataTypes.STRING(100), allowNull: false },
					last_name: { type: DataTypes.STRING(100), allowNull: false },
					email: {
						type: DataTypes.STRING(255),
						allowNull: false,
						unique: true,
					},
					phone_number: { type: DataTypes.STRING(20), allowNull: true },
					// scrypt hash "salt:hash"; null for accounts without a password
					// (invitation pending or Microsoft login only).
					password: { type: DataTypes.STRING(255), allowNull: true },
					role: {
						// Raw type name: refers to the enum created above.
						type: "user_role",
						allowNull: false,
						defaultValue: "employee",
					},
					profile_picture: { type: DataTypes.STRING(255), allowNull: true },
					contract_start_date: { type: DataTypes.DATEONLY, allowNull: false },
					contract_end_date: {
						type: DataTypes.DATEONLY,
						allowNull: true,
						defaultValue: null,
					},
					// Foreign key added below, once the teams table exists.
					team_id: { type: DataTypes.INTEGER, allowNull: true },
					is_active: {
						type: DataTypes.BOOLEAN,
						allowNull: false,
						defaultValue: true,
					},
					created_at: timestampNow(),
					updated_at: timestampNow(),
				},
				{ transaction },
			);

			await queryInterface.createTable(
				"departments",
				{
					id: primaryKey(),
					name: { type: DataTypes.STRING(100), allowNull: false },
					created_at: timestampNow(),
				},
				{ transaction },
			);

			await queryInterface.createTable(
				"teams",
				{
					id: primaryKey(),
					name: { type: DataTypes.STRING(100), allowNull: false },
					id_manager: foreignKey("users", false, "RESTRICT"),
					department_id: foreignKey("departments", false, "RESTRICT"),
					created_at: timestampNow(),
				},
				{ transaction },
			);

			await queryInterface.addConstraint("users", {
				name: "users_team_id_fkey",
				type: "foreign key",
				fields: ["team_id"],
				references: { table: "teams", field: "id" },
				onUpdate: "CASCADE",
				onDelete: "SET NULL",
				transaction,
			});
		});
	},

	async down({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			// Break the users <-> teams cycle before dropping the tables.
			await queryInterface.removeConstraint("users", "users_team_id_fkey", {
				transaction,
			});
			await queryInterface.dropTable("teams", { transaction });
			await queryInterface.dropTable("departments", { transaction });
			await queryInterface.dropTable("users", { transaction });

			for (const typeName of Object.keys(ENUM_TYPES).reverse()) {
				await queryInterface.sequelize.query(`DROP TYPE ${typeName}`, {
					transaction,
				});
			}
		});
	},
};
