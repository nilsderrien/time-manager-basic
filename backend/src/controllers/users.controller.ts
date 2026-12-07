import { CreateUserSchema } from "@time-manager/contracts/users";
import { Router } from "express";
import { pool } from "../db/pool.js";
import { AppError } from "../errors/app-error.js";
import { requireAuth, requireRole } from "../middlewares/auth.js";
import { validateBody } from "../middlewares/validate-body.js";

export const usersController = Router();

/**
 * @openapi
 * /api/users:
 *   get:
 *     summary: Liste les utilisateurs actifs (informations non sensibles)
 *     description: Réservé aux managers et administrateurs.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       401:
 *         description: Jeton absent, invalide ou expiré
 *       403:
 *         description: Rôle non autorisé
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
usersController.get(
	"/api/users",
	requireAuth,
	requireRole("manager", "admin"),
	async (_request, response, next) => {
		try {
			const { rows } = await pool.query(
				"SELECT id, first_name, last_name, role FROM users WHERE is_active ORDER BY id",
			);
			response.json(rows);
		} catch (error) {
			next(error);
		}
	},
);

usersController.post(
	"/api/users",
	requireAuth,
	requireRole("admin"),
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
