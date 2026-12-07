import { LoginRequestSchema } from "@time-manager/contracts/auth";
import { Router } from "express";
import jwt from "jsonwebtoken";
import { pool } from "../db/pool.js";
import { AppError } from "../errors/app-error.js";
import { validateBody } from "../middlewares/validate-body.js";
import { verifyPassword } from "../security/password.js";

export const loginController = Router();

// Hash factice pour garder un temps de réponse constant si l'email est inconnu
const DUMMY_HASH = `${"00".repeat(16)}:${"00".repeat(64)}`;

/**
 * @openapi
 * /api/login:
 *   post:
 *     summary: Authentifie un utilisateur par email et mot de passe
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *     responses:
 *       200:
 *         description: Token JWT et rôle de l'utilisateur
 *       401:
 *         description: Identifiants invalides
 */
loginController.post(
	"/api/login",
	validateBody(LoginRequestSchema),
	async (request, response, next) => {
		try {
			const { email, password } = request.body as {
				email: string;
				password: string;
			};
			const { rows } = await pool.query(
				"SELECT id, role, password FROM users WHERE lower(email) = lower($1) AND is_active",
				[email],
			);
			const user = rows[0] as
				| { id: number; role: string; password: string | null }
				| undefined;
			const valid = await verifyPassword(
				password,
				user?.password ?? DUMMY_HASH,
			);
			if (!user || !user.password || !valid) {
				throw new AppError(
					"Email ou mot de passe incorrect",
					401,
					"INVALID_CREDENTIALS",
				);
			}
			const secret = process.env.JWT_SECRET;
			if (!secret) throw new Error("JWT_SECRET is not set");
			const token = jwt.sign(
				{ sub: String(user.id), role: user.role },
				secret,
				{ expiresIn: "8h" },
			);
			response.json({ token, role: user.role });
		} catch (error) {
			next(error);
		}
	},
);
