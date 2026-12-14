/**
 * Routes of the authentication, mounted under `/api`.
 *
 * `POST /api/auth/login` is the canonical path (plan, decision D3).
 * `POST /api/login` stays as an alias until the frontend has migrated, then
 * it will be removed (Phase 11).
 */
import { LoginRequestSchema } from "@time-manager/contracts/auth";
import { Router } from "express";
import type { createAuthController } from "../controllers/auth.controller.js";
import { validateBody } from "../middlewares/validate-request.js";

/** Builds the authentication router from its controller. */
export function createAuthRouter(
	controller: ReturnType<typeof createAuthController>,
): Router {
	const router = Router();
	const login = [validateBody(LoginRequestSchema), controller.login];

	/**
	 * @openapi
	 * /api/auth/login:
	 *   post:
	 *     tags: [Authentification]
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
	 *       400:
	 *         description: Corps de requête invalide
	 *       401:
	 *         description: Identifiants invalides
	 */
	router.post("/auth/login", ...login);

	/**
	 * @openapi
	 * /api/login:
	 *   post:
	 *     tags: [Authentification]
	 *     deprecated: true
	 *     summary: Alias historique de POST /api/auth/login
	 *     description: Conservé jusqu'à la migration du front, puis supprimé.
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
	 *       400:
	 *         description: Corps de requête invalide
	 *       401:
	 *         description: Identifiants invalides
	 */
	router.post("/login", ...login);

	return router;
}
