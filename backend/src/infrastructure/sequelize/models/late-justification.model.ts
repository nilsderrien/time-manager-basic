/**
 * Sequelize model of the `late_justifications` table: justification of a late
 * arrival, linked to exactly one time entry and reviewed by the manager.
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
import {
	LATE_JUSTIFICATION_STATUSES,
	type LateJustificationStatus,
} from "./enums.js";
import type { TimeEntry } from "./time-entry.model.js";
import type { User } from "./user.model.js";

export class LateJustification extends Model<
	InferAttributes<LateJustification>,
	InferCreationAttributes<LateJustification>
> {
	declare id: CreationOptional<number>;
	declare time_entry_id: number;
	declare user_id: number;
	/** Manager in charge of the review, derived from the user's team. */
	declare manager_id: number;
	declare reason: string;
	declare status: CreationOptional<LateJustificationStatus>;
	declare manager_comment: CreationOptional<string | null>;
	declare reviewed_at: CreationOptional<Date | null>;
	declare created_at: CreationOptional<Date>;
	declare updated_at: CreationOptional<Date>;

	declare timeEntry?: NonAttribute<TimeEntry>;
	declare user?: NonAttribute<User>;
	declare manager?: NonAttribute<User>;
}

LateJustification.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		time_entry_id: { type: DataTypes.INTEGER, allowNull: false },
		user_id: { type: DataTypes.INTEGER, allowNull: false },
		manager_id: { type: DataTypes.INTEGER, allowNull: false },
		reason: { type: DataTypes.TEXT, allowNull: false },
		status: {
			type: DataTypes.ENUM(...LATE_JUSTIFICATION_STATUSES),
			allowNull: false,
			defaultValue: "pending",
		},
		manager_comment: { type: DataTypes.TEXT, allowNull: true },
		reviewed_at: { type: DataTypes.DATE, allowNull: true },
		created_at: DataTypes.DATE,
		updated_at: DataTypes.DATE,
	},
	{
		sequelize,
		tableName: "late_justifications",
		modelName: "LateJustification",
	},
);
