/**
 * Routes of the authentication, mounted under `/api`.
 *
 * `POST /api/auth/login` is the canonical path (plan, decision D3).
 * `POST /api/login` stays as an alias until the frontend has migrated, then
 * it will be removed (Phase 11). Both answer `{ access_token, user }` (plus
 * the deprecated `token` and `role`) and set the refresh token cookie.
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
	 *         description: >-
	 *           Access token (15 min par défaut), identité de l'utilisateur et
	 *           cookie refresh_token (httpOnly, SameSite=Strict,
	 *           Path=/api/auth, Secure en production).
	 *         headers:
	 *           Set-Cookie:
	 *             description: Cookie refresh_token (refresh token opaque)
	 *             schema:
	 *               type: string
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/LoginResponse'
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
	 *         description: >-
	 *           Access token (15 min par défaut), identité de l'utilisateur et
	 *           cookie refresh_token (httpOnly, SameSite=Strict,
	 *           Path=/api/auth, Secure en production).
	 *         headers:
	 *           Set-Cookie:
	 *             description: Cookie refresh_token (refresh token opaque)
	 *             schema:
	 *               type: string
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/LoginResponse'
	 *       400:
	 *         description: Corps de requête invalide
	 *       401:
	 *         description: Identifiants invalides
	 */
	router.post("/login", ...login);

	/**
	 * @openapi
	 * /api/auth/refresh:
	 *   post:
	 *     tags: [Authentification]
	 *     summary: Renouvelle la session à partir du cookie refresh_token
	 *     description: >-
	 *       Rotation : le refresh token présenté est révoqué et remplacé par un
	 *       nouveau (nouveau cookie). Présenter un refresh token déjà révoqué
	 *       (réutilisation) révoque toute la session et est journalisé.
	 *       Aucun corps de requête.
	 *     security:
	 *       - refreshCookie: []
	 *     responses:
	 *       200:
	 *         description: Nouvel access token, identité et nouveau cookie refresh_token
	 *         headers:
	 *           Set-Cookie:
	 *             description: Nouveau cookie refresh_token
	 *             schema:
	 *               type: string
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/SessionResponse'
	 *       401:
	 *         $ref: '#/components/responses/InvalidRefreshToken'
	 */
	router.post("/auth/refresh", controller.refresh);

	return router;
}
