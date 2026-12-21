/**
 * Routes of the users resource, mounted under `/api`.
 *
 * Authentication and role checks run before the validation, so an anonymous
 * caller learns nothing about the expected payload. The finer scope rules
 * (a manager limited to the teams he leads, an employee to himself) are
 * enforced by the use cases.
 */
import {
	CreateUserSchema,
	SetUserActiveSchema,
	UpdateMeSchema,
	UpdateUserSchema,
} from "@time-manager/contracts/users";
import { type RequestHandler, Router } from "express";
import {
	type createUsersController,
	ListUsersQuerySchema,
	userIdParamsSchema,
} from "../controllers/users.controller.js";
import { requireRole } from "../middlewares/authorize.js";
import {
	validateBody,
	validateParams,
	validateQuery,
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
	const managersOnly = [requireAuth, requireRole("manager", "admin")];
	const withId = validateParams(userIdParamsSchema);

	/**
	 * @openapi
	 * /api/users:
	 *   get:
	 *     tags: [Utilisateurs]
	 *     summary: Liste paginée des utilisateurs du périmètre
	 *     description: >-
	 *       Réservé aux managers et aux administrateurs. Un manager ne voit que
	 *       les membres des équipes qu'il dirige, un admin tous les comptes.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: query
	 *         name: page
	 *         schema: { type: integer, minimum: 1, default: 1 }
	 *       - in: query
	 *         name: limit
	 *         schema: { type: integer, minimum: 1 }
	 *       - in: query
	 *         name: search
	 *         description: Sous-chaîne du prénom, du nom ou de l'email
	 *         schema: { type: string }
	 *       - in: query
	 *         name: role
	 *         schema: { type: string, enum: [admin, manager, employee] }
	 *       - in: query
	 *         name: teamId
	 *         schema: { type: integer }
	 *       - in: query
	 *         name: departmentId
	 *         schema: { type: integer }
	 *       - in: query
	 *         name: isActive
	 *         schema: { type: boolean }
	 *     responses:
	 *       200:
	 *         description: Page d'utilisateurs
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               properties:
	 *                 data:
	 *                   type: array
	 *                   items:
	 *                     $ref: '#/components/schemas/User'
	 *                 page:
	 *                   type: integer
	 *                 limit:
	 *                   type: integer
	 *                 total:
	 *                   type: integer
	 *       400:
	 *         description: Paramètres invalides
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 */
	router.get(
		"/users",
		...managersOnly,
		validateQuery(ListUsersQuerySchema),
		controller.list,
	);

	/**
	 * @openapi
	 * /api/users:
	 *   post:
	 *     tags: [Utilisateurs]
	 *     summary: Crée un compte avec un mot de passe temporaire
	 *     description: >-
	 *       Un manager ne crée que des employés dans ses équipes ; un admin tout
	 *       rôle. Le compte doit changer son mot de passe à la première
	 *       connexion ; le mot de passe temporaire est envoyé par email.
	 *     security:
	 *       - bearerAuth: []
	 *     requestBody:
	 *       required: true
	 *       content:
	 *         application/json:
	 *           schema:
	 *             type: object
	 *             required: [first_name, last_name, email, contract_start_date]
	 *             properties:
	 *               first_name: { type: string }
	 *               last_name: { type: string }
	 *               email: { type: string, format: email }
	 *               phone_number: { type: string, nullable: true }
	 *               role: { type: string, enum: [admin, manager, employee] }
	 *               contract_start_date: { type: string, format: date }
	 *               contract_end_date: { type: string, format: date, nullable: true }
	 *               team_id: { type: integer, nullable: true }
	 *     responses:
	 *       201:
	 *         description: Compte créé
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/User'
	 *       400:
	 *         description: Corps invalide
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       409:
	 *         description: Email déjà utilisé
	 */
	router.post(
		"/users",
		...managersOnly,
		validateBody(CreateUserSchema),
		controller.create,
	);

	/**
	 * @openapi
	 * /api/users/me:
	 *   get:
	 *     tags: [Utilisateurs]
	 *     summary: Profil de l'utilisateur connecté
	 *     security:
	 *       - bearerAuth: []
	 *     responses:
	 *       200:
	 *         description: Profil
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/User'
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *   patch:
	 *     tags: [Utilisateurs]
	 *     summary: Modifie son propre profil
	 *     description: >-
	 *       Seuls first_name, last_name et phone_number sont modifiables ;
	 *       tout autre champ (email, rôle, équipe...) est refusé (400).
	 *     security:
	 *       - bearerAuth: []
	 *     requestBody:
	 *       required: true
	 *       content:
	 *         application/json:
	 *           schema:
	 *             type: object
	 *             additionalProperties: false
	 *             properties:
	 *               first_name: { type: string }
	 *               last_name: { type: string }
	 *               phone_number: { type: string, nullable: true }
	 *     responses:
	 *       200:
	 *         description: Profil modifié
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/User'
	 *       400:
	 *         description: Corps invalide ou champ interdit
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *   delete:
	 *     tags: [Utilisateurs]
	 *     summary: Supprime (anonymise) son propre compte
	 *     description: >-
	 *       RGPD : en une transaction, le nom devient « Utilisateur supprimé »,
	 *       l'email deleted-<id>@invalid, le téléphone, la photo et le mot de
	 *       passe sont effacés, les liaisons Microsoft supprimées, les refresh
	 *       tokens révoqués et le compte désactivé. Les pointages, congés et
	 *       justificatifs sont conservés. Action auditée.
	 *     security:
	 *       - bearerAuth: []
	 *     responses:
	 *       204:
	 *         description: Compte anonymisé
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       409:
	 *         description: Dernier administrateur actif (code LAST_ADMIN)
	 */
	router.get("/users/me", requireAuth, controller.getMe);
	router.patch(
		"/users/me",
		requireAuth,
		validateBody(UpdateMeSchema),
		controller.updateMe,
	);
	router.delete("/users/me", requireAuth, controller.deleteMe);

	/**
	 * @openapi
	 * /api/users/{userId}:
	 *   get:
	 *     tags: [Utilisateurs]
	 *     summary: Détail d'un utilisateur
	 *     description: >-
	 *       Soi-même, le manager de l'équipe ou un admin. Tout autre appelant
	 *       reçoit 404 (l'existence du compte n'est pas révélée).
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: userId
	 *         required: true
	 *         schema: { type: integer }
	 *     responses:
	 *       200:
	 *         description: Utilisateur
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/User'
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       404:
	 *         description: Utilisateur introuvable ou hors périmètre
	 *   patch:
	 *     tags: [Utilisateurs]
	 *     summary: Modifie un utilisateur
	 *     description: >-
	 *       Un admin modifie tout compte ; un manager les employés de ses
	 *       équipes. Seul un admin change un rôle.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: userId
	 *         required: true
	 *         schema: { type: integer }
	 *     requestBody:
	 *       required: true
	 *       content:
	 *         application/json:
	 *           schema:
	 *             type: object
	 *             properties:
	 *               first_name: { type: string }
	 *               last_name: { type: string }
	 *               email: { type: string, format: email }
	 *               phone_number: { type: string, nullable: true }
	 *               role: { type: string, enum: [admin, manager, employee] }
	 *               contract_start_date: { type: string, format: date }
	 *               contract_end_date: { type: string, format: date, nullable: true }
	 *               team_id: { type: integer, nullable: true }
	 *     responses:
	 *       200:
	 *         description: Utilisateur modifié
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/User'
	 *       400:
	 *         description: Corps invalide
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Utilisateur introuvable ou hors périmètre
	 *       409:
	 *         description: Email déjà utilisé
	 *   delete:
	 *     tags: [Utilisateurs]
	 *     summary: Désactive un utilisateur (suppression douce)
	 *     description: >-
	 *       Le compte est conservé avec is_active=false, ses sessions sont
	 *       révoquées et l'action est auditée.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: userId
	 *         required: true
	 *         schema: { type: integer }
	 *     responses:
	 *       204:
	 *         description: Compte désactivé
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Utilisateur introuvable ou hors périmètre
	 */
	router.get("/users/:userId", requireAuth, withId, controller.get);
	router.patch(
		"/users/:userId",
		...managersOnly,
		withId,
		validateBody(UpdateUserSchema),
		controller.update,
	);

	/**
	 * @openapi
	 * /api/users/{userId}/status:
	 *   patch:
	 *     tags: [Utilisateurs]
	 *     summary: Réactive un compte désactivé
	 *     description: >-
	 *       Même périmètre que la désactivation. L'utilisateur doit se
	 *       reconnecter (ses sessions restent révoquées). Action auditée.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: userId
	 *         required: true
	 *         schema: { type: integer }
	 *     requestBody:
	 *       required: true
	 *       content:
	 *         application/json:
	 *           schema:
	 *             type: object
	 *             required: [is_active]
	 *             properties:
	 *               is_active: { type: boolean, enum: [true] }
	 *     responses:
	 *       200:
	 *         description: Compte réactivé
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/User'
	 *       400:
	 *         description: Corps invalide
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Utilisateur introuvable ou hors périmètre
	 */
	router.patch(
		"/users/:userId/status",
		...managersOnly,
		withId,
		validateBody(SetUserActiveSchema),
		controller.activate,
	);
	router.delete("/users/:userId", ...managersOnly, withId, controller.remove);

	return router;
}
