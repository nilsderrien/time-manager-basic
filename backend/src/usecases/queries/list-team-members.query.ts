/**
 * Query use case: the members of a team (`GET /api/teams/:teamId/members`).
 *
 * Its manager and the admins see every account with its full profile. The
 * other members only see the summary of their active colleagues. Anyone else
 * gets 404.
 */
import type { PaginationQuery } from "@time-manager/contracts/common";
import { type Actor, canManageTeam } from "../../domain/authorization.js";
import type { UserRecord } from "../../domain/entities/user.js";
import { NotFoundError } from "../../domain/errors.js";
import { createPage, type Page } from "../../domain/pagination.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import { loadTeam, TEAM_NOT_FOUND } from "../services/team-scope.js";

export interface ListTeamMembersDependencies {
	teams: TeamRepository;
	users: UserRepository;
}

export interface TeamMembers {
	page: Page<UserRecord>;
	/** False when the actor may only see summaries. */
	fullProfiles: boolean;
}

export class ListTeamMembersQuery {
	constructor(private readonly deps: ListTeamMembersDependencies) {}

	async execute(
		actor: Actor,
		teamId: number,
		input: PaginationQuery,
	): Promise<TeamMembers> {
		const { teams, users } = this.deps;
		const team = await loadTeam(teams, teamId);
		const fullProfiles = canManageTeam(actor, team);
		if (
			!fullProfiles &&
			(await users.findRecordById(actor.id))?.team_id !== teamId
		) {
			throw new NotFoundError(TEAM_NOT_FOUND);
		}

		const slice = await users.listRecords(
			{ scopeTeamIds: [teamId], ...(!fullProfiles && { isActive: true }) },
			input,
		);
		return { page: createPage(slice, input), fullProfiles };
	}
}
