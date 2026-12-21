import { AuditLogQuerySchema } from "@time-manager/contracts";
import { type RequestHandler, Router } from "express";
import type { createAuditLogsController } from "../controllers/audit-logs.controller.js";
import { requireRole } from "../middlewares/authorize.js";
import { validateQuery } from "../middlewares/validate-request.js";

/** Builds the admin-only, read-only audit log routes. */
export function createAuditLogsRouter(
	controller: ReturnType<typeof createAuditLogsController>,
	requireAuth: RequestHandler,
): Router {
	const router = Router();

	/**
	 * @openapi
	 * /api/audit-logs:
	 *   get:
	 *     tags: [Audit]
	 *     summary: Consulte le journal d’audit
	 *     description: Réservé aux administrateurs authentifiés.
	 *     security:
	 *       - bearerAuth: []
	 *     parameters:
	 *       - in: query
	 *         name: actorId
	 *         schema:
	 *           type: integer
	 *           minimum: 1
	 *           maximum: 2147483647
	 *       - in: query
	 *         name: action
	 *         schema:
	 *           type: string
	 *           minLength: 1
	 *           maxLength: 100
	 *       - in: query
	 *         name: resourceType
	 *         schema:
	 *           type: string
	 *           maxLength: 50
	 *       - in: query
	 *         name: resourceId
	 *         schema:
	 *           type: integer
	 *           minimum: 1
	 *           maximum: 2147483647
	 *       - in: query
	 *         name: gravity
	 *         schema:
	 *           type: string
	 *           enum: [low, medium, high, fatal]
	 *       - in: query
	 *         name: from
	 *         schema:
	 *           type: string
	 *           format: date-time
	 *       - in: query
	 *         name: to
	 *         schema:
	 *           type: string
	 *           format: date-time
	 *       - in: query
	 *         name: page
	 *         schema:
	 *           type: integer
	 *           minimum: 1
	 *           maximum: 100000
	 *           default: 1
	 *       - in: query
	 *         name: limit
	 *         schema:
	 *           type: integer
	 *           minimum: 1
	 *           maximum: 100
	 *           default: 20
	 *     responses:
	 *       200:
	 *         description: Page de logs d’audit filtrée
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               required: [data, page, limit, total]
	 *               properties:
	 *                 data:
	 *                   type: array
	 *                   items:
	 *                     type: object
	 *                     required: [id, actor_user_id, target_type, target_id, gravity, action, reason, message, changes, created_at]
	 *                     properties:
	 *                       id:
	 *                         type: integer
	 *                       actor_user_id:
	 *                         type: integer
	 *                         nullable: true
	 *                       target_type:
	 *                         type: string
	 *                         nullable: true
	 *                       target_id:
	 *                         type: integer
	 *                         nullable: true
	 *                       gravity:
	 *                         type: string
	 *                         enum: [low, medium, high, fatal]
	 *                       action:
	 *                         type: string
	 *                       reason:
	 *                         type: string
	 *                         nullable: true
	 *                       message:
	 *                         type: string
	 *                       changes:
	 *                         type: object
	 *                         nullable: true
	 *                         description: Modifications JSON après rédaction des champs sensibles
	 *                       created_at:
	 *                         type: string
	 *                         format: date-time
	 *                 page:
	 *                   type: integer
	 *                 limit:
	 *                   type: integer
	 *                 total:
	 *                   type: integer
	 *       400:
	 *         description: Filtres de requête invalides
	 *       401:
	 *         $ref: '#/components/responses/Unauthorized'
	 *       403:
	 *         $ref: '#/components/responses/Forbidden'
	 */
	router.get(
		"/audit-logs",
		requireAuth,
		requireRole("admin"),
		validateQuery(AuditLogQuerySchema),
		controller.list,
	);

	return router;
}
