/**
 * Reversibility of the schema migrations on the dedicated test database:
 * every migration is reverted down to an empty schema, then applied again.
 * CI runs the same up / undo all / up cycle with the CLI before the tests;
 * this suite keeps the guarantee when the tests run locally.
 *
 * Destructive (it drops every table), so it only runs with NODE_ENV=test on
 * a dedicated database (see tests/helpers/database.ts).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { migrations } from "../../src/infrastructure/sequelize/migrations/index.js";
import { sequelize } from "../../src/infrastructure/sequelize/sequelize.js";
import { createMigrator } from "../../src/infrastructure/sequelize/umzug.js";
import { databaseSuite } from "../helpers/database.js";

/** Application tables of the current schema (Umzug bookkeeping excluded). */
async function applicationTables(): Promise<string[]> {
	const [rows] = await sequelize.query(
		`SELECT tablename FROM pg_tables
		 WHERE schemaname = current_schema()
		   AND tablename NOT IN ('SequelizeMeta', 'SequelizeData')
		 ORDER BY tablename`,
	);
	return (rows as Array<{ tablename: string }>).map((row) => row.tablename);
}

/** Enum types of the current schema. */
async function enumTypes(): Promise<string[]> {
	const [rows] = await sequelize.query(
		`SELECT t.typname FROM pg_type t
		 JOIN pg_namespace n ON n.oid = t.typnamespace
		 WHERE t.typtype = 'e' AND n.nspname = current_schema()
		 ORDER BY t.typname`,
	);
	return (rows as Array<{ typname: string }>).map((row) => row.typname);
}

describe("schema migrations", databaseSuite, () => {
	const migrator = createMigrator(sequelize);

	before(() => migrator.up());
	// Leave the schema fully migrated for the next test files, whatever
	// happened in this one.
	after(async () => {
		await migrator.up();
		await sequelize.close();
	});

	it("are all applied, in the registered order", async () => {
		const executed = await migrator.executed();
		assert.deepEqual(
			executed.map((migration) => migration.name),
			migrations.map((migration) => migration.name),
		);
		assert.deepEqual(await migrator.pending(), []);
	});

	it("revert to an empty schema and apply again to the same schema", async () => {
		const tables = await applicationTables();
		const enums = await enumTypes();
		assert.ok(tables.includes("users"));

		await migrator.down({ to: 0 });
		assert.deepEqual(await applicationTables(), []);
		assert.deepEqual(await enumTypes(), []);
		assert.equal((await migrator.executed()).length, 0);

		await migrator.up();
		assert.deepEqual(await applicationTables(), tables);
		assert.deepEqual(await enumTypes(), enums);
	});
});
