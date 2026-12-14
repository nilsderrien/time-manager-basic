/**
 * Sequelize model of the `password_reset_tokens` table: single-use tokens for
 * a password reset or an account invitation. Only a hash is stored and it is
 * excluded by the default scope (use `scope("withTokenHash")` to verify one).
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
import { PASSWORD_TOKEN_PURPOSES, type PasswordTokenPurpose } from "./enums.js";
import type { User } from "./user.model.js";

export class PasswordResetToken extends Model<
	InferAttributes<PasswordResetToken>,
	InferCreationAttributes<PasswordResetToken>
> {
	declare id: CreationOptional<number>;
	declare user_id: number;
	declare token_hash: string;
	declare purpose: CreationOptional<PasswordTokenPurpose>;
	declare expires_at: Date;
	declare used_at: CreationOptional<Date | null>;
	declare revoked_at: CreationOptional<Date | null>;
	/** Failed verification attempts, used to invalidate brute-forced tokens. */
	declare failed_attempts: CreationOptional<number>;
	declare created_at: CreationOptional<Date>;

	declare user?: NonAttribute<User>;
}

PasswordResetToken.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		user_id: { type: DataTypes.INTEGER, allowNull: false },
		token_hash: { type: DataTypes.STRING(255), allowNull: false },
		purpose: {
			type: DataTypes.STRING(20),
			allowNull: false,
			defaultValue: "reset",
			validate: { isIn: [[...PASSWORD_TOKEN_PURPOSES]] },
		},
		expires_at: { type: DataTypes.DATE, allowNull: false },
		used_at: { type: DataTypes.DATE, allowNull: true },
		revoked_at: { type: DataTypes.DATE, allowNull: true },
		failed_attempts: {
			type: DataTypes.INTEGER,
			allowNull: false,
			defaultValue: 0,
		},
		created_at: DataTypes.DATE,
	},
	{
		sequelize,
		tableName: "password_reset_tokens",
		modelName: "PasswordResetToken",
		updatedAt: false,
		defaultScope: { attributes: { exclude: ["token_hash"] } },
		scopes: { withTokenHash: {} },
	},
);
