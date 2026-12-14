/**
 * Column definition helpers shared by the migrations.
 *
 * Applied migrations must stay reproducible: never change what these helpers
 * generate. If a different definition is needed later, add a new helper.
 */
import { DataTypes, fn, type ModelAttributeColumnOptions } from "sequelize";

/** Auto-incremented integer primary key (`SERIAL PRIMARY KEY`). */
export function primaryKey(): ModelAttributeColumnOptions {
	return {
		type: DataTypes.INTEGER,
		primaryKey: true,
		autoIncrement: true,
		allowNull: false,
	};
}

/** `TIMESTAMPTZ NOT NULL DEFAULT now()`, used for created_at/updated_at. */
export function timestampNow(): ModelAttributeColumnOptions {
	return {
		type: DataTypes.DATE,
		allowNull: false,
		defaultValue: fn("now"),
	};
}

/** Behaviour of a foreign key when the referenced row is deleted. */
type OnDelete = "CASCADE" | "RESTRICT" | "SET NULL";

/**
 * Integer foreign key column referencing `<table>.id`.
 *
 * @param table Referenced table name.
 * @param allowNull Whether the column is nullable.
 * @param onDelete What PostgreSQL does when the referenced row is deleted.
 */
export function foreignKey(
	table: string,
	allowNull: boolean,
	onDelete: OnDelete,
): ModelAttributeColumnOptions {
	return {
		type: DataTypes.INTEGER,
		allowNull,
		references: { model: table, key: "id" },
		onUpdate: "CASCADE",
		onDelete,
	};
}
