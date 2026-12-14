/**
 * Role-based authorization middleware (KAN-37, backend plan D4).
 *
 * `requireRole(...roles)` runs after `requireAuth` and answers 403 FORBIDDEN
 * when the authenticated user has none of the given roles. Finer rules (a
 * manager limited to the teams he leads, an employee to his own data) depend
 * on the resource and are enforced by the use cases, with the policy helpers
 * of domain/authorization.ts.
 */
import type { RequestHandler } from "express";
import type { UserRole } from "../domain/entities/user.js";
import { ForbiddenError } from "../domain/errors.js";
import { getAuthenticatedUser } from "./authenticate.js";

/**
 * Builds a middleware letting through only the users having one of `roles`.
 *
 * @throws Error at build time when no role is given (programming error: the
 *   route would be closed to everyone).
 */
export function requireRole(...roles: UserRole[]): RequestHandler {
	if (roles.length === 0) {
		throw new Error("requireRole needs at least one role");
	}
	const allowed = new Set<UserRole>(roles);

	return (request, _response, next) => {
		// Throws (500) if requireAuth did not run first: never authorize an
		// anonymous request by mistake.
		const user = getAuthenticatedUser(request);
		if (!allowed.has(user.role)) {
			throw new ForbiddenError("Accès refusé", { code: "FORBIDDEN" });
		}
		next();
	};
}
