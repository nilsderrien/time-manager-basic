/**
 * API router: assembles every resource router. The application mounts it
 * under `/api` (see app.ts), so resource routers declare relative paths.
 */
import { Router } from "express";
import type { Logger } from "pino";
import type { AppDependencies } from "../composition-root.js";
import { createAuthController } from "../controllers/auth.controller.js";
import {
	createHealthController,
	type DatabaseCheck,
} from "../controllers/health.controller.js";
import { createUsersController } from "../controllers/users.controller.js";
import { createAuthRouter } from "./auth.routes.js";
import { createHealthRouter } from "./health.routes.js";
import { createUsersRouter } from "./users.routes.js";

/** Everything the API router needs, injected by `createApp`. */
export interface ApiRouterOptions {
	dependencies: AppDependencies;
	databaseCheck: DatabaseCheck;
	logger: Logger;
}

/** Builds the router served under `/api`. */
export function createApiRouter({
	dependencies,
	databaseCheck,
	logger,
}: ApiRouterOptions): Router {
	const router = Router();

	// TODO: Add an automated check that every exposed route is documented.
	router.use(createHealthRouter(createHealthController(databaseCheck, logger)));
	router.use(createAuthRouter(createAuthController(dependencies.login)));
	router.use(
		createUsersRouter(createUsersController(dependencies.listActiveUsers)),
	);

	return router;
}
