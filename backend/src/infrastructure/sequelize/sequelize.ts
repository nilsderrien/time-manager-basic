/**
 * Shared Sequelize instance of the backend.
 *
 * Every model, repository and migration must use this single instance so the
 * whole process shares one PostgreSQL connection pool. The schema is managed
 * exclusively by migrations: `sequelize.sync()` must never be called.
 *
 * Creating the instance does not open any connection; the pool connects
 * lazily on the first query, so importing this module is safe in unit tests
 * that do not need a database.
 */
import { Sequelize } from "sequelize";
import { logger } from "../../config/logger.js";
import { type DatabaseConfig, loadDatabaseConfig } from "./config.js";

/**
 * Creates a Sequelize instance from explicit settings. Exposed for tests and
 * tools that need a dedicated connection; the application uses `sequelize`.
 */
export function createSequelize(config: DatabaseConfig): Sequelize {
	const sqlLogger = logger.child({ component: "sequelize" });

	return new Sequelize(config.database, config.username, config.password, {
		dialect: "postgres",
		host: config.host,
		port: config.port,
		pool: config.pool,
		// SQL statements are only logged when the debug level is enabled, so
		// production (LOG_LEVEL=info) pays no formatting cost. Bound parameters
		// (inserted and updated values such as password hashes) are never
		// logged because `logQueryParameters` stays false. Note that Sequelize
		// inlines WHERE values in SELECT statements, so debug logs can contain
		// lookup values such as an email address: keep debug off in production.
		logging: sqlLogger.isLevelEnabled("debug")
			? (sql: string, durationMs?: number) =>
					sqlLogger.debug({ sql, durationMs }, "SQL query")
			: false,
		benchmark: true,
		logQueryParameters: false,
		dialectOptions: {
			connectionTimeoutMillis: config.connectTimeout,
			...(config.ssl ? { ssl: { rejectUnauthorized: true } } : {}),
		},
		define: {
			// Columns are snake_case in PostgreSQL (see documentation/schema.dbml).
			underscored: true,
			createdAt: "created_at",
			updatedAt: "updated_at",
			// Table names are set explicitly on each model; never pluralize.
			freezeTableName: true,
		},
	});
}

/** The application-wide Sequelize instance. */
export const sequelize = createSequelize(loadDatabaseConfig());

/**
 * Checks that PostgreSQL answers a trivial query. Used by
 * `GET /api/health/db`; throws when the database is unreachable.
 */
export async function checkDatabase(): Promise<void> {
	await sequelize.query("SELECT 1");
}
