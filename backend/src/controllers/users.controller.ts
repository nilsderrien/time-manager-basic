/**
 * HTTP controller for the users resource (`/api/users`).
 *
 * Temporary implementation: authentication, authorization and the full CRUD
 * arrive in Phases 3 and 4 of the backend plan.
 */
import { CreateUserSchema } from "@time-manager/contracts/users";
import { Router } from "express";
import { AppError } from "../errors/app-error.js";
import { User } from "../infrastructure/sequelize/models/index.js";
import { validateBody } from "../middlewares/validate-body.js";

export const usersController = Router();

/**
 * @openapi
 * /api/users:
 *   get:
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
usersController.get("/api/users", async (_request, response, next) => {
	try {
		// Only non-sensitive columns of active users.
		const users = await User.findAll({
			attributes: ["id", "first_name", "last_name", "role"],
			where: { is_active: true },
			order: [["id", "ASC"]],
		});
		response.json(users);
	} catch (error) {
		next(error);
	}
});

usersController.post(
	"/api/users",
	validateBody(CreateUserSchema),
	(_request, _response, next) => {
		next(
			new AppError(
				"La création des utilisateurs n’est pas encore implémentée",
				501,
				"NOT_IMPLEMENTED",
			),
		);
	},
);
