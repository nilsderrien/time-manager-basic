/**
 * API router: assembles every resource router. The application mounts it
 * under `/api` (see app.ts), so resource routers declare relative paths.
 */
import { Router } from "express";
import type { Logger } from "pino";
import type { AppDependencies } from "../composition-root.js";
import { createAuditLogsController } from "../controllers/audit-logs.controller.js";
import { createAuthController } from "../controllers/auth.controller.js";
import {
	createHealthController,
	type DatabaseCheck,
} from "../controllers/health.controller.js";
import { createMicrosoftAuthController } from "../controllers/microsoft-auth.controller.js";
import { createUsersController } from "../controllers/users.controller.js";
import { createRequireAuth } from "../middlewares/authenticate.js";
import { createAuditLogsRouter } from "./audit-logs.routes.js";
import { createAuthRouter } from "./auth.routes.js";
import { createHealthRouter } from "./health.routes.js";
import { createMicrosoftAuthRouter } from "./microsoft-auth.routes.js";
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
	// One instance shared by every router that has protected routes. It
	// refuses a user who must replace a temporary password (KAN-39).
	const requireAuth = createRequireAuth(dependencies.authenticate);
	// Variant letting such a user through: only for the few auth routes he
	// needs to change his password (see middlewares/authenticate.ts).
	const requireAuthAllowingPasswordChange = createRequireAuth(
		dependencies.authenticate,
		{ allowPasswordChangeRequired: true },
	);

	// Every route mounted here must be documented in the Swagger: checked by
	// tests/http/api-docs.test.ts.
	router.use(createHealthRouter(createHealthController(databaseCheck, logger)));
	router.use(
		createAuthRouter(
			createAuthController(dependencies, dependencies.refreshCookie),
			{ requireAuth, requireAuthAllowingPasswordChange },
		),
	);
	// Microsoft sign-in (KAN-38): routes always mounted, 503 when not configured.
	router.use(
		createMicrosoftAuthRouter(
			createMicrosoftAuthController(dependencies.microsoft, {
				frontendUrl: dependencies.frontendUrl,
				cookie: dependencies.refreshCookie,
			}),
			requireAuth,
		),
	);
	router.use(
		createUsersRouter(
			createUsersController(dependencies.listActiveUsers),
			requireAuth,
		),
	);
	router.use(
		createAuditLogsRouter(
			createAuditLogsController(dependencies.listAuditLogs),
			requireAuth,
		),
	);

	return router;
}
