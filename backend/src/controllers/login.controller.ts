/**
 * HTTP controller for email/password authentication (`POST /api/login`).
 *
 * Temporary implementation: it will move to `/api/auth/login` with access and
 * refresh tokens in Phase 3 of the backend plan.
 */
import { LoginRequestSchema } from "@time-manager/contracts/auth";
import { Router } from "express";
import jwt from "jsonwebtoken";
import { col, fn, where } from "sequelize";
import { AppError } from "../errors/app-error.js";
import { User } from "../infrastructure/sequelize/models/index.js";
import { validateBody } from "../middlewares/validate-body.js";
import { verifyPassword } from "../security/password.js";

export const loginController = Router();

// Dummy hash verified when the email is unknown, so the response time does not
// reveal whether an account exists.
const DUMMY_HASH = `${"00".repeat(16)}:${"00".repeat(64)}`;

/**
 * Finds an active user by email, case-insensitively (matches the unique index
 * on lower(email)), including the password hash needed for verification.
 */
function findActiveUserForLogin(email: string) {
	return User.scope("withPassword").findOne({
		attributes: ["id", "role", "password"],
		where: [
			where(fn("lower", col("email")), fn("lower", email)),
			{ is_active: true },
		],
	});
}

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
			const user = await findActiveUserForLogin(email);
			// Always run scrypt, even for unknown emails (constant time).
			const valid = await verifyPassword(
				password,
				user?.password ?? DUMMY_HASH,
			);
			if (!user?.password || !valid) {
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
