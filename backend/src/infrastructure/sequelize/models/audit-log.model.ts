/**
 * Sequelize model of the `audit_logs` table: append-only journal of sensitive
 * actions (logins, account changes, validations...). `changes` holds a
 * before/after summary and must never contain secrets.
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
import { AUDIT_LOG_GRAVITIES, type AuditLogGravity } from "./enums.js";
import type { User } from "./user.model.js";

export class AuditLog extends Model<
	InferAttributes<AuditLog>,
	InferCreationAttributes<AuditLog>
> {
	declare id: CreationOptional<number>;
	/** Author of the action; null for system actions or deleted accounts. */
	declare actor_user_id: CreationOptional<number | null>;
	declare target_type: CreationOptional<string | null>;
	declare target_id: CreationOptional<number | null>;
	declare gravity: CreationOptional<AuditLogGravity>;
	declare action: string;
	declare reason: CreationOptional<string | null>;
	declare message: string;
	declare changes: CreationOptional<Record<string, unknown> | null>;
	declare created_at: CreationOptional<Date>;

	declare actor?: NonAttribute<User | null>;
}

AuditLog.init(
	{
		id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
		actor_user_id: { type: DataTypes.INTEGER, allowNull: true },
		target_type: { type: DataTypes.STRING(50), allowNull: true },
		target_id: { type: DataTypes.INTEGER, allowNull: true },
		gravity: {
			type: DataTypes.ENUM(...AUDIT_LOG_GRAVITIES),
			allowNull: false,
			defaultValue: "low",
		},
		action: { type: DataTypes.STRING(100), allowNull: false },
		reason: { type: DataTypes.TEXT, allowNull: true },
		message: { type: DataTypes.TEXT, allowNull: false },
		changes: { type: DataTypes.JSONB, allowNull: true },
		created_at: DataTypes.DATE,
	},
	{
		sequelize,
		tableName: "audit_logs",
		modelName: "AuditLog",
		updatedAt: false,
	},
);
