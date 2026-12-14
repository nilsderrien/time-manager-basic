/**
 * Sequelize model of the `users` table: employees, managers and admins.
 *
 * The password hash is excluded by the default scope so it can never leak
 * through a regular query or a JSON response. Only authentication code
 * should use `User.scope("withPassword")`.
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
import { USER_ROLES, type UserRole } from "./enums.js";
import type { Team } from "./team.model.js";

export class User extends Model<
	InferAttributes<User>,
	InferCreationAttributes<User>
> {
	declare id: CreationOptional<number>;
	declare first_name: string;
	declare last_name: string;
	declare email: string;
	declare phone_number: CreationOptional<string | null>;
	/** scrypt hash "salt:hash", null when the account has no password. */
	declare password: CreationOptional<string | null>;
	declare role: CreationOptional<UserRole>;
	declare profile_picture: CreationOptional<string | null>;
	/** ISO date (YYYY-MM-DD). */
	declare contract_start_date: string;
	/** ISO date (YYYY-MM-DD), null for an open-ended contract. */
	declare contract_end_date: CreationOptional<string | null>;
	declare team_id: CreationOptional<number | null>;
	declare is_active: CreationOptional<boolean>;
	/** True while the user still has to replace a temporary password. */
	declare must_change_password: CreationOptional<boolean>;
	declare created_at: CreationOptional<Date>;
	declare updated_at: CreationOptional<Date>;

	/** Team the user belongs to (loaded with `include: "team"`). */
	declare team?: NonAttribute<Team | null>;
	/** Teams managed by the user (loaded with `include: "managedTeams"`). */
	declare managedTeams?: NonAttribute<Team[]>;

	/**
	 * Defense in depth: never serialize the password hash, even when the
	 * instance was loaded with the `withPassword` scope.
	 */
	override toJSON(): object {
		const { password: _password, ...values } = this.get();
		return values;
	}
}

User.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		first_name: { type: DataTypes.STRING(100), allowNull: false },
		last_name: { type: DataTypes.STRING(100), allowNull: false },
		// Unique case-insensitively in the database (index on lower(email)).
		email: {
			type: DataTypes.STRING(255),
			allowNull: false,
			validate: { isEmail: true },
		},
		phone_number: { type: DataTypes.STRING(20), allowNull: true },
		password: { type: DataTypes.STRING(255), allowNull: true },
		role: {
			type: DataTypes.ENUM(...USER_ROLES),
			allowNull: false,
			defaultValue: "employee",
		},
		profile_picture: { type: DataTypes.STRING(255), allowNull: true },
		contract_start_date: { type: DataTypes.DATEONLY, allowNull: false },
		contract_end_date: { type: DataTypes.DATEONLY, allowNull: true },
		team_id: { type: DataTypes.INTEGER, allowNull: true },
		is_active: {
			type: DataTypes.BOOLEAN,
			allowNull: false,
			defaultValue: true,
		},
		must_change_password: {
			type: DataTypes.BOOLEAN,
			allowNull: false,
			defaultValue: false,
		},
		created_at: DataTypes.DATE,
		updated_at: DataTypes.DATE,
	},
	{
		sequelize,
		tableName: "users",
		modelName: "User",
		defaultScope: { attributes: { exclude: ["password"] } },
		scopes: {
			// Every column, password hash included: authentication only.
			withPassword: {},
		},
	},
);
