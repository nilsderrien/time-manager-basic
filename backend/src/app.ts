/**
 * Express application factory: middlewares, routes and error handling.
 *
 * The database check and the logger are injectable so tests can build an app
 * without a real database.
 */
import express from "express";
import type { Logger } from "pino";
import swaggerUi from "swagger-ui-express";
import { logger } from "./config/logger.js";
import { swaggerSpec } from "./config/swagger.js";
import { healthController } from "./controllers/health.controller.js";
import { loginController } from "./controllers/login.controller.js";
import { usersController } from "./controllers/users.controller.js";
import { checkDatabase } from "./infrastructure/sequelize/sequelize.js";
import { errorHandler } from "./middlewares/error-handler.js";
import { notFound } from "./middlewares/not-found.js";
import { createRequestLogger } from "./middlewares/request-logger.js";

/** Resolves when the database answers, rejects otherwise. */
type DatabaseCheck = () => Promise<void>;

/**
 * Builds the Express application.
 *
 * @param databaseCheck Probe used by `GET /api/health/db`.
 * @param appLogger Logger used for request logs and health check failures.
 */
export function createApp(
	databaseCheck: DatabaseCheck = checkDatabase,
	appLogger: Logger = logger,
) {
	const app = express();

	app.disable("x-powered-by");
	app.use(createRequestLogger(appLogger));
	app.use(express.json({ limit: "1mb" }));

	// CORS middleware
	app.use((_request, response, next) => {
		response.header("Access-Control-Allow-Origin", "*");
		response.header(
			"Access-Control-Allow-Methods",
			"GET, POST, PUT, DELETE, OPTIONS",
		);
		response.header(
			"Access-Control-Allow-Headers",
			"Content-Type, Authorization",
		);
		if (_request.method === "OPTIONS") {
			return response.sendStatus(204);
		}
		next();
	});

	app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));
	app.get("/api/health/db", async (request, response) => {
		try {
			await databaseCheck();
			response.json({ status: "ok", database: "up" });
		} catch (error) {
			appLogger.error(
				{ err: error, requestId: request.id },
				"Database health check failed",
			);
			response.status(503).json({ status: "error", database: "down" });
		}
	});

	// TODO: Add an automated check that every exposed route is documented.
	app.use(healthController);
	app.use(loginController);
	app.use(usersController);

	app.use(notFound);

	app.use(errorHandler);

	return app;
}
