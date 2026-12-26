/**
 * Sequelize model of the `teams` table: a team belongs to a department and
 * is led by one manager (`id_manager`). Members reference their team through
 * `users.team_id`.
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
import type { Department } from "./department.model.js";
import type { User } from "./user.model.js";

export class Team extends Model<
	InferAttributes<Team>,
	InferCreationAttributes<Team>
> {
	declare id: CreationOptional<number>;
	declare name: string;
	declare description: CreationOptional<string | null>;
	declare id_manager: number;
	declare department_id: number;
	/** Successor proposed by a manager who left, waiting for an admin. */
	declare proposed_manager_id: CreationOptional<number | null>;
	declare created_at: CreationOptional<Date>;
	declare updated_at: CreationOptional<Date>;

	/** Manager of the team (loaded with `include: "manager"`). */
	declare manager?: NonAttribute<User>;
	/** Department of the team (loaded with `include: "department"`). */
	declare department?: NonAttribute<Department>;
	/** Members of the team (loaded with `include: "members"`). */
	declare members?: NonAttribute<User[]>;
}

Team.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		name: { type: DataTypes.STRING(100), allowNull: false },
		description: { type: DataTypes.TEXT, allowNull: true },
		id_manager: { type: DataTypes.INTEGER, allowNull: false },
		department_id: { type: DataTypes.INTEGER, allowNull: false },
		proposed_manager_id: { type: DataTypes.INTEGER, allowNull: true },
		created_at: DataTypes.DATE,
		updated_at: DataTypes.DATE,
	},
	{ sequelize, tableName: "teams", modelName: "Team" },
);
