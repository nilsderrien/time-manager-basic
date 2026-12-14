/**
 * Shared types and helpers for migration and seeder files.
 */
import type { QueryInterface, Transaction } from "sequelize";
import type { RunnableMigration } from "umzug";

/** A migration or seeder: a unique name plus `up` and `down` steps. */
export type Migration = RunnableMigration<QueryInterface>;

/**
 * Runs a migration step inside a single transaction, so a failing step leaves
 * the schema untouched (PostgreSQL supports transactional DDL).
 */
export async function inTransaction(
	queryInterface: QueryInterface,
	step: (transaction: Transaction) => Promise<void>,
): Promise<void> {
	await queryInterface.sequelize.transaction(step);
}
