/**
 * Query use case: one team (`GET /api/teams/:teamId`), readable by its
 * members, the managers and the admins; 404 for anyone else.
 */
import type { Actor } from "../../domain/authorization.js";
import type { TeamRecord } from "../../domain/entities/organization.js";
import { NotFoundError } from "../../domain/errors.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import { loadTeam, TEAM_NOT_FOUND } from "../services/team-scope.js";

export interface GetTeamDependencies {
	teams: TeamRepository;
	users: UserRepository;
}

export class GetTeamQuery {
	constructor(private readonly deps: GetTeamDependencies) {}

	async execute(actor: Actor, id: number): Promise<TeamRecord> {
		const team = await loadTeam(this.deps.teams, id);
		if (actor.role === "employee") {
			const user = await this.deps.users.findRecordById(actor.id);
			if (user?.team_id !== id) throw new NotFoundError(TEAM_NOT_FOUND);
		}
		return team;
	}
}
