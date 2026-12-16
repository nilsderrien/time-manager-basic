/**
 * HTTP controller of the authentication and session routes.
 *
 * Controllers only translate HTTP to use case calls and back: the request
 * body has already been validated by the route middlewares, and every
 * business rule lives in the use cases. Express 5 forwards rejected promises
 * to the error handler, so handlers do not need try/catch.
 *
 * Session responses carry `Cache-Control: no-store` (RFC 6749, 5.1) so no
 * cache keeps a token, and the refresh token only travels in its cookie
 * (see refresh-cookie.ts).
 */
import type { LoginRequest } from "@time-manager/contracts/auth";
import type { RequestHandler, Response } from "express";
import type { LoginCommand } from "../usecases/commands/login.command.js";
import { toLoginResponseDto } from "./dto/session.dto.js";
import {
	type RefreshCookieConfig,
	setRefreshCookie,
} from "./refresh-cookie.js";

/** Use cases served by the authentication controller. */
export interface AuthUseCases {
	login: LoginCommand;
}

/** Forbids any cache from storing a response that contains a token. */
function noStore(response: Response): void {
	response.set("Cache-Control", "no-store");
}

/**
 * Builds the authentication handlers around their use cases.
 *
 * @param cookie Settings of the refresh token cookie (Secure flag).
 */
export function createAuthController(
	{ login: loginCommand }: AuthUseCases,
	cookie: RefreshCookieConfig,
) {
	/**
	 * POST /api/auth/login (and its legacy alias POST /api/login): returns
	 * the access token and the identity, and sets the refresh cookie.
	 */
	const login: RequestHandler = async (request, response) => {
		const { email, password } = request.body as LoginRequest;
		const session = await loginCommand.execute({ email, password });

		setRefreshCookie(
			response,
			session.refreshToken,
			session.refreshTokenExpiresAt,
			cookie,
		);
		noStore(response);
		response.json(toLoginResponseDto(session));
	};

	return { login };
}
