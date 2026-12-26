/**
 * Query use case: a page of teams (`GET /api/teams`). Managers and admins
 * see every team, an employee only his own.
 */
import type { ListTeamsQuery as ListTeamsInput } from "@time-manager/contracts/teams";
import type { Actor } from "../../domain/authorization.js";
import type { TeamRecord } from "../../domain/entities/organization.js";
import { createPage, type Page } from "../../domain/pagination.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";

export interface ListTeamsDependencies {
	teams: TeamRepository;
	users: UserRepository;
}

export class ListTeamsQuery {
	constructor(private readonly deps: ListTeamsDependencies) {}

	async execute(
		actor: Actor,
		input: ListTeamsInput,
	): Promise<Page<TeamRecord>> {
		let scopeTeamIds: number[] | null = null;
		if (actor.role === "employee") {
			const user = await this.deps.users.findRecordById(actor.id);
			scopeTeamIds = user?.team_id ? [user.team_id] : [];
		}

		const page = { page: input.page, limit: input.limit };
		const slice = await this.deps.teams.listRecords(
			{
				scopeTeamIds,
				...(input.departmentId !== undefined && {
					departmentId: input.departmentId,
				}),
				...(input.managerId !== undefined && { managerId: input.managerId }),
				...(input.needsManager !== undefined && {
					needsManager: input.needsManager,
				}),
			},
			page,
		);
		return createPage(slice, page);
	}
}
