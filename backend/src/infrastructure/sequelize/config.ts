/**
 * Database connection settings, resolved from environment variables.
 *
 * The same variable names are used everywhere (Docker Compose, CI, local
 * shell): DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME and the optional
 * DB_SSL. Only the connection pool sizing and the strictness of the checks
 * change with NODE_ENV (development, test or production).
 */

/** Runtime environments supported by the database layer. */
export type DatabaseEnvironment = "development" | "test" | "production";

/** Everything needed to open a connection pool to PostgreSQL. */
export interface DatabaseConfig {
	environment: DatabaseEnvironment;
	host: string;
	port: number;
	username: string;
	password: string;
	database: string;
	/** Enables TLS with certificate verification (managed databases). */
	ssl: boolean;
	pool: {
		/** Maximum number of open connections kept by the pool. */
		max: number;
		/** Minimum number of idle connections kept open. */
		min: number;
		/** Max time (ms) to wait for a free connection before failing. */
		acquire: number;
		/** Time (ms) after which an idle connection is released. */
		idle: number;
	};
	/** Max time (ms) to establish a new TCP connection to PostgreSQL. */
	connectTimeout: number;
}

type Environment = Record<string, string | undefined>;

/**
 * Pool sizing per environment. Tests use a small pool because every test file
 * runs in its own process; production gets a larger one for concurrent
 * requests while staying well below PostgreSQL's default max_connections.
 */
const POOL_MAX_BY_ENVIRONMENT: Record<DatabaseEnvironment, number> = {
	development: 5,
	test: 5,
	production: 10,
};

/**
 * Maps NODE_ENV to a database environment. Unknown or missing values fall back
 * to "development", which mirrors the behaviour of most Node tooling.
 */
export function resolveDatabaseEnvironment(
	nodeEnv: string | undefined,
): DatabaseEnvironment {
	if (nodeEnv === "production" || nodeEnv === "test") {
		return nodeEnv;
	}
	return "development";
}

/**
 * Builds the connection settings from the given environment variables.
 *
 * In production the credentials are mandatory: starting with an implicit
 * default user or database would hide a deployment mistake.
 *
 * @throws Error when DB_PORT is invalid or a production credential is missing.
 */
export function loadDatabaseConfig(
	env: Environment = process.env,
): DatabaseConfig {
	const environment = resolveDatabaseEnvironment(env.NODE_ENV);
	const port = Number(env.DB_PORT ?? 5432);

	if (!Number.isInteger(port) || port < 1 || port > 65_535) {
		throw new Error("DB_PORT must be an integer between 1 and 65535");
	}

	if (environment === "production") {
		const missing = ["DB_USER", "DB_PASSWORD", "DB_NAME"].filter(
			(name) => !env[name],
		);
		if (missing.length > 0) {
			throw new Error(
				`Missing database configuration in production: ${missing.join(", ")}`,
			);
		}
	}

	return {
		environment,
		host: env.DB_HOST ?? "localhost",
		port,
		username: env.DB_USER ?? "postgres",
		password: env.DB_PASSWORD ?? "",
		database: env.DB_NAME ?? "postgres",
		ssl: env.DB_SSL === "true",
		pool: {
			max: POOL_MAX_BY_ENVIRONMENT[environment],
			min: 0,
			acquire: 30_000,
			idle: 10_000,
		},
		connectTimeout: 3_000,
	};
}
