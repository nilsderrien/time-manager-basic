/**
 * Routes of the authentication, mounted under `/api`.
 *
 * `POST /api/auth/login` is the canonical path (plan, decision D3).
 * `POST /api/login` stays as an alias until the frontend has migrated, then
 * it will be removed (Phase 11). Both answer `{ access_token, user }` (plus
 * the deprecated `token` and `role`) and set the refresh token cookie.
 *
 * A user who must replace a temporary password (KAN-39) can only reach
 * GET /auth/me, PATCH /auth/password, POST /auth/logout-all (all three use
 * `requireAuthAllowingPasswordChange`) and POST /auth/logout (cookie only,
 * no access token needed). Any other protected route answers 403
 * PASSWORD_CHANGE_REQUIRED.
 *
 * The forgotten password routes (KAN-99) are public: POST
 * /auth/password/forgot (always 202) and POST /auth/password/reset (token
 * received by email).
 */
import {
	ChangePasswordRequestSchema,
	ForgotPasswordRequestSchema,
	LoginRequestSchema,
	ResetPasswordRequestSchema,
} from "@time-manager/contracts/auth";
import { type RequestHandler, Router } from "express";
import type { createAuthController } from "../controllers/auth.controller.js";
import { validateBody } from "../middlewares/validate-request.js";

/** Authentication middlewares of the router (see middlewares/authenticate.ts). */
export interface AuthRouterGuards {
	/** Standard guard: refuses a user who must change his password. */
	requireAuth: RequestHandler;
	/** Same guard, letting through a user who must change his password. */
	requireAuthAllowingPasswordChange: RequestHandler;
}

/**
 * Builds the authentication router from its controller.
 *
 * @param guards Authentication middlewares (see AuthRouterGuards).
 */
