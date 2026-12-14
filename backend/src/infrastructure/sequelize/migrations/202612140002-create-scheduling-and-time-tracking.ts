/**
 * Initial migration 2/5: work schedules, time entries, their corrections and
 * the aggregated user statistics. Faithful to documentation/schema.dbml.
 *
 * Foreign key behaviour on delete:
 * - time_entries.user_id: RESTRICT, worked hours are a legal record and must
 *   never disappear with a user (users are deactivated or anonymised).
 * - employee_schedules.user_id / user_stats.user_id: CASCADE, both are
 *   settings or derived data owned by the user.
 * - time_entry_corrections.time_entry_id: CASCADE, a correction has no
 *   meaning without its time entry.
 * - time_entry_corrections.corrected_by: SET NULL, keep the correction even
 *   if the author's account is removed.
 */
import { DataTypes } from "sequelize";
import { inTransaction, type Migration } from "../migration.js";
import { foreignKey, primaryKey, timestampNow } from "./columns.js";

export const createSchedulingAndTimeTracking: Migration = {
	name: "202612140002-create-scheduling-and-time-tracking",

	async up({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			await queryInterface.createTable(
				"employee_schedules",
				{
					id: primaryKey(),
					user_id: foreignKey("users", false, "CASCADE"),
					// ISO day of week: 1 = Monday ... 7 = Sunday.
					day_of_week: { type: DataTypes.INTEGER, allowNull: false },
					start_time: { type: DataTypes.TIME, allowNull: false },
					end_time: { type: DataTypes.TIME, allowNull: false },
					updated_at: timestampNow(),
				},
				{ transaction },
			);
			await queryInterface.sequelize.query(
				`ALTER TABLE employee_schedules
					ADD CONSTRAINT employee_schedules_day_of_week_check CHECK (day_of_week BETWEEN 1 AND 7),
					ADD CONSTRAINT employee_schedules_time_range_check CHECK (end_time > start_time),
					ADD CONSTRAINT employee_schedules_user_id_day_of_week_key UNIQUE (user_id, day_of_week)`,
				{ transaction },
			);

			await queryInterface.createTable(
				"time_entries",
				{
					id: primaryKey(),
					user_id: foreignKey("users", false, "RESTRICT"),
					h_in: { type: DataTypes.DATE, allowNull: false },
					// Null while the period is still open (clocked in).
					h_out: { type: DataTypes.DATE, allowNull: true },
					// Copy of the planned schedule at clock-in time, so later
					// schedule changes do not rewrite lateness history.
					scheduled_start_at: { type: DataTypes.DATE, allowNull: false },
					scheduled_end_at: { type: DataTypes.DATE, allowNull: false },
					// Work day in the business time zone (Europe/Paris), not the
					// UTC date of h_in.
					date: { type: DataTypes.DATEONLY, allowNull: false },
					created_at: timestampNow(),
					updated_at: timestampNow(),
				},
				{ transaction },
			);
			await queryInterface.sequelize.query(
				`ALTER TABLE time_entries
					ADD CONSTRAINT time_entries_h_out_after_h_in_check CHECK (h_out IS NULL OR h_out > h_in),
					ADD CONSTRAINT time_entries_scheduled_range_check CHECK (scheduled_end_at > scheduled_start_at)`,
				{ transaction },
			);
			// At most one open time entry (h_out IS NULL) per employee: this
			// partial unique index makes concurrent clock-ins fail atomically.
			await queryInterface.addIndex("time_entries", ["user_id"], {
				name: "time_entries_one_open_per_user",
				unique: true,
				where: { h_out: null },
				transaction,
			});
			await queryInterface.addIndex("time_entries", ["user_id", "date"], {
				name: "time_entries_user_id_date_idx",
				transaction,
			});

			await queryInterface.createTable(
				"time_entry_corrections",
				{
					id: primaryKey(),
					time_entry_id: foreignKey("time_entries", false, "CASCADE"),
					corrected_by: foreignKey("users", true, "SET NULL"),
					reason: { type: DataTypes.TEXT, allowNull: false },
					old_h_in: { type: DataTypes.DATE, allowNull: true },
					old_h_out: { type: DataTypes.DATE, allowNull: true },
					new_h_in: { type: DataTypes.DATE, allowNull: true },
					new_h_out: { type: DataTypes.DATE, allowNull: true },
					created_at: timestampNow(),
				},
				{ transaction },
			);

			await queryInterface.createTable(
				"user_stats",
				{
					id: primaryKey(),
					user_id: foreignKey("users", false, "CASCADE"),
					period_start: { type: DataTypes.DATEONLY, allowNull: false },
					period_end: { type: DataTypes.DATEONLY, allowNull: false },
					total_worked_minutes: {
						type: DataTypes.INTEGER,
						allowNull: false,
						defaultValue: 0,
					},
					average_lateness_minutes: {
						type: DataTypes.DECIMAL(8, 2),
						allowNull: false,
						defaultValue: 0,
					},
					calculated_at: timestampNow(),
				},
				{ transaction },
			);
			await queryInterface.sequelize.query(
				`ALTER TABLE user_stats
					ADD CONSTRAINT user_stats_period_check CHECK (period_end >= period_start),
					ADD CONSTRAINT user_stats_user_id_period_key UNIQUE (user_id, period_start, period_end)`,
				{ transaction },
			);
		});
	},

	async down({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			await queryInterface.dropTable("user_stats", { transaction });
			await queryInterface.dropTable("time_entry_corrections", {
				transaction,
			});
			await queryInterface.dropTable("time_entries", { transaction });
			await queryInterface.dropTable("employee_schedules", { transaction });
		});
	},
};
