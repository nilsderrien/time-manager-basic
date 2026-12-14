/**
 * Sequelize model of the `leave_requests` table: leave periods requested by an
 * employee and reviewed by the manager. There is deliberately no free-text
 * reason (to avoid collecting health data, GDPR).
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
import { LEAVE_REQUEST_STATUSES, type LeaveRequestStatus } from "./enums.js";
import type { User } from "./user.model.js";

export class LeaveRequest extends Model<
	InferAttributes<LeaveRequest>,
	InferCreationAttributes<LeaveRequest>
> {
	declare id: CreationOptional<number>;
	declare user_id: number;
	declare manager_id: number;
	/** First day of leave (YYYY-MM-DD, inclusive). */
	declare start_date: string;
	/** Last day of leave (YYYY-MM-DD, inclusive, >= start_date). */
	declare end_date: string;
	declare status: CreationOptional<LeaveRequestStatus>;
	declare manager_comment: CreationOptional<string | null>;
	declare reviewed_at: CreationOptional<Date | null>;
	declare created_at: CreationOptional<Date>;
	declare updated_at: CreationOptional<Date>;

	declare user?: NonAttribute<User>;
	declare manager?: NonAttribute<User>;
}

LeaveRequest.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		user_id: { type: DataTypes.INTEGER, allowNull: false },
		manager_id: { type: DataTypes.INTEGER, allowNull: false },
		start_date: { type: DataTypes.DATEONLY, allowNull: false },
		end_date: { type: DataTypes.DATEONLY, allowNull: false },
		status: {
			type: DataTypes.ENUM(...LEAVE_REQUEST_STATUSES),
			allowNull: false,
			defaultValue: "pending",
		},
		manager_comment: { type: DataTypes.TEXT, allowNull: true },
		reviewed_at: { type: DataTypes.DATE, allowNull: true },
		created_at: DataTypes.DATE,
		updated_at: DataTypes.DATE,
	},
	{ sequelize, tableName: "leave_requests", modelName: "LeaveRequest" },
);
