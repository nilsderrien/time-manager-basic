/**
 * Test database lifecycle for the integration tests (KAN-54).
 *
 * A suite calls `useTestDatabase()` once at the top of its `describe`:
 * - before the suite: every pending migration is applied, so the schema is
 *   the real one (never `sync()`);
 * - before each test: every table is emptied (TRUNCATE ... RESTART IDENTITY
 *   CASCADE), so tests are isolated and ids are predictable;
 * - after the suite: the connection pool is closed.
 *
 * Because tables are truncated, these suites only run against a database
 * dedicated to tests: they require DB_HOST *and* NODE_ENV=test, and are
 * skipped otherwise (see `databaseSuite`). Test files run one at a time
 * (`--test-concurrency=1` in package.json and CI) so two files never empty
 * the tables under each other.
 */
import { after, before, beforeEach } from "node:test";
import { sequelize } from "../../src/infrastructure/sequelize/sequelize.js";
import { createMigrator } from "../../src/infrastructure/sequelize/umzug.js";

/** Bookkeeping tables of Umzug, never emptied. */
const PRESERVED_TABLES = new Set(["SequelizeMeta", "SequelizeData"]);

/**
 * Why the destructive database suites cannot run in this environment, or
 * false when they can.
 */
export function databaseSkipReason(
	env: Record<string, string | undefined> = process.env,
): string | false {
	if (!env.DB_HOST) {
		return "no test database configured (set DB_HOST)";
	}
	if (env.NODE_ENV !== "test") {
		return "database suites empty the tables: set NODE_ENV=test on a dedicated database";
	}
	return false;
}

/** Options of a `describe` that needs the test database. */
export const databaseSuite = { skip: databaseSkipReason() };

/** Applies every pending migration on the test database. */
export async function migrateTestDatabase(): Promise<void> {
	await createMigrator(sequelize).up();
}

/**
 * Empties every application table and resets the id sequences.
 *
 * @throws Error outside NODE_ENV=test, as a last safety net.
 */
export async function resetTestDatabase(): Promise<void> {
	if (process.env.NODE_ENV !== "test") {
		throw new Error("Refusing to empty a database outside NODE_ENV=test");
	}

	const [rows] = await sequelize.query(
		"SELECT tablename FROM pg_tables WHERE schemaname = current_schema()",
	);
	const tables = (rows as Array<{ tablename: string }>)
		.map((row) => row.tablename)
		.filter((table) => !PRESERVED_TABLES.has(table));

	if (tables.length === 0) return;
	// Table names come from the catalog, not from user input; they are still
	// quoted as identifiers.
	const list = tables.map((table) => `"${table.replaceAll('"', '""')}"`);
	await sequelize.query(
		`TRUNCATE TABLE ${list.join(", ")} RESTART IDENTITY CASCADE`,
	);
}

/**
 * Registers the lifecycle hooks of a database suite: migrate before, empty
 * the tables before each test, close the pool after.
 */
export function useTestDatabase(): void {
	before(migrateTestDatabase);
	beforeEach(resetTestDatabase);
	after(() => sequelize.close());
}
