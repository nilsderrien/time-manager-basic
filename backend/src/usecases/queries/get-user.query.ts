/**
 * Query use case: one user, for himself, the manager of his team or an
 * admin. Anyone else gets a 404 (not a 403).
 */
import type { Actor } from "../../domain/authorization.js";
import type { UserRecord } from "../../domain/entities/user.js";
import { NotFoundError } from "../../domain/errors.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import {
	inPerimeter,
	managedTeamIds,
	USER_NOT_FOUND,
} from "../services/user-scope.js";

export class GetUserQuery {
	constructor(private readonly users: UserRepository) {}

	async execute(actor: Actor, id: number): Promise<UserRecord> {
		const user = await this.users.findRecordById(id);
		if (!user) throw new NotFoundError(USER_NOT_FOUND);
		const allowed =
			actor.role === "admin" ||
			actor.id === id ||
			(actor.role === "manager" &&
				inPerimeter(await managedTeamIds(this.users, actor), user.team_id));
		if (!allowed) throw new NotFoundError(USER_NOT_FOUND);
		return user;
	}
}
