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
import type {
	ChangePasswordRequest,
	LoginRequest,
} from "@time-manager/contracts/auth";
import type { RequestHandler, Response } from "express";
import { getAuthenticatedUser } from "../middlewares/authenticate.js";
import type { ChangePasswordCommand } from "../usecases/commands/change-password.command.js";
import type { LoginCommand } from "../usecases/commands/login.command.js";
import type { LogoutCommand } from "../usecases/commands/logout.command.js";
import type { LogoutAllCommand } from "../usecases/commands/logout-all.command.js";
import type { RefreshSessionCommand } from "../usecases/commands/refresh-session.command.js";
import {
	toLoginResponseDto,
	toSessionResponseDto,
	toSessionUserDto,
} from "./dto/session.dto.js";
import {
	clearRefreshCookie,
	type RefreshCookieConfig,
	readRefreshCookie,
	setRefreshCookie,
} from "./refresh-cookie.js";

/** Use cases served by the authentication controller. */
export interface AuthUseCases {
	login: LoginCommand;
	refreshSession: RefreshSessionCommand;
	logout: LogoutCommand;
	logoutAll: LogoutAllCommand;
	changePassword: ChangePasswordCommand;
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
	{
		login: loginCommand,
		refreshSession,
		logout: logoutCommand,
		logoutAll: logoutAllCommand,
		changePassword: changePasswordCommand,
	}: AuthUseCases,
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

	/**
	 * POST /api/auth/refresh: rotates the refresh cookie and returns a new
	 * access token. On failure the cookie is cleared, so a dead token is not
	 * sent again, and the error goes to the error handler (401).
	 */
	const refresh: RequestHandler = async (request, response) => {
		noStore(response);
		let session: Awaited<ReturnType<RefreshSessionCommand["execute"]>>;
		try {
			session = await refreshSession.execute(readRefreshCookie(request));
		} catch (error) {
			clearRefreshCookie(response, cookie);
			throw error;
		}

		setRefreshCookie(
			response,
			session.refreshToken,
			session.refreshTokenExpiresAt,
			cookie,
		);
		response.json(toSessionResponseDto(session));
	};

	/**
	 * POST /api/auth/logout: revokes the session of the refresh cookie and
	 * clears the cookie. Always 204 (idempotent).
	 */
	const logout: RequestHandler = async (request, response) => {
		await logoutCommand.execute(readRefreshCookie(request));
		clearRefreshCookie(response, cookie);
		response.status(204).end();
	};

	/**
	 * POST /api/auth/logout-all (after requireAuth): revokes every session of
	 * the authenticated user and clears the cookie of this one.
	 */
	const logoutAll: RequestHandler = async (request, response) => {
		await logoutAllCommand.execute(getAuthenticatedUser(request));
		clearRefreshCookie(response, cookie);
		response.status(204).end();
	};

	/**
	 * GET /api/auth/me (after requireAuth): the identity requireAuth has just
	 * re-read from the database (AuthenticateAccessTokenQuery), so no other
	 * use case is needed.
	 */
	const me: RequestHandler = (request, response) => {
		noStore(response);
		response.json(toSessionUserDto(getAuthenticatedUser(request)));
	};

	/**
	 * PATCH /api/auth/password (after requireAuth and the body validation):
	 * replaces the password and revokes the other sessions. The refresh
	 * cookie identifies the session to keep; it is left untouched.
	 */
	const changePassword: RequestHandler = async (request, response) => {
		const body = request.body as ChangePasswordRequest;
		await changePasswordCommand.execute({
			user: getAuthenticatedUser(request),
			currentPassword: body.current_password,
			newPassword: body.new_password,
			refreshToken: readRefreshCookie(request),
		});
		response.status(204).end();
	};

	return { login, refresh, logout, logoutAll, me, changePassword };
}
