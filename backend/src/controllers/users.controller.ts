/**
 * HTTP controller of the users resource.
 *
 * Temporary implementation: authentication, authorization and the full CRUD
 * arrive in Phases 3 and 4 of the backend plan.
 */
import type { RequestHandler } from "express";
import { AppError } from "../errors/app-error.js";
import type { ListActiveUsersQuery } from "../usecases/queries/list-active-users.query.js";
import { toUserSummaryDto } from "./dto/user.dto.js";

/** Builds the users handlers around their use cases. */
export function createUsersController(listActiveUsers: ListActiveUsersQuery) {
	/** GET /api/users: active users, non-sensitive columns only. */
	const list: RequestHandler = async (_request, response) => {
		const users = await listActiveUsers.execute();
		response.json(users.map(toUserSummaryDto));
	};

	/** POST /api/users: validated body, creation not implemented yet. */
	const create: RequestHandler = () => {
		throw new AppError(
			"La création des utilisateurs n’est pas encore implémentée",
			501,
			"NOT_IMPLEMENTED",
		);
	};

	return { list, create };
}
