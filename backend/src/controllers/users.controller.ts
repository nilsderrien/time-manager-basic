/**
 * HTTP controller of the users resource: thin handlers around the
 * UsersAdminService, which enforces the rights matrix and the audit.
 */
import { idParamsSchema } from "@time-manager/contracts/common";
import type {
	CreateUserInput,
	UpdateUserInput,
} from "@time-manager/contracts/users";
import type { RequestHandler } from "express";
import { getAuthenticatedUser } from "../middlewares/authenticate.js";
import { validatedParams } from "../middlewares/validate-request.js";
import type { UsersAdminService } from "../usecases/services/users-admin.service.js";
import { toUserDto } from "./dto/user.dto.js";

export const userIdParamsSchema = idParamsSchema("userId");

/** Builds the users handlers around their use cases. */
export function createUsersController(service: UsersAdminService) {
	const actor = (request: Parameters<RequestHandler>[0]) =>
		getAuthenticatedUser(request);
	const userId = (request: Parameters<RequestHandler>[0]) =>
		validatedParams(request, userIdParamsSchema).userId;

	/** GET /api/users: users in the actor's scope (active or not). */
	const list: RequestHandler = async (request, response) => {
		const users = await service.list(actor(request));
		response.json(users.map(toUserDto));
	};

	/** GET /api/users/:userId. */
	const get: RequestHandler = async (request, response) => {
		response.json(
			toUserDto(await service.get(actor(request), userId(request))),
		);
	};

	/** POST /api/users. */
	const create: RequestHandler = async (request, response) => {
		const user = await service.create(
			actor(request),
			request.body as CreateUserInput,
		);
		response.status(201).json(toUserDto(user));
	};

	/** PATCH /api/users/:userId. */
	const update: RequestHandler = async (request, response) => {
		const user = await service.update(
			actor(request),
			userId(request),
			request.body as UpdateUserInput,
		);
		response.json(toUserDto(user));
	};

	/** PATCH /api/users/:userId/status. */
	const setStatus: RequestHandler = async (request, response) => {
		const user = await service.setActive(
			actor(request),
			userId(request),
			(request.body as { is_active: boolean }).is_active,
		);
		response.json(toUserDto(user));
	};

	/** DELETE /api/users/:userId. */
	const remove: RequestHandler = async (request, response) => {
		await service.delete(actor(request), userId(request));
		response.status(204).end();
	};

	return { list, get, create, update, setStatus, remove };
}
