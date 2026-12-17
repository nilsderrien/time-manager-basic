/**
 * Routes of the Microsoft sign-in (KAN-38), mounted under `/api`.
 *
 * - GET /auth/microsoft (public): redirect to Microsoft to sign in;
 * - GET /auth/microsoft/callback (public): Microsoft comes back here;
 * - GET /auth/microsoft/link (authenticated): URL to link a Microsoft
 *   account to the current user;
 * - DELETE /auth/microsoft/link (authenticated): remove that link.
 *
 * Every route first checks that the sign-in is configured (503
 * OAUTH_NOT_CONFIGURED otherwise). The authenticated routes use the
 * standard requireAuth: a user who must replace a temporary password does
 * that first (403 PASSWORD_CHANGE_REQUIRED).
 */
import { type RequestHandler, Router } from "express";
import type { createMicrosoftAuthController } from "../controllers/microsoft-auth.controller.js";

/**
 * Builds the Microsoft router from its controller.
 *
 * @param requireAuth Standard authentication middleware.
 */
export function createMicrosoftAuthRouter(
	controller: ReturnType<typeof createMicrosoftAuthController>,
	requireAuth: RequestHandler,
): Router {
	const router = Router();
	const { requireConfigured } = controller;

	/**
	 * @openapi
	 * /api/auth/microsoft:
	 *   get:
	 *     tags: [Authentification]
	 *     summary: Démarre la connexion avec un compte Microsoft
	 *     description: >-
	 *       Route publique, à ouvrir par une navigation du navigateur (lien ou
	 *       window.location), pas par fetch. Pose le cookie
	 *       microsoft_oauth_flow (chiffré, HttpOnly, SameSite=Lax,
	 *       Path=/api/auth/microsoft, 10 minutes) et redirige vers Microsoft
	 *       (OpenID Connect, code + PKCE). Si Microsoft est injoignable,
	 *       redirige vers le frontend avec
	 *       ?auth_error=MICROSOFT_PROVIDER_ERROR.
	 *     responses:
	 *       302:
	 *         description: Redirection vers login.microsoftonline.com
	 *         headers:
	 *           Location:
	 *             schema:
	 *               type: string
	 *           Set-Cookie:
	 *             description: Cookie microsoft_oauth_flow
	 *             schema:
	 *               type: string
	 *       503:
	 *         $ref: '#/components/responses/OAuthNotConfigured'
	 */
	router.get("/auth/microsoft", requireConfigured, controller.startLogin);

	/**
	 * @openapi
	 * /api/auth/microsoft/callback:
	 *   get:
	 *     tags: [Authentification]
	 *     summary: Retour de Microsoft après connexion ou liaison
	 *     description: >-
	 *       URI de redirection déclarée dans Azure. Vérifie le cookie de flux
	 *       et le state, échange le code (PKCE) et valide l'ID token, puis
	 *       efface le cookie de flux et redirige toujours vers le frontend
	 *       (FRONTEND_URL). Connexion : compte déjà lié (tid + oid), sinon
	 *       rattachement par email uniquement si Microsoft le garantit
	 *       (compte personnel, ou claim xms_edov=true) et qu'il correspond à
	 *       un utilisateur actif ; aucun compte n'est jamais créé. En cas de
	 *       succès, pose le cookie refresh_token (comme le login par mot de
	 *       passe) : le frontend appelle ensuite POST /api/auth/refresh.
	 *       Liaison : ajoute ?microsoft_linked=1. Échec : ajoute
	 *       ?auth_error=<code> (MICROSOFT_INVALID_STATE, MICROSOFT_CANCELLED,
	 *       MICROSOFT_PROVIDER_ERROR, MICROSOFT_LOGIN_REFUSED,
	 *       MICROSOFT_ACCOUNT_ALREADY_LINKED, MICROSOFT_LINK_ALREADY_EXISTS,
	 *       MICROSOFT_LINK_REFUSED, SERVER_ERROR), sans jamais révéler si un
	 *       email existe.
	 *     parameters:
	 *       - in: query
	 *         name: code
	 *         schema:
	 *           type: string
	 *       - in: query
	 *         name: state
	 *         schema:
	 *           type: string
	 *       - in: query
	 *         name: error
	 *         description: Envoyé par Microsoft en cas d'échec (access_denied...)
	 *         schema:
	 *           type: string
	 *     responses:
	 *       302:
	 *         description: Redirection vers le frontend
	 *         headers:
	 *           Location:
	 *             schema:
	 *               type: string
	 *           Set-Cookie:
	 *             description: >-
	 *               Effacement de microsoft_oauth_flow, et cookie
	 *               refresh_token après une connexion réussie
	 *             schema:
	 *               type: string
	 *       503:
	 *         $ref: '#/components/responses/OAuthNotConfigured'
	 */
	router.get(
		"/auth/microsoft/callback",
		requireConfigured,
		controller.callback,
	);

	/**
	 * @openapi
	 * /api/auth/microsoft/link:
	 *   get:
	 *     tags: [Authentification]
	 *     summary: Prépare la liaison d'un compte Microsoft au compte connecté
	 *     description: >-
	 *       À appeler avec fetch et le bearer token. Pose le cookie
	 *       microsoft_oauth_flow lié à l'utilisateur courant et renvoie l'URL
	 *       Microsoft vers laquelle le frontend navigue
	 *       (window.location.assign). Une redirection 302 ne conviendrait
	 *       pas : un script ne peut pas suivre une redirection cross-origin
	 *       vers Microsoft. Le retour se fait par
	 *       GET /api/auth/microsoft/callback.
	 *     security:
	 *       - bearerAuth: []
	 *     responses:
	 *       200:
	 *         description: URL d'autorisation Microsoft
	 *         headers:
	 *           Set-Cookie:
	 *             description: Cookie microsoft_oauth_flow
	 *             schema:
	 *               type: string
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/MicrosoftAuthorizationResponse'
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       502:
	 *         description: Microsoft injoignable (MICROSOFT_PROVIDER_ERROR)
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/Error'
	 *       503:
	 *         $ref: '#/components/responses/OAuthNotConfigured'
	 *   delete:
	 *     tags: [Authentification]
	 *     summary: Délie le compte Microsoft du compte connecté
	 *     description: >-
	 *       Refusé si le compte n'a pas de mot de passe : Microsoft serait
	 *       alors son seul moyen de connexion.
	 *     security:
	 *       - bearerAuth: []
	 *     responses:
	 *       204:
	 *         description: Liaison supprimée
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Aucun compte Microsoft lié (MICROSOFT_LINK_NOT_FOUND)
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/Error'
	 *       409:
	 *         description: >-
	 *           Le compte n'a pas de mot de passe, Microsoft est son seul moyen
	 *           de connexion (LAST_LOGIN_METHOD)
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/Error'
	 *       503:
	 *         $ref: '#/components/responses/OAuthNotConfigured'
	 */
	router.get(
		"/auth/microsoft/link",
		requireConfigured,
		requireAuth,
		controller.startLink,
	);
	router.delete(
		"/auth/microsoft/link",
		requireConfigured,
		requireAuth,
		controller.unlink,
	);

	return router;
}
