/**
 * Sequelize model of the `departments` table: company departments, each
 * grouping several teams. Department names are unique.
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
import type { Team } from "./team.model.js";

export class Department extends Model<
	InferAttributes<Department>,
	InferCreationAttributes<Department>
> {
	declare id: CreationOptional<number>;
	declare name: string;
	declare created_at: CreationOptional<Date>;
	declare updated_at: CreationOptional<Date>;

	/** Teams of the department (loaded with `include: "teams"`). */
	declare teams?: NonAttribute<Team[]>;
}

Department.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		name: { type: DataTypes.STRING(100), allowNull: false },
		created_at: DataTypes.DATE,
		updated_at: DataTypes.DATE,
	},
	{ sequelize, tableName: "departments", modelName: "Department" },
);
