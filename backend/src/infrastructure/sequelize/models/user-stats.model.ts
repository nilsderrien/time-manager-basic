/**
 * Sequelize model of the `user_stats` table: statistics of an employee
 * aggregated over a period (derived from the time entries, recomputed and
 * upserted on demand). One row per (user, period_start, period_end).
 *
 * No Sequelize timestamps: `calculated_at` is set explicitly on each upsert.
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
import type { User } from "./user.model.js";

export class UserStats extends Model<
	InferAttributes<UserStats>,
	InferCreationAttributes<UserStats>
> {
	declare id: CreationOptional<number>;
	declare user_id: number;
	declare period_start: string;
	declare period_end: string;
	declare total_worked_minutes: CreationOptional<number>;
	/**
	 * DECIMAL(8,2): returned as a string by the pg driver to avoid losing
	 * precision; convert explicitly when computing.
	 */
	declare average_lateness_minutes: CreationOptional<string>;
	declare calculated_at: CreationOptional<Date>;

	declare user?: NonAttribute<User>;
}

UserStats.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		user_id: { type: DataTypes.INTEGER, allowNull: false },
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
		calculated_at: {
			type: DataTypes.DATE,
			allowNull: false,
			defaultValue: DataTypes.NOW,
		},
	},
	{
		sequelize,
		tableName: "user_stats",
		modelName: "UserStats",
		timestamps: false,
	},
);
