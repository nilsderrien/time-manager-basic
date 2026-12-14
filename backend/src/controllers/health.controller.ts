/**
 * HTTP controller of the health checks (API liveness and database access).
 */
import type { RequestHandler } from "express";
import type { Logger } from "pino";

/** Resolves when the database answers, rejects otherwise. */
export type DatabaseCheck = () => Promise<void>;

/**
 * Builds the health handlers.
 *
 * @param databaseCheck Probe used by the database health check.
 * @param logger Logger used to report a failing database.
 */
export function createHealthController(
	databaseCheck: DatabaseCheck,
	logger: Logger,
) {
	/** GET /api/health: the process is up and serving requests. */
	const health: RequestHandler = (_request, response) => {
		response.json({ status: "ok" });
	};

	/** GET /api/health/db: 200 when PostgreSQL answers, 503 otherwise. */
	const database: RequestHandler = async (request, response) => {
		try {
			await databaseCheck();
			response.json({ status: "ok", database: "up" });
		} catch (error) {
			// The cause is logged, never returned to the client.
			logger.error(
				{ err: error, requestId: request.id },
				"Database health check failed",
			);
			response.status(503).json({ status: "error", database: "down" });
		}
	};

	return { health, database };
}
