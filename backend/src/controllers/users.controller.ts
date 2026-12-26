/**
 * HTTP controller of the users resource: thin handlers around the use cases.
 * The current user always comes from the access token, never from the body.
 */
import { idParamsSchema } from "@time-manager/contracts/common";
import {
	type CreateUserInput,
	type DeleteMeInput,
	ListUsersQuerySchema,
	type UpdateMeInput,
	type UpdateUserInput,
} from "@time-manager/contracts/users";
import type { Request, RequestHandler } from "express";
import { mapPage } from "../domain/pagination.js";
import { getAuthenticatedUser } from "../middlewares/authenticate.js";
import {
	validatedParams,
	validatedQuery,
} from "../middlewares/validate-request.js";
import type { ActivateUserCommand } from "../usecases/commands/activate-user.command.js";
import type { CreateUserCommand } from "../usecases/commands/create-user.command.js";
import type { DeactivateUserCommand } from "../usecases/commands/deactivate-user.command.js";
import type { DeleteOwnAccountCommand } from "../usecases/commands/delete-own-account.command.js";
import type { UpdateOwnProfileCommand } from "../usecases/commands/update-own-profile.command.js";
import type { UpdateUserCommand } from "../usecases/commands/update-user.command.js";
import type { GetAccountHandoverQuery } from "../usecases/queries/get-account-handover.query.js";
import type { GetUserQuery } from "../usecases/queries/get-user.query.js";
import type { ListUsersQuery } from "../usecases/queries/list-users.query.js";
import { toUserDto, toUserSummaryDto } from "./dto/user.dto.js";

export const userIdParamsSchema = idParamsSchema("userId");
export { ListUsersQuerySchema };

export interface UsersUseCases {
	listUsers: ListUsersQuery;
	getUser: GetUserQuery;
	createUser: CreateUserCommand;
	updateUser: UpdateUserCommand;
	deactivateUser: DeactivateUserCommand;
	activateUser: ActivateUserCommand;
	updateOwnProfile: UpdateOwnProfileCommand;
	deleteOwnAccount: DeleteOwnAccountCommand;
	getAccountHandover: GetAccountHandoverQuery;
}

export function createUsersController(useCases: UsersUseCases) {
	const actor = (request: Request) => getAuthenticatedUser(request);
	const userId = (request: Request) =>
		validatedParams(request, userIdParamsSchema).userId;

	/** GET /api/users: a page of users in the actor's scope. */
	const list: RequestHandler = async (request, response) => {
		const page = await useCases.listUsers.execute(
			actor(request),
			validatedQuery(request, ListUsersQuerySchema),
		);
		response.json(mapPage(page, toUserDto));
	};

	/** GET /api/users/me. */
	const getMe: RequestHandler = async (request, response) => {
		const me = actor(request);
		response.json(toUserDto(await useCases.getUser.execute(me, me.id)));
	};

	/** PATCH /api/users/me: name and phone number only. */
	const updateMe: RequestHandler = async (request, response) => {
		const user = await useCases.updateOwnProfile.execute(
			actor(request),
			request.body as UpdateMeInput,
		);
		response.json(toUserDto(user));
	};

	/** DELETE /api/users/me: anonymizes the account. */
	const deleteMe: RequestHandler = async (request, response) => {
		await useCases.deleteOwnAccount.execute(
			actor(request),
			request.body as DeleteMeInput,
		);
		response.status(204).end();
	};

	/** GET /api/users/me/handover. */
	const getHandover: RequestHandler = async (request, response) => {
		const { teams, candidates } = await useCases.getAccountHandover.execute(
			actor(request),
		);
		response.json({
			teams: teams.map(({ id, name }) => ({ id, name })),
			candidates: candidates.map(toUserSummaryDto),
		});
	};

	/** GET /api/users/:userId. */
	const get: RequestHandler = async (request, response) => {
		const user = await useCases.getUser.execute(
			actor(request),
			userId(request),
		);
		response.json(toUserDto(user));
	};

	/** POST /api/users. */
	const create: RequestHandler = async (request, response) => {
		const user = await useCases.createUser.execute(
			actor(request),
			request.body as CreateUserInput,
		);
		response.status(201).json(toUserDto(user));
	};

	/** PATCH /api/users/:userId. */
	const update: RequestHandler = async (request, response) => {
		const user = await useCases.updateUser.execute(
			actor(request),
			userId(request),
			request.body as UpdateUserInput,
		);
		response.json(toUserDto(user));
	};

	/** DELETE /api/users/:userId: soft deletion (deactivation). */
	const remove: RequestHandler = async (request, response) => {
		await useCases.deactivateUser.execute(actor(request), userId(request));
		response.status(204).end();
	};

	/** PATCH /api/users/:userId/status: reactivation. */
	const activate: RequestHandler = async (request, response) => {
		const user = await useCases.activateUser.execute(
			actor(request),
			userId(request),
		);
		response.json(toUserDto(user));
	};

	return {
		list,
		get,
		getMe,
		updateMe,
		deleteMe,
		getHandover,
		create,
		update,
		remove,
		activate,
	};
}
