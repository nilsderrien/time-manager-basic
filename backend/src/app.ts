/**
 * Express application factory: middlewares, routes and error handling.
 *
 * The database check, the logger and the use cases are injectable so tests can
 * build an app without a real database. HTTP concerns stay here and in
 * routes/ and controllers/; business rules live in usecases/ (hexagonal
 * layout, see documentation/architechture.md).
 */
import express from "express";
import type { Logger } from "pino";
import swaggerUi from "swagger-ui-express";
import {
	type AppDependencies,
	createDependencies,
} from "./composition-root.js";
import { type CorsConfig, loadCorsConfig } from "./config/cors.js";
import { logger } from "./config/logger.js";
import { swaggerSpec } from "./config/swagger.js";
import type { DatabaseCheck } from "./controllers/health.controller.js";
import { checkDatabase } from "./infrastructure/sequelize/sequelize.js";
import { createCorsMiddleware } from "./middlewares/cors.js";
import { errorHandler } from "./middlewares/error-handler.js";
import { notFound } from "./middlewares/not-found.js";
import { createRequestLogger } from "./middlewares/request-logger.js";
import { createApiRouter } from "./routes/index.js";

/**
 * Builds the Express application.
 *
 * @param databaseCheck Probe used by `GET /api/health/db`.
 * @param appLogger Logger used for request logs and health check failures.
 * @param dependencies Use cases served by the routes (defaults to the
 *   production wiring of composition-root.ts).
 * @param corsConfig Allowed browser origins (defaults to CORS_ORIGINS).
 */
export function createApp(
	databaseCheck: DatabaseCheck = checkDatabase,
	appLogger: Logger = logger,
	dependencies: AppDependencies = createDependencies(),
	corsConfig: CorsConfig = loadCorsConfig(),
) {
	const app = express();

	app.disable("x-powered-by");
	app.use(createRequestLogger(appLogger));
	app.use(express.json({ limit: "1mb" }));

	// Before the routes, so preflight requests never reach them.
	app.use(createCorsMiddleware(corsConfig));

	app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));
	// Every resource router is mounted under /api (plan, decision D3).
	app.use(
		"/api",
		createApiRouter({ dependencies, databaseCheck, logger: appLogger }),
	);

	app.use(notFound);

	app.use(errorHandler);

	return app;
}
