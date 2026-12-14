/**
 * HTTP controller of the authentication routes.
 *
 * Controllers only translate HTTP to use case calls and back: the request
 * body has already been validated by the route middlewares, and every
 * business rule lives in the use case. Express 5 forwards rejected promises
 * to the error handler, so handlers do not need try/catch.
 */
import type { LoginRequest } from "@time-manager/contracts/auth";
import type { RequestHandler } from "express";
import type { LoginCommand } from "../usecases/commands/login.command.js";

/** Builds the authentication handlers around their use cases. */
export function createAuthController(loginCommand: LoginCommand) {
	/** POST /api/auth/login (and its legacy alias POST /api/login). */
	const login: RequestHandler = async (request, response) => {
		const { email, password } = request.body as LoginRequest;
		const result = await loginCommand.execute({ email, password });
		response.json(result);
	};

	return { login };
}