export function createAuthRouter(
	controller: ReturnType<typeof createAuthController>,
	{ requireAuthAllowingPasswordChange }: AuthRouterGuards,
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

	/**
	 * @openapi
	 * /api/auth/logout:
	 *   post:
	 *     tags: [Authentification]
	 *     summary: Déconnecte la session courante
	 *     description: >-
	 *       Révoque la session du cookie refresh_token et efface le cookie.
	 *       Fonctionne même si l'access token a expiré (la session est
	 *       identifiée par le cookie, protégé par SameSite=Strict).
	 *       Idempotent : répond 204 même sans cookie valide.
	 *     security:
	 *       - refreshCookie: []
	 *     responses:
	 *       204:
	 *         description: Session révoquée et cookie effacé
	 */
	router.post("/auth/logout", controller.logout);

	/**
	 * @openapi
	 * /api/auth/logout-all:
	 *   post:
	 *     tags: [Authentification]
	 *     summary: Déconnecte toutes les sessions de l'utilisateur
	 *     description: >-
	 *       Révoque tous les refresh tokens de l'utilisateur (tous les
	 *       appareils) et efface le cookie de la session courante. Les access
	 *       tokens déjà émis restent valides jusqu'à leur expiration (15 min).
	 *     security:
	 *       - bearerAuth: []
	 *     responses:
	 *       204:
	 *         description: Toutes les sessions sont révoquées
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 */
	router.post(
		"/auth/logout-all",
		requireAuthAllowingPasswordChange,
		controller.logoutAll,
	);

	/**
	 * @openapi
	 * /api/auth/me:
	 *   get:
	 *     tags: [Authentification]
	 *     summary: Renvoie l'identité de l'utilisateur connecté
	 *     description: Identité, rôle et must_change_password, relus en base.
	 *     security:
	 *       - bearerAuth: []
	 *     responses:
	 *       200:
	 *         description: Utilisateur connecté
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/SessionUser'
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 */
	router.get("/auth/me", requireAuthAllowingPasswordChange, controller.me);

	/**
	 * @openapi
	 * /api/auth/password:
	 *   patch:
	 *     tags: [Authentification]
	 *     summary: Change le mot de passe de l'utilisateur connecté
	 *     description: >-
	 *       Exige le mot de passe actuel. Le nouveau doit respecter la
	 *       politique (12 à 128 caractères, au moins une minuscule, une
	 *       majuscule, un chiffre et un caractère spécial) et être différent
	 *       de l'actuel. Remet must_change_password à false. Révoque toutes
	 *       les autres sessions (refresh tokens) ; la session du cookie
	 *       refresh_token est conservée, ou révoquée elle aussi si le cookie
	 *       est absent ou invalide. Accessible avec un mot de passe
	 *       temporaire.
	 *     security:
	 *       - bearerAuth: []
	 *     requestBody:
	 *       required: true
	 *       content:
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/ChangePasswordRequest'
	 *     responses:
	 *       204:
	 *         description: Mot de passe modifié, autres sessions révoquées
	 *       400:
	 *         $ref: '#/components/responses/InvalidPassword'
	 *       401:
	 *         description: >-
	 *           Token absent, invalide ou expiré (UNAUTHORIZED), ou mot de
	 *           passe actuel incorrect (INVALID_CURRENT_PASSWORD)
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/Error'
	 */
	router.patch(
		"/auth/password",
		requireAuthAllowingPasswordChange,
		validateBody(ChangePasswordRequestSchema),
		controller.changePassword,
	);

	/**
	 * @openapi
	 * /api/auth/password/forgot:
	 *   post:
	 *     tags: [Authentification]
	 *     summary: Demande un lien de réinitialisation du mot de passe
	 *     description: >-
	 *       Route publique. Répond toujours 202, que l'email corresponde à un
	 *       compte actif, à un compte désactivé ou à aucun compte (pas
	 *       d'énumération des comptes). Pour un compte actif, les liens
	 *       encore valides envoyés auparavant sont révoqués et un nouveau
	 *       lien, valable 30 minutes et à usage unique, est envoyé par email
	 *       (seul le SHA-256 du jeton est stocké).
	 *     requestBody:
	 *       required: true
	 *       content:
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/ForgotPasswordRequest'
	 *     responses:
	 *       202:
	 *         description: Demande prise en compte (aucun corps de réponse)
	 *       400:
	 *         description: Corps de requête invalide (INVALID_REQUEST_BODY)
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/Error'
	 */
	router.post(
		"/auth/password/forgot",
		validateBody(ForgotPasswordRequestSchema),
		controller.forgotPassword,
	);

	/**
	 * @openapi
	 * /api/auth/password/reset:
	 *   post:
	 *     tags: [Authentification]
	 *     summary: Définit un nouveau mot de passe avec le jeton reçu par email
	 *     description: >-
	 *       Route publique. Le nouveau mot de passe doit respecter la
	 *       politique (12 à 128 caractères, au moins une minuscule, une
	 *       majuscule, un chiffre et un caractère spécial). En cas de succès :
	 *       le jeton est consommé, must_change_password repasse à false,
	 *       toutes les sessions (refresh tokens) de l'utilisateur sont
	 *       révoquées et le cookie refresh_token est effacé. Un jeton inconnu,
	 *       expiré, déjà utilisé, révoqué ou d'un compte désactivé donne la
	 *       même erreur INVALID_RESET_TOKEN. Chaque corps rejeté accompagné
	 *       d'un jeton encore valide incrémente son compteur d'échecs ; au
	 *       5e échec le jeton est révoqué.
	 *     requestBody:
	 *       required: true
	 *       content:
	 *         application/json:
	 *           schema:
	 *             $ref: '#/components/schemas/ResetPasswordRequest'
	 *     responses:
	 *       204:
	 *         description: Mot de passe réinitialisé, toutes les sessions révoquées
	 *       400:
	 *         description: >-
	 *           Corps invalide, nouveau mot de passe hors politique
	 *           (INVALID_REQUEST_BODY) ou jeton invalide, expiré ou déjà
	 *           utilisé (INVALID_RESET_TOKEN)
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/Error'
	 */
	router.post(
		"/auth/password/reset",
		validateBody(ResetPasswordRequestSchema, {
			onInvalid: controller.countRejectedResetBody,
		}),
		controller.resetPassword,
	);

	return router;
}
