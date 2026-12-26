/**
 * Query use case: the accounts that can join a team
 * (`GET /api/teams/:teamId/candidates`), for its manager or an admin. They are
 * the active accounts without a team, employees only for a manager, the same
 * rule as AddTeamMemberCommand.
 */
import type { ListTeamCandidatesQuery as CandidatesInput } from "@time-manager/contracts/teams";
import type { Actor } from "../../domain/authorization.js";
import type { UserRecord } from "../../domain/entities/user.js";
import { createPage, type Page } from "../../domain/pagination.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import { loadManagedTeam } from "../services/team-scope.js";

export interface ListTeamCandidatesDependencies {
	teams: TeamRepository;
	users: UserRepository;
}

export class ListTeamCandidatesQuery {
	constructor(private readonly deps: ListTeamCandidatesDependencies) {}

	async execute(
		actor: Actor,
		teamId: number,
		input: CandidatesInput,
	): Promise<Page<UserRecord>> {
		await loadManagedTeam(this.deps.teams, actor, teamId);

		const page = { page: input.page, limit: input.limit };
		const slice = await this.deps.users.listRecords(
			{
				scopeTeamIds: null,
				withoutTeam: true,
				isActive: true,
				...(actor.role !== "admin" && { role: "employee" }),
				...(input.search !== undefined && { search: input.search }),
			},
			page,
		);
		return createPage(slice, page);
	}
}
