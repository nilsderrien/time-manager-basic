/**
 * Fixes the gaps between the initial schema and the validated backend plan
 * (PLAN-DEV-BACKEND, "Écarts schéma / doc à corriger par migration"):
 *
 * - teams: `description TEXT NULL` (required by the subject) + `updated_at`;
 * - users: email uniqueness becomes case-insensitive (unique index on
 *   lower(email) replaces the case-sensitive constraint) and a new
 *   `must_change_password` flag for temporary passwords;
 * - departments: unique `name` + `updated_at`;
 * - leave_request_status: new `cancelled` value (leave cancelled by its author);
 * - leave_requests / late_justifications: `updated_at`, both are modified
 *   when a manager reviews them.
 *
 * The "duplicated foreign keys on teams" gap only existed in the former
 * database/init.sql: migration 0001 already creates a single FK per column.
 */
import { DataTypes } from "sequelize";
import { inTransaction, type Migration } from "../migration.js";
import { timestampNow } from "./columns.js";

/** Tables that receive an `updated_at` column in this migration. */
const TABLES_GAINING_UPDATED_AT = [
	"teams",
	"departments",
	"leave_requests",
	"late_justifications",
] as const;

export const fixSchemaGaps: Migration = {
	name: "202612140006-fix-schema-gaps",

	async up({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			const sql = (statement: string) =>
				queryInterface.sequelize.query(statement, { transaction });

			await queryInterface.addColumn(
				"teams",
				"description",
				{ type: DataTypes.TEXT, allowNull: true },
				{ transaction },
			);
			for (const table of TABLES_GAINING_UPDATED_AT) {
				await queryInterface.addColumn(table, "updated_at", timestampNow(), {
					transaction,
				});
			}

			// Case-insensitive uniqueness: "Alice@x.com" and "alice@x.com" are
			// the same account. The functional index also serves the login
			// lookup `WHERE lower(email) = lower($1)`.
			await sql("ALTER TABLE users DROP CONSTRAINT users_email_key");
			await sql(
				"CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email))",
			);
			await queryInterface.addColumn(
				"users",
				"must_change_password",
				{ type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				{ transaction },
			);

			await sql(
				"ALTER TABLE departments ADD CONSTRAINT departments_name_key UNIQUE (name)",
			);

			// Allowed inside a transaction since PostgreSQL 12; the new value
			// becomes usable once this migration commits.
			await sql(
				"ALTER TYPE leave_request_status ADD VALUE IF NOT EXISTS 'cancelled'",
			);
		});
	},

	async down({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			const sql = (statement: string) =>
				queryInterface.sequelize.query(statement, { transaction });

			// PostgreSQL cannot remove an enum value: the type is rebuilt
			// without it. Refuse rather than silently rewriting real data.
			const [rows] = await queryInterface.sequelize.query(
				"SELECT count(*)::int AS count FROM leave_requests WHERE status = 'cancelled'",
				{ transaction },
			);
			const cancelled = (rows as Array<{ count: number }>)[0]?.count ?? 0;
			if (cancelled > 0) {
				throw new Error(
					`Cannot revert: ${cancelled} leave request(s) have the "cancelled" status`,
				);
			}
			await sql("ALTER TABLE leave_requests ALTER COLUMN status DROP DEFAULT");
			await sql(
				"ALTER TYPE leave_request_status RENAME TO leave_request_status_old",
			);
			await sql(
				"CREATE TYPE leave_request_status AS ENUM ('pending', 'approved', 'rejected')",
			);
			await sql(
				"ALTER TABLE leave_requests ALTER COLUMN status TYPE leave_request_status USING status::text::leave_request_status",
			);
			await sql(
				"ALTER TABLE leave_requests ALTER COLUMN status SET DEFAULT 'pending'",
			);
			await sql("DROP TYPE leave_request_status_old");

			await sql("ALTER TABLE departments DROP CONSTRAINT departments_name_key");

			await queryInterface.removeColumn("users", "must_change_password", {
				transaction,
			});
			await sql("DROP INDEX users_email_lower_key");
			await sql(
				"ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE (email)",
			);

			for (const table of TABLES_GAINING_UPDATED_AT) {
				await queryInterface.removeColumn(table, "updated_at", {
					transaction,
				});
			}
			await queryInterface.removeColumn("teams", "description", {
				transaction,
			});
		});
	},
};
