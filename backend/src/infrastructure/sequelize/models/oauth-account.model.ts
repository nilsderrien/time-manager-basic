/**
 * Sequelize model of the `oauth_accounts` table: external identities (e.g. a
 * Microsoft account) linked to a user. Only the provider and the provider's
 * user identifier are stored, never an OAuth token.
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

export class OAuthAccount extends Model<
	InferAttributes<OAuthAccount>,
	InferCreationAttributes<OAuthAccount>
> {
	declare id: CreationOptional<number>;
	declare user_id: number;
	/** Identity provider name, e.g. "microsoft". */
	declare provider: string;
	/** Stable user identifier at the provider (unique per provider). */
	declare provider_user_id: string;
	declare created_at: CreationOptional<Date>;

	declare user?: NonAttribute<User>;
}

OAuthAccount.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		user_id: { type: DataTypes.INTEGER, allowNull: false },
		provider: { type: DataTypes.STRING(50), allowNull: false },
		provider_user_id: { type: DataTypes.STRING(255), allowNull: false },
		created_at: DataTypes.DATE,
	},
	{
		sequelize,
		tableName: "oauth_accounts",
		modelName: "OAuthAccount",
		updatedAt: false,
	},
);
