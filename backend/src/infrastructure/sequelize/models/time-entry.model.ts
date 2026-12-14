/**
 * Sequelize model of the `time_entries` table: one clock-in / clock-out
 * period of an employee, with a copy of the schedule planned at clock-in.
 *
 * The database guarantees at most one open entry (h_out null) per user
 * through the partial unique index `time_entries_one_open_per_user`.
 */
import {
	type CreationOptional,
	DataTypes,
	type InferAttributes,
	type InferCreationAttributes,
	Model,
	type NonAttribute,
} from "sequelize";
import { sequelize } from "../sequelize.js";
import type { LateJustification } from "./late-justification.model.js";
import type { TimeEntryCorrection } from "./time-entry-correction.model.js";
import type { User } from "./user.model.js";

export class TimeEntry extends Model<
	InferAttributes<TimeEntry>,
	InferCreationAttributes<TimeEntry>
> {
	declare id: CreationOptional<number>;
	declare user_id: number;
	declare h_in: Date;
	/** Null while the employee is still clocked in. */
	declare h_out: CreationOptional<Date | null>;
	declare scheduled_start_at: Date;
	declare scheduled_end_at: Date;
	/** Work day (YYYY-MM-DD) in the business time zone Europe/Paris. */
	declare date: string;
	declare created_at: CreationOptional<Date>;
	declare updated_at: CreationOptional<Date>;

	declare user?: NonAttribute<User>;
	declare corrections?: NonAttribute<TimeEntryCorrection[]>;
	declare lateJustification?: NonAttribute<LateJustification | null>;
}

TimeEntry.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		user_id: { type: DataTypes.INTEGER, allowNull: false },
		h_in: { type: DataTypes.DATE, allowNull: false },
		h_out: { type: DataTypes.DATE, allowNull: true },
		scheduled_start_at: { type: DataTypes.DATE, allowNull: false },
		scheduled_end_at: { type: DataTypes.DATE, allowNull: false },
		date: { type: DataTypes.DATEONLY, allowNull: false },
		created_at: DataTypes.DATE,
		updated_at: DataTypes.DATE,
	},
	{ sequelize, tableName: "time_entries", modelName: "TimeEntry" },
);
