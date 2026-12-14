/**
 * Command line entry point for database migrations and seeders.
 *
 * Usage (from backend/, see the db:* scripts in package.json):
 *   tsx src/infrastructure/sequelize/cli.ts <command>        (development)
 *   node dist/infrastructure/sequelize/cli.js <command>      (production image)
 *
 * Commands:
 *   migrate            apply every pending migration
 *   migrate:status     list executed and pending migrations
 *   migrate:undo       revert the last executed migration
 *   migrate:undo:all   revert every migration (empties the schema)
 *   seed               run pending development seeders
 *   seed:undo:all      revert every development seeder
 *   reset              undo seeders and migrations, then migrate and seed again
 *
 * Safety rules: seeders and `reset` only run with NODE_ENV=development, and
 * reverting migrations in production requires ALLOW_MIGRATION_UNDO=true.
 */
import "dotenv/config";
import { logger } from "../../config/logger.js";
import { resolveDatabaseEnvironment } from "./config.js";
import { sequelize } from "./sequelize.js";
import { createMigrator, createSeeder } from "./umzug.js";

const environment = resolveDatabaseEnvironment(process.env.NODE_ENV);

/** Refuses to continue outside development (seeders, full reset). */
function assertDevelopment(command: string): void {
	if (environment !== "development") {
		throw new Error(
			`"${command}" only runs with NODE_ENV=development (current: ${environment})`,
		);
	}
}

/** Refuses destructive schema rollbacks in production unless forced. */
function assertUndoAllowed(command: string): void {
	if (
		environment === "production" &&
		process.env.ALLOW_MIGRATION_UNDO !== "true"
	) {
		throw new Error(
			`"${command}" is disabled in production; set ALLOW_MIGRATION_UNDO=true to force it`,
		);
	}
}

/** Executes one CLI command against the shared Sequelize instance. */
async function run(command: string | undefined): Promise<void> {
	const migrator = createMigrator(sequelize);
	const seeder = createSeeder(sequelize);

	switch (command) {
		case "migrate":
			await migrator.up();
			return;
		case "migrate:status": {
			const executed = await migrator.executed();
			const pending = await migrator.pending();
			logger.info(
				{
					executed: executed.map((migration) => migration.name),
					pending: pending.map((migration) => migration.name),
				},
				"Migration status",
			);
			return;
		}
		case "migrate:undo":
			assertUndoAllowed(command);
			await migrator.down();
			return;
		case "migrate:undo:all":
			assertUndoAllowed(command);
			await migrator.down({ to: 0 });
			return;
		case "seed":
			assertDevelopment(command);
			await seeder.up();
			return;
		case "seed:undo:all":
			assertDevelopment(command);
			await seeder.down({ to: 0 });
			return;
		case "reset":
			assertDevelopment(command);
			await seeder.down({ to: 0 });
			await migrator.down({ to: 0 });
			await migrator.up();
			await seeder.up();
			return;
		default:
			throw new Error(`Unknown database command: ${command ?? "(none)"}`);
	}
}

try {
	await run(process.argv[2]);
} catch (error) {
	logger.fatal({ err: error }, "Database command failed");
	process.exitCode = 1;
} finally {
	await sequelize.close();
}
