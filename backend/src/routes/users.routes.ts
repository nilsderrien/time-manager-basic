/**
 * Routes of the users resource, mounted under `/api`.
 *
 * Every route requires an authenticated manager or admin (backend plan D4,
 * section 3.3). The manager scope (only the users of the teams he leads)
 * arrives with the users use cases in Phase 4.
 */
import { CreateUserSchema } from "@time-manager/contracts/users";
import { type RequestHandler, Router } from "express";
import type { createUsersController } from "../controllers/users.controller.js";
import { requireRole } from "../middlewares/authorize.js";
import { validateBody } from "../middlewares/validate-request.js";

/**
 * Builds the users router from its controller.
 *
 * @param requireAuth Authentication middleware (see middlewares/authenticate.ts).
 */
export function createUsersRouter(
	controller: ReturnType<typeof createUsersController>,
	requireAuth: RequestHandler,
): Router {
	const router = Router();
	// Authentication and role checks run before the body validation, so an
	// anonymous caller learns nothing about the expected payload.
	const managersOnly = [requireAuth, requireRole("manager", "admin")];

	/**
	 * @openapi
	 * /api/users:
	 *   get:
	 *     tags: [Utilisateurs]
	 *     summary: Liste les utilisateurs actifs (informations non sensibles)
	 *     description: >-
	 *       Réservé aux managers et aux administrateurs. La restriction d'un
	 *       manager aux membres de ses équipes arrive en Phase 4.
	 *     security:
	 *       - bearerAuth: []
	 *     responses:
	 *       200:
	 *         description: Liste des utilisateurs
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: array
	 *               items:
	 *                 type: object
	 *                 properties:
	 *                   id:
	 *                     type: integer
	 *                   first_name:
	 *                     type: string
	 *                   last_name:
	 *                     type: string
	 *                   role:
	 *                     type: string
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 */
	// TODO(Phase 4): restrict a manager to the members of his teams.
	router.get("/users", ...managersOnly, controller.list);

	router.post(
		"/users",
		...managersOnly,
		validateBody(CreateUserSchema),
		controller.create,
	);

	return router;
}
