/**
 * Routes of the users resource, mounted under `/api`.
 *
 * Every route requires an authenticated manager or admin (backend plan D4,
 * section 3.3). The manager scope (only the users of the teams he leads)
 * arrives with the users use cases in Phase 4.
 */
import {
	CreateUserSchema,
	SetUserActiveSchema,
	UpdateUserSchema,
} from "@time-manager/contracts/users";
import { type RequestHandler, Router } from "express";
import {
	type createUsersController,
	userIdParamsSchema,
} from "../controllers/users.controller.js";
import { requireRole } from "../middlewares/authorize.js";
import {
	validateBody,
	validateParams,
} from "../middlewares/validate-request.js";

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
	 *     summary: Liste les utilisateurs du périmètre (actifs ou non)
	 *     description: >-
	 *       Réservé aux managers et aux administrateurs. Un manager ne voit
	 *       que les employés des équipes qu'il dirige.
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
	 *                   email:
	 *                     type: string
	 *                   role:
	 *                     type: string
	 *                   is_active:
	 *                     type: boolean
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 */
	router.get("/users", ...managersOnly, controller.list);

	/**
	 * @openapi
	 * /api/users:
	 *   post:
	 *     tags: [Utilisateurs]
	 *     summary: "Crée un compte (manager : employé de son périmètre)"
	 *     security:
	 *       - bearerAuth: []
	 *     responses:
	 *       201:
	 *         description: Compte créé
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 */
	router.post(
		"/users",
		...managersOnly,
		validateBody(CreateUserSchema),
		controller.create,
	);

	/**
	 * @openapi
	 * /api/users/{userId}:
	 *   get:
	 *     tags: [Utilisateurs]
	 *     summary: Détail d'un utilisateur du périmètre
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: userId
	 *         required: true
	 *         schema:
	 *           type: integer
	 *     responses:
	 *       200:
	 *         description: Utilisateur
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *   patch:
	 *     tags: [Utilisateurs]
	 *     summary: Modifie un utilisateur (le rôle est réservé à l'admin)
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: userId
	 *         required: true
	 *         schema:
	 *           type: integer
	 *     responses:
	 *       200:
	 *         description: Utilisateur modifié
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *   delete:
	 *     tags: [Utilisateurs]
	 *     summary: Supprime un utilisateur (admin uniquement)
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: userId
	 *         required: true
	 *         schema:
	 *           type: integer
	 *     responses:
	 *       204:
	 *         description: Supprimé
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 * /api/users/{userId}/status:
	 *   patch:
	 *     tags: [Utilisateurs]
	 *     summary: Active ou désactive un compte
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: userId
	 *         required: true
	 *         schema:
	 *           type: integer
	 *     responses:
	 *       200:
	 *         description: Compte mis à jour
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 */
	const withId = validateParams(userIdParamsSchema);
	router.get("/users/:userId", ...managersOnly, withId, controller.get);
	router.patch(
		"/users/:userId",
		...managersOnly,
		withId,
		validateBody(UpdateUserSchema),
		controller.update,
	);
	router.patch(
		"/users/:userId/status",
		...managersOnly,
		withId,
		validateBody(SetUserActiveSchema),
		controller.setStatus,
	);
	router.delete("/users/:userId", ...managersOnly, withId, controller.remove);

	return router;
}
