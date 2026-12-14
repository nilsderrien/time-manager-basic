/**
 * Programmatic migration and seeder runners built on Umzug.
 *
 * Why Umzug instead of sequelize-cli: the backend is TypeScript compiled to
 * native ESM, while sequelize-cli only loads CommonJS files. Using the CLI
 * would force untyped `.cjs` migrations living outside the compiler and a
 * second copy of the database configuration and password hashing code.
 * Umzug is the engine sequelize-cli itself runs on: migrations stay typed,
 * share the application's Sequelize instance and config, run with `tsx` in
 * development and from `dist/` in the production image, and keep the same
 * bookkeeping table (`SequelizeMeta`) as sequelize-cli.
 *
 * Migrations and seeders are registered explicitly (see migrations/index.ts
 * and seeders/index.ts) rather than discovered with a glob: the order is
 * reviewable in one place and works identically from `src/` and `dist/`.
 */
import type { QueryInterface, Sequelize } from "sequelize";
import { SequelizeStorage, Umzug } from "umzug";
import { logger } from "../../config/logger.js";
import { migrations } from "./migrations/index.js";
import { seeders } from "./seeders/index.js";

/** Builds the runner that applies or reverts schema migrations. */
export function createMigrator(sequelize: Sequelize): Umzug<QueryInterface> {
	return new Umzug({
		migrations,
		context: sequelize.getQueryInterface(),
		// The storage creates its own bookkeeping table on first use; this is
		// the only table not created by a migration.
		storage: new SequelizeStorage({ sequelize, modelName: "SequelizeMeta" }),
		logger: logger.child({ component: "migrations" }),
	});
}

/**
 * Builds the runner that loads development data. Executed seeders are
 * recorded in `SequelizeData` so each one runs only once per database.
 */
export function createSeeder(sequelize: Sequelize): Umzug<QueryInterface> {
	return new Umzug({
		migrations: seeders,
		context: sequelize.getQueryInterface(),
		storage: new SequelizeStorage({ sequelize, modelName: "SequelizeData" }),
		logger: logger.child({ component: "seeders" }),
	});
}
