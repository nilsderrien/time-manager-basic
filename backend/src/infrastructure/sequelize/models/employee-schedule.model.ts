/**
 * Sequelize model of the `employee_schedules` table: the usual working hours
 * of an employee for one ISO day of the week (one row per user and day).
 * The table only tracks `updated_at` (no `created_at`).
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

export class EmployeeSchedule extends Model<
	InferAttributes<EmployeeSchedule>,
	InferCreationAttributes<EmployeeSchedule>
> {
	declare id: CreationOptional<number>;
	declare user_id: number;
	/** 1 = Monday ... 7 = Sunday. */
	declare day_of_week: number;
	/** Local time "HH:MM:SS". */
	declare start_time: string;
	/** Local time "HH:MM:SS", strictly after start_time. */
	declare end_time: string;
	declare updated_at: CreationOptional<Date>;

	declare user?: NonAttribute<User>;
}

EmployeeSchedule.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		user_id: { type: DataTypes.INTEGER, allowNull: false },
		day_of_week: {
			type: DataTypes.INTEGER,
			allowNull: false,
			validate: { min: 1, max: 7 },
		},
		start_time: { type: DataTypes.TIME, allowNull: false },
		end_time: { type: DataTypes.TIME, allowNull: false },
		updated_at: DataTypes.DATE,
	},
	{
		sequelize,
		tableName: "employee_schedules",
		modelName: "EmployeeSchedule",
		createdAt: false,
	},
);
