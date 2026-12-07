import type { UserRole } from "@time-manager/contracts/users";
import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { AppError } from "../errors/app-error.js";

type TokenPayload = { sub: string; role: UserRole };

// Vérifie le jeton "Authorization: Bearer <token>" et garde l'utilisateur dans response.locals.user
export const requireAuth: RequestHandler = (request, response, next) => {
	const token = request.headers.authorization?.replace("Bearer ", "");
	if (!token) {
		next(new AppError("Authentification requise", 401, "AUTH_REQUIRED"));
		return;
	}

	try {
		const payload = jwt.verify(token, process.env.JWT_SECRET ?? "", {
			algorithms: ["HS256"],
		}) as TokenPayload;
		response.locals.user = { id: Number(payload.sub), role: payload.role };
		next();
	} catch {
		next(new AppError("Jeton invalide ou expiré", 401, "INVALID_TOKEN"));
	}
};

// Laisse passer uniquement les rôles indiqués (à placer après requireAuth)
export function requireRole(...roles: UserRole[]): RequestHandler {
	return (_request, response, next) => {
		if (!roles.includes(response.locals.user?.role)) {
			next(new AppError("Accès refusé", 403, "FORBIDDEN"));
			return;
		}
		next();
	};
}
