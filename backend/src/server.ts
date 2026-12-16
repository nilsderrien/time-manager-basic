/**
 * Process entry point: loads the environment, starts the HTTP server and
 * handles graceful shutdown (HTTP server first, then the database pool).
 *
 * The database schema is not created here: migrations (and development
 * seeders) run before the server starts, see the db:* npm scripts and the
 * backend Dockerfile.
 */
import "dotenv/config";
import { createApp } from "./app.js";
import { assertAuthConfig } from "./config/auth.js";
import { logger } from "./config/logger.js";
import { assertMicrosoftConfig } from "./config/microsoft.js";
import { sequelize } from "./infrastructure/sequelize/sequelize.js";

const server = await startServer().catch((error: unknown) => {
	logger.fatal({ err: error }, "Backend startup failed");
	process.exitCode = 1;
	return undefined;
});

/**
 * Validates the configuration (secrets, Microsoft sign-in, CORS origins,
 * PORT), builds the application and starts listening. A missing secret is
 * fatal in production and only reported in development; an invalid CORS
 * origin or a malformed Microsoft setting is always fatal.
 */
async function startServer() {
	for (const problem of assertAuthConfig()) {
		logger.warn({ problem }, "Incomplete authentication configuration");
	}
	// Optional Microsoft sign-in: a partial configuration is only a warning.
	for (const problem of assertMicrosoftConfig()) {
		logger.warn({ problem }, "Incomplete Microsoft sign-in configuration");
	}

	const app = createApp();
	const port = Number(process.env.PORT ?? 3000);

	if (!Number.isInteger(port) || port < 1 || port > 65_535) {
		throw new Error("PORT must be an integer between 1 and 65535");
	}

	return app.listen(port, () => {
		logger.info({ port }, "Backend listening");
	});
}

if (server) {
	const activeServer = server;

	activeServer.on("error", (error: Error) => {
		logger.error({ err: error }, "Unable to start the HTTP server");
		process.exitCode = 1;
	});

	/** Stops accepting requests, then releases the database connections. */
	function shutdown(signal: string): void {
		logger.info({ signal }, "Shutdown signal received");

		activeServer.close((error?: Error) => {
			if (error) {
				logger.error({ err: error }, "Unable to close the HTTP server");
				process.exitCode = 1;
				return;
			}

			sequelize.close().then(
				() => {
					process.exitCode = 0;
				},
				(closeError: unknown) => {
					logger.error({ err: closeError }, "Unable to close the database");
					process.exitCode = 1;
				},
			);
		});
	}

	process.once("SIGTERM", () => shutdown("SIGTERM"));
	process.once("SIGINT", () => shutdown("SIGINT"));
}
