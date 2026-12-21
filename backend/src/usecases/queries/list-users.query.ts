/**
 * Query use case: one page of users in the actor's scope (manager: the
 * members of his teams, admin: everyone), with filters.
 */
import type { Actor } from "../../domain/authorization.js";
import type { UserRecord } from "../../domain/entities/user.js";
import {
	createPage,
	type Page,
	type PageRequest,
} from "../../domain/pagination.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import { managedTeamIds } from "../services/user-scope.js";

export interface ListUsersInput extends PageRequest {
	search?: string | undefined;
	role?: UserRecord["role"] | undefined;
	teamId?: number | undefined;
	departmentId?: number | undefined;
	isActive?: boolean | undefined;
}

export class ListUsersQuery {
	constructor(private readonly users: UserRepository) {}

	async execute(
		actor: Actor,
		{ page, limit, ...filters }: ListUsersInput,
	): Promise<Page<UserRecord>> {
		const request = { page, limit };
		const scopeTeamIds = await managedTeamIds(this.users, actor);
		if (scopeTeamIds !== null && scopeTeamIds.length === 0) {
			return createPage({ rows: [], total: 0 }, request);
		}
		const slice = await this.users.listRecords(
			{
				scopeTeamIds,
				...(filters.search !== undefined && { search: filters.search }),
				...(filters.role !== undefined && { role: filters.role }),
				...(filters.teamId !== undefined && { teamId: filters.teamId }),
				...(filters.departmentId !== undefined && {
					departmentId: filters.departmentId,
				}),
				...(filters.isActive !== undefined && { isActive: filters.isActive }),
			},
			request,
		);
		return createPage(slice, request);
	}
}
