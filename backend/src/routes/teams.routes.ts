/**
 * Routes of the teams resource, mounted under `/api`. The role check of a
 * route runs before the validation; the team scope (member, manager of the
 * team) is enforced by the use cases.
 */
import {
	AddTeamMemberSchema,
	ChangeTeamManagerSchema,
	CreateTeamSchema,
	UpdateTeamSchema,
} from "@time-manager/contracts/teams";
import { type RequestHandler, Router } from "express";
import {
	type createTeamsController,
	ListTeamCandidatesQuerySchema,
	ListTeamsQuerySchema,
	PaginationQuerySchema,
	teamIdParamsSchema,
	teamMemberParamsSchema,
} from "../controllers/teams.controller.js";
import { requireRole } from "../middlewares/authorize.js";
import {
	validateBody,
	validateParams,
	validateQuery,
} from "../middlewares/validate-request.js";

export function createTeamsRouter(
	controller: ReturnType<typeof createTeamsController>,
	requireAuth: RequestHandler,
): Router {
	const router = Router();
	const managersOnly = [requireAuth, requireRole("manager", "admin")];
	const adminOnly = [requireAuth, requireRole("admin")];
	const withId = validateParams(teamIdParamsSchema);

	/**
	 * @openapi
	 * /api/teams:
	 *   get:
	 *     tags: [Équipes]
	 *     summary: Liste paginée des équipes
	 *     description: >-
	 *       Un employé ne voit que sa propre équipe (liste vide s'il n'en a
	 *       pas) ; un manager et un admin voient toutes les équipes.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: query
	 *         name: page
	 *         schema: { type: integer, minimum: 1, default: 1 }
	 *       - in: query
	 *         name: limit
	 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
	 *       - in: query
	 *         name: departmentId
	 *         schema: { type: integer }
	 *       - in: query
	 *         name: managerId
	 *         schema: { type: integer }
	 *       - in: query
	 *         name: needsManager
	 *         description: Équipes dont le manager n'est plus un manager actif
	 *         schema: { type: boolean }
	 *     responses:
	 *       200:
	 *         description: Page d'équipes
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               properties:
	 *                 data:
	 *                   type: array
	 *                   items:
	 *                     $ref: '#/components/schemas/Team'
	 *                 page: { type: integer }
	 *                 limit: { type: integer }
	 *                 total: { type: integer }
	 *       400:
	 *         description: Paramètres invalides
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *   post:
	 *     tags: [Équipes]
	 *     summary: Crée une équipe (admin)
	 *     security:
	 *       - bearerAuth: []
	 *     requestBody:
	 *       required: true
	 *       content:
	 *         application/json:
	 *           schema:
	 *             type: object
	 *             additionalProperties: false
	 *             required: [name, department_id, id_manager]
	 *             properties:
	 *               name: { type: string, maxLength: 100 }
	 *               description: { type: string, nullable: true, maxLength: 2000 }
	 *               department_id: { type: integer }
	 *               id_manager:
	 *                 type: integer
	 *                 description: Compte actif avec le rôle manager
	 *     responses:
	 *       201:
	 *         description: Équipe créée
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/Team'
	 *       400:
	 *         description: >-
	 *           Corps invalide, manager invalide (INVALID_MANAGER) ou
	 *           département inconnu (INVALID_REFERENCE)
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 */
	router.get(
		"/teams",
		requireAuth,
		validateQuery(ListTeamsQuerySchema),
		controller.list,
	);
	router.post(
		"/teams",
		...adminOnly,
		validateBody(CreateTeamSchema),
		controller.create,
	);

	/**
	 * @openapi
	 * /api/teams/{teamId}:
	 *   get:
	 *     tags: [Équipes]
	 *     summary: Détail d'une équipe
	 *     description: >-
	 *       Membres de l'équipe, managers et admins. Tout autre appelant reçoit
	 *       404.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: teamId
	 *         required: true
	 *         schema: { type: integer }
	 *     responses:
	 *       200:
	 *         description: Équipe
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/Team'
	 *       400:
	 *         description: Identifiant invalide
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Équipe introuvable ou hors périmètre
	 *   patch:
	 *     tags: [Équipes]
	 *     summary: Modifie le nom ou la description
	 *     description: Manager de cette équipe ou admin.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: teamId
	 *         required: true
	 *         schema: { type: integer }
	 *     requestBody:
	 *       required: true
	 *       content:
	 *         application/json:
	 *           schema:
	 *             type: object
	 *             additionalProperties: false
	 *             properties:
	 *               name: { type: string, maxLength: 100 }
	 *               description: { type: string, nullable: true, maxLength: 2000 }
	 *     responses:
	 *       200:
	 *         description: Équipe modifiée
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/Team'
	 *       400:
	 *         description: Corps invalide ou champ interdit
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Équipe introuvable ou dirigée par un autre manager
	 *   delete:
	 *     tags: [Équipes]
	 *     summary: Supprime une équipe vide (admin)
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: teamId
	 *         required: true
	 *         schema: { type: integer }
	 *     responses:
	 *       204:
	 *         description: Équipe supprimée
	 *       400:
	 *         description: Identifiant invalide
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Équipe introuvable
	 *       409:
	 *         description: L'équipe a encore des membres (TEAM_NOT_EMPTY)
	 */
	router.get("/teams/:teamId", requireAuth, withId, controller.get);
	router.patch(
		"/teams/:teamId",
		...managersOnly,
		withId,
		validateBody(UpdateTeamSchema),
		controller.update,
	);
	router.delete("/teams/:teamId", ...adminOnly, withId, controller.remove);

	/**
	 * @openapi
	 * /api/teams/{teamId}/members:
	 *   get:
	 *     tags: [Équipes]
	 *     summary: Liste paginée des membres
	 *     description: >-
	 *       Le manager de l'équipe et les admins reçoivent les profils complets
	 *       (comptes désactivés compris) ; les autres membres reçoivent le
	 *       résumé (id, prénom, nom, rôle) de leurs collègues actifs.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: teamId
	 *         required: true
	 *         schema: { type: integer }
	 *       - in: query
	 *         name: page
	 *         schema: { type: integer, minimum: 1, default: 1 }
	 *       - in: query
	 *         name: limit
	 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
	 *     responses:
	 *       200:
	 *         description: Page de membres
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               properties:
	 *                 data:
	 *                   type: array
	 *                   items:
	 *                     anyOf:
	 *                       - $ref: '#/components/schemas/User'
	 *                       - $ref: '#/components/schemas/UserSummary'
	 *                 page: { type: integer }
	 *                 limit: { type: integer }
	 *                 total: { type: integer }
	 *       400:
	 *         description: Paramètres invalides
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Équipe introuvable ou hors périmètre
	 *   post:
	 *     tags: [Équipes]
	 *     summary: Ajoute un membre
	 *     description: >-
	 *       Manager de l'équipe (employés uniquement) ou admin. Un utilisateur
	 *       n'a qu'une équipe. Action auditée.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: teamId
	 *         required: true
	 *         schema: { type: integer }
	 *     requestBody:
	 *       required: true
	 *       content:
	 *         application/json:
	 *           schema:
	 *             type: object
	 *             additionalProperties: false
	 *             required: [user_id]
	 *             properties:
	 *               user_id: { type: integer }
	 *     responses:
	 *       201:
	 *         description: Membre ajouté
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/User'
	 *       400:
	 *         description: >-
	 *           Corps invalide, compte inconnu ou désactivé (INVALID_MEMBER)
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Équipe introuvable ou dirigée par un autre manager
	 *       409:
	 *         description: L'utilisateur a déjà une équipe (USER_ALREADY_IN_TEAM)
	 */
	router.get(
		"/teams/:teamId/members",
		requireAuth,
		withId,
		validateQuery(PaginationQuerySchema),
		controller.listMembers,
	);
	router.post(
		"/teams/:teamId/members",
		...managersOnly,
		withId,
		validateBody(AddTeamMemberSchema),
		controller.addMember,
	);

	/**
	 * @openapi
	 * /api/teams/{teamId}/candidates:
	 *   get:
	 *     tags: [Équipes]
	 *     summary: Liste les comptes pouvant rejoindre l'équipe
	 *     description: >-
	 *       Manager de l'équipe ou admin. Comptes actifs sans équipe (employés
	 *       uniquement pour un manager), en résumé.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: teamId
	 *         required: true
	 *         schema: { type: integer }
	 *       - in: query
	 *         name: search
	 *         description: Sous-chaîne du prénom, du nom ou de l'email
	 *         schema: { type: string }
	 *       - in: query
	 *         name: page
	 *         schema: { type: integer, minimum: 1, default: 1 }
	 *       - in: query
	 *         name: limit
	 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
	 *     responses:
	 *       200:
	 *         description: Page de comptes
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               properties:
	 *                 data:
	 *                   type: array
	 *                   items:
	 *                     $ref: '#/components/schemas/UserSummary'
	 *                 page: { type: integer }
	 *                 limit: { type: integer }
	 *                 total: { type: integer }
	 *       400:
	 *         description: Paramètres invalides
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Équipe introuvable ou dirigée par un autre manager
	 */
	router.get(
		"/teams/:teamId/candidates",
		...managersOnly,
		withId,
		validateQuery(ListTeamCandidatesQuerySchema),
		controller.listCandidates,
	);

	/**
	 * @openapi
	 * /api/teams/{teamId}/members/{userId}:
	 *   delete:
	 *     tags: [Équipes]
	 *     summary: Retire un membre
	 *     description: Manager de l'équipe ou admin. Action auditée.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: teamId
	 *         required: true
	 *         schema: { type: integer }
	 *       - in: path
	 *         name: userId
	 *         required: true
	 *         schema: { type: integer }
	 *     responses:
	 *       204:
	 *         description: Membre retiré
	 *       400:
	 *         description: Identifiant invalide
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Équipe hors périmètre ou utilisateur non membre
	 */
	router.delete(
		"/teams/:teamId/members/:userId",
		...managersOnly,
		validateParams(teamMemberParamsSchema),
		controller.removeMember,
	);

	/**
	 * @openapi
	 * /api/teams/{teamId}/manager:
	 *   patch:
	 *     tags: [Équipes]
	 *     summary: Change le manager (admin)
	 *     description: Action auditée.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: path
	 *         name: teamId
	 *         required: true
	 *         schema: { type: integer }
	 *     requestBody:
	 *       required: true
	 *       content:
	 *         application/json:
	 *           schema:
	 *             type: object
	 *             additionalProperties: false
	 *             required: [id_manager]
	 *             properties:
	 *               id_manager: { type: integer }
	 *     responses:
	 *       200:
	 *         description: Équipe modifiée
	 *         content:
	 *           application/json:
	 *             schema:
	 *               $ref: '#/components/schemas/Team'
	 *       400:
	 *         description: Corps invalide ou manager invalide (INVALID_MANAGER)
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 *       404:
	 *         description: Équipe introuvable
	 */
	router.patch(
		"/teams/:teamId/manager",
		...adminOnly,
		withId,
		validateBody(ChangeTeamManagerSchema),
		controller.changeManager,
	);

	return router;
}
