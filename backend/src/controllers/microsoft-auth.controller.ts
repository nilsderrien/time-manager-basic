/**
 * HTTP controller of the Microsoft sign-in routes (KAN-38).
 *
 * Browser navigations (the public login start and the callback) always end
 * with a 302: to Microsoft, or back to the frontend (FRONTEND_URL) with
 * `?auth_error=<code>` on failure and `?microsoft_linked=1` after a
 * linking. A JSON error body would be shown raw in the browser tab. After a
 * Microsoft login the browser holds the refresh cookie; the frontend then
 * calls POST /api/auth/refresh to get its access token, as on any reload.
 *
 * The linking start is called by the frontend with its bearer token
 * (fetch), so it answers JSON `{ authorization_url }` and the frontend
 * navigates there: a script cannot follow a cross-origin 302 to Microsoft
 * (CORS), and a plain navigation would not carry the bearer token.
 *
 * When the Microsoft sign-in is not configured, every route answers 503
 * OAUTH_NOT_CONFIGURED (see `requireConfigured`).
 */
import type { MicrosoftAuthorizationResponse } from "@time-manager/contracts/auth";
import type { RequestHandler, Response } from "express";
import { logger } from "../config/logger.js";
import { MicrosoftSignInError } from "../domain/entities/microsoft-sign-in-flow.js";
import { AppError } from "../errors/app-error.js";
import { getAuthenticatedUser } from "../middlewares/authenticate.js";
import type { CompleteMicrosoftSignInCommand } from "../usecases/commands/complete-microsoft-sign-in.command.js";
import type { StartMicrosoftSignInCommand } from "../usecases/commands/start-microsoft-sign-in.command.js";
import type { UnlinkMicrosoftAccountCommand } from "../usecases/commands/unlink-microsoft-account.command.js";
import {
	clearMicrosoftFlowCookie,
	readMicrosoftFlowCookie,
	setMicrosoftFlowCookie,
} from "./microsoft-flow-cookie.js";
import {
	type RefreshCookieConfig,
	setRefreshCookie,
} from "./refresh-cookie.js";

/** Use cases of the Microsoft sign-in (null when not configured). */
export interface MicrosoftAuthUseCases {
	startMicrosoftSignIn: StartMicrosoftSignInCommand;
	completeMicrosoftSignIn: CompleteMicrosoftSignInCommand;
	unlinkMicrosoftAccount: UnlinkMicrosoftAccountCommand;
}

/** Settings of the controller. */
export interface MicrosoftAuthControllerSettings {
	/** Where the browser goes back after the callback. */
	frontendUrl: string;
	/** Secure flag shared by the refresh and flow cookies. */
	cookie: RefreshCookieConfig;
}

/** Frontend URL with one query parameter added (path and query kept). */
export function frontendRedirect(
	frontendUrl: string,
	parameter: "auth_error" | "microsoft_linked",
	value: string,
): string {
	const url = new URL(frontendUrl);
	url.searchParams.set(parameter, value);
	return url.href;
}

/** The 503 of every Microsoft route while the sign-in is not configured. */
export function oauthNotConfiguredError(): AppError {
	return new AppError(
		"La connexion Microsoft n'est pas configurée",
		503,
		"OAUTH_NOT_CONFIGURED",
	);
}

/** Forbids any cache from storing a redirect that carries a flow. */
function noStore(response: Response): void {
	response.set("Cache-Control", "no-store");
}

/**
 * Builds the Microsoft handlers.
 *
 * @param useCases The use cases, or null when Microsoft is not configured.
 */
export function createMicrosoftAuthController(
	useCases: MicrosoftAuthUseCases | null,
	{ frontendUrl, cookie }: MicrosoftAuthControllerSettings,
) {
	/** Returns the use cases, or answers 503 when not configured. */
	const configured = (): MicrosoftAuthUseCases => {
		if (!useCases) throw oauthNotConfiguredError();
		return useCases;
	};

	/** First middleware of every Microsoft route: 503 when not configured. */
	const requireConfigured: RequestHandler = (_request, _response, next) => {
		configured();
		next();
	};

	/**
	 * GET /api/auth/microsoft (public): sets the flow cookie and redirects
	 * to Microsoft; back to the frontend if Microsoft cannot be reached.
	 */
	const startLogin: RequestHandler = async (_request, response) => {
		noStore(response);
		try {
			const started = await configured().startMicrosoftSignIn.execute({
				mode: "login",
			});
			setMicrosoftFlowCookie(
				response,
				started.sealedFlow,
				started.expiresAt,
				cookie,
			);
			response.redirect(302, started.authorizationUrl);
		} catch (error) {
			if (!(error instanceof MicrosoftSignInError)) throw error;
			response.redirect(
				302,
				frontendRedirect(frontendUrl, "auth_error", error.code),
			);
		}
	};

	/**
	 * GET /api/auth/microsoft/link (after requireAuth): sets the flow cookie
	 * bound to the current user and returns the URL to navigate to.
	 */
	const startLink: RequestHandler = async (request, response) => {
		noStore(response);
		let started: Awaited<ReturnType<StartMicrosoftSignInCommand["execute"]>>;
		try {
			started = await configured().startMicrosoftSignIn.execute({
				mode: "link",
				user: getAuthenticatedUser(request),
			});
		} catch (error) {
			if (!(error instanceof MicrosoftSignInError)) throw error;
			throw new AppError(
				"Microsoft est injoignable, réessayez plus tard",
				502,
				error.code,
			);
		}
		setMicrosoftFlowCookie(
			response,
			started.sealedFlow,
			started.expiresAt,
			cookie,
		);
		const body: MicrosoftAuthorizationResponse = {
			authorization_url: started.authorizationUrl,
		};
		response.json(body);
	};

	/**
	 * GET /api/auth/microsoft/callback (public): ends the flow and always
	 * redirects to the frontend. The flow cookie is cleared first, whatever
	 * the outcome: a flow is single use.
	 */
	const callback: RequestHandler = async (request, response) => {
		const { completeMicrosoftSignIn } = configured();
		noStore(response);
		const sealedFlow = readMicrosoftFlowCookie(request);
		clearMicrosoftFlowCookie(response, cookie);
		// The raw query string, exactly as Microsoft sent it.
		const params = new URL(request.originalUrl, "http://callback.invalid")
			.searchParams;

		let target: string;
		try {
			const result = await completeMicrosoftSignIn.execute({
				sealedFlow,
				params,
			});
			if (result.mode === "login") {
				// Same session cookie as a password login.
				setRefreshCookie(
					response,
					result.session.refreshToken,
					result.session.refreshTokenExpiresAt,
					cookie,
				);
				target = new URL(frontendUrl).href;
			} else {
				target = frontendRedirect(frontendUrl, "microsoft_linked", "1");
			}
		} catch (error) {
			if (error instanceof MicrosoftSignInError) {
				target = frontendRedirect(frontendUrl, "auth_error", error.code);
			} else {
				// Unexpected (database down...): logged, generic code for the user.
				logger.error(
					{ err: error, requestId: request.id, path: request.path },
					"Microsoft callback failed",
				);
				target = frontendRedirect(frontendUrl, "auth_error", "SERVER_ERROR");
			}
		}
		response.redirect(302, target);
	};

	/**
	 * DELETE /api/auth/microsoft/link (after requireAuth): removes the link.
	 */
	const unlink: RequestHandler = async (request, response) => {
		await configured().unlinkMicrosoftAccount.execute(
			getAuthenticatedUser(request),
		);
		response.status(204).end();
	};

	return { requireConfigured, startLogin, startLink, callback, unlink };
}
