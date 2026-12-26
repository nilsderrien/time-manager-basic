/** HTTP controller of the teams resource: thin handlers around the use cases. */
import {
	IdSchema,
	idParamsSchema,
	PaginationQuerySchema,
} from "@time-manager/contracts/common";
import {
	type AddTeamMemberInput,
	type ChangeTeamManagerInput,
	type CreateTeamInput,
	ListTeamCandidatesQuerySchema,
	ListTeamsQuerySchema,
	type UpdateTeamInput,
} from "@time-manager/contracts/teams";
import type { Request, RequestHandler } from "express";
import { z } from "zod";
import { mapPage } from "../domain/pagination.js";
import { getAuthenticatedUser } from "../middlewares/authenticate.js";
import {
	validatedParams,
	validatedQuery,
} from "../middlewares/validate-request.js";
import type { AddTeamMemberCommand } from "../usecases/commands/add-team-member.command.js";
import type { ChangeTeamManagerCommand } from "../usecases/commands/change-team-manager.command.js";
import type { CreateTeamCommand } from "../usecases/commands/create-team.command.js";
import type { DeleteTeamCommand } from "../usecases/commands/delete-team.command.js";
import type { RemoveTeamMemberCommand } from "../usecases/commands/remove-team-member.command.js";
import type { UpdateTeamCommand } from "../usecases/commands/update-team.command.js";
import type { GetTeamQuery } from "../usecases/queries/get-team.query.js";
import type { ListTeamCandidatesQuery } from "../usecases/queries/list-team-candidates.query.js";
import type { ListTeamMembersQuery } from "../usecases/queries/list-team-members.query.js";
import type { ListTeamsQuery } from "../usecases/queries/list-teams.query.js";
import { toTeamDto } from "./dto/organization.dto.js";
import { toUserDto, toUserSummaryDto } from "./dto/user.dto.js";

export const teamIdParamsSchema = idParamsSchema("teamId");
export const teamMemberParamsSchema = z.strictObject({
	teamId: IdSchema,
	userId: IdSchema,
});
export {
	ListTeamCandidatesQuerySchema,
	ListTeamsQuerySchema,
	PaginationQuerySchema,
};

export interface TeamsUseCases {
	listTeams: ListTeamsQuery;
	getTeam: GetTeamQuery;
	createTeam: CreateTeamCommand;
	updateTeam: UpdateTeamCommand;
	deleteTeam: DeleteTeamCommand;
	listTeamMembers: ListTeamMembersQuery;
	listTeamCandidates: ListTeamCandidatesQuery;
	addTeamMember: AddTeamMemberCommand;
	removeTeamMember: RemoveTeamMemberCommand;
	changeTeamManager: ChangeTeamManagerCommand;
}

export function createTeamsController(useCases: TeamsUseCases) {
	const actor = (request: Request) => getAuthenticatedUser(request);
	const teamId = (request: Request) =>
		validatedParams(request, teamIdParamsSchema).teamId;

	const list: RequestHandler = async (request, response) => {
		const page = await useCases.listTeams.execute(
			actor(request),
			validatedQuery(request, ListTeamsQuerySchema),
		);
		response.json(mapPage(page, toTeamDto));
	};

	const get: RequestHandler = async (request, response) => {
		const team = await useCases.getTeam.execute(
			actor(request),
			teamId(request),
		);
		response.json(toTeamDto(team));
	};

	const create: RequestHandler = async (request, response) => {
		const team = await useCases.createTeam.execute(
			actor(request),
			request.body as CreateTeamInput,
		);
		response.status(201).json(toTeamDto(team));
	};

	const update: RequestHandler = async (request, response) => {
		const team = await useCases.updateTeam.execute(
			actor(request),
			teamId(request),
			request.body as UpdateTeamInput,
		);
		response.json(toTeamDto(team));
	};

	const remove: RequestHandler = async (request, response) => {
		await useCases.deleteTeam.execute(actor(request), teamId(request));
		response.status(204).end();
	};

	const listMembers: RequestHandler = async (request, response) => {
		const { page, fullProfiles } = await useCases.listTeamMembers.execute(
			actor(request),
			teamId(request),
			validatedQuery(request, PaginationQuerySchema),
		);
		response.json(
			fullProfiles ? mapPage(page, toUserDto) : mapPage(page, toUserSummaryDto),
		);
	};

	const listCandidates: RequestHandler = async (request, response) => {
		const page = await useCases.listTeamCandidates.execute(
			actor(request),
			teamId(request),
			validatedQuery(request, ListTeamCandidatesQuerySchema),
		);
		response.json(mapPage(page, toUserSummaryDto));
	};

	const addMember: RequestHandler = async (request, response) => {
		const user = await useCases.addTeamMember.execute(
			actor(request),
			teamId(request),
			(request.body as AddTeamMemberInput).user_id,
		);
		response.status(201).json(toUserDto(user));
	};

	const removeMember: RequestHandler = async (request, response) => {
		const params = validatedParams(request, teamMemberParamsSchema);
		await useCases.removeTeamMember.execute(
			actor(request),
			params.teamId,
			params.userId,
		);
		response.status(204).end();
	};

	const changeManager: RequestHandler = async (request, response) => {
		const team = await useCases.changeTeamManager.execute(
			actor(request),
			teamId(request),
			(request.body as ChangeTeamManagerInput).id_manager,
		);
		response.json(toTeamDto(team));
	};

	return {
		list,
		get,
		create,
		update,
		remove,
		listMembers,
		listCandidates,
		addMember,
		removeMember,
		changeManager,
	};
}
