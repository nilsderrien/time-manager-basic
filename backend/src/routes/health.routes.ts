/**
 * Routes of the health checks, mounted under `/api`.
 * Routes only declare paths, middlewares and the OpenAPI documentation.
 */
import { Router } from "express";
import type { createHealthController } from "../controllers/health.controller.js";

/** Builds the health router from its controller. */
export function createHealthRouter(
	controller: ReturnType<typeof createHealthController>,
): Router {
	const router = Router();

	/**
	 * @openapi
	 * /api/health:
	 *   get:
	 *     tags: [Santé]
	 *     summary: Vérifie que l'API est disponible
	 *     responses:
	 *       200:
	 *         description: L'API est disponible
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               required:
	 *                 - status
	 *               properties:
	 *                 status:
	 *                   type: string
	 *                   example: ok
	 */
	router.get("/health", controller.health);

	/**
	 * @openapi
	 * /api/health/db:
	 *   get:
	 *     tags: [Santé]
	 *     summary: Vérifie que la base de données répond
	 *     responses:
	 *       200:
	 *         description: La base de données répond
	 *         content:
	 *           application/json:
	 *             schema:
	 *               type: object
	 *               properties:
	 *                 status:
	 *                   type: string
	 *                   example: ok
	 *                 database:
	 *                   type: string
	 *                   example: up
	 *       503:
	 *         description: La base de données est injoignable
	 */
	router.get("/health/db", controller.database);

	return router;
}
