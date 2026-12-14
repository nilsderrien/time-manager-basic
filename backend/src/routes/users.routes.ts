/**
 * Routes of the users resource, mounted under `/api`.
 */
import { CreateUserSchema } from "@time-manager/contracts/users";
import { Router } from "express";
import type { createUsersController } from "../controllers/users.controller.js";
import { validateBody } from "../middlewares/validate-request.js";

/** Builds the users router from its controller. */
export function createUsersRouter(
	controller: ReturnType<typeof createUsersController>,
): Router {
	const router = Router();

	/**
	 * @openapi
	 * /api/users:
	 *   get:
	 *     tags: [Utilisateurs]
	 *     summary: Liste les utilisateurs actifs (informations non sensibles)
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
	 */
	router.get("/users", controller.list);

	router.post("/users", validateBody(CreateUserSchema), controller.create);

	return router;
}
