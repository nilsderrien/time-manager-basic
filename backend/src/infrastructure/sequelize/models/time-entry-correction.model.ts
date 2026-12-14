/**
 * Sequelize model of the `time_entry_corrections` table: immutable history of
 * manual corrections applied to a time entry (old and new values plus the
 * mandatory reason). Rows are never updated, so there is no `updated_at`.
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
import type { TimeEntry } from "./time-entry.model.js";
import type { User } from "./user.model.js";

export class TimeEntryCorrection extends Model<
	InferAttributes<TimeEntryCorrection>,
	InferCreationAttributes<TimeEntryCorrection>
> {
	declare id: CreationOptional<number>;
	declare time_entry_id: number;
	/** Author of the correction; null once that account is deleted. */
	declare corrected_by: number | null;
	declare reason: string;
	declare old_h_in: CreationOptional<Date | null>;
	declare old_h_out: CreationOptional<Date | null>;
	declare new_h_in: CreationOptional<Date | null>;
	declare new_h_out: CreationOptional<Date | null>;
	declare created_at: CreationOptional<Date>;

	declare timeEntry?: NonAttribute<TimeEntry>;
	declare corrector?: NonAttribute<User | null>;
}

TimeEntryCorrection.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		time_entry_id: { type: DataTypes.INTEGER, allowNull: false },
		corrected_by: { type: DataTypes.INTEGER, allowNull: true },
		reason: { type: DataTypes.TEXT, allowNull: false },
		old_h_in: { type: DataTypes.DATE, allowNull: true },
		old_h_out: { type: DataTypes.DATE, allowNull: true },
		new_h_in: { type: DataTypes.DATE, allowNull: true },
		new_h_out: { type: DataTypes.DATE, allowNull: true },
		created_at: DataTypes.DATE,
	},
	{
		sequelize,
		tableName: "time_entry_corrections",
		modelName: "TimeEntryCorrection",
		updatedAt: false,
	},
);
