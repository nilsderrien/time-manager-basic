/**
 * Sequelize model of the `refresh_tokens` table: application session tokens.
 * Only a hash of the token is stored; it is excluded by the default scope.
 * Token lookup code must use `RefreshToken.scope("withTokenHash")`.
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

export class RefreshToken extends Model<
	InferAttributes<RefreshToken>,
	InferCreationAttributes<RefreshToken>
> {
	declare id: CreationOptional<number>;
	declare user_id: number;
	/** Hash of the opaque token sent to the client, never the token itself. */
	declare token_hash: string;
	declare expires_at: Date;
	declare revoked_at: CreationOptional<Date | null>;
	declare created_at: CreationOptional<Date>;

	declare user?: NonAttribute<User>;
}

RefreshToken.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		user_id: { type: DataTypes.INTEGER, allowNull: false },
		token_hash: { type: DataTypes.STRING(255), allowNull: false },
		expires_at: { type: DataTypes.DATE, allowNull: false },
		revoked_at: { type: DataTypes.DATE, allowNull: true },
		created_at: DataTypes.DATE,
	},
	{
		sequelize,
		tableName: "refresh_tokens",
		modelName: "RefreshToken",
		updatedAt: false,
		defaultScope: { attributes: { exclude: ["token_hash"] } },
		scopes: { withTokenHash: {} },
	},
);
