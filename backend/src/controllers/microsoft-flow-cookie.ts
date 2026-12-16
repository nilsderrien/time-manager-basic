/**
 * The Microsoft sign-in flow cookie (KAN-38): how it is written, cleared
 * and read back. Its value is the sealed flow (AES-256-GCM, see
 * StartMicrosoftSignInCommand), opaque to the browser.
 *
 * Attributes:
 * - `HttpOnly`: unreadable by scripts;
 * - `SameSite=Lax`, not Strict: the callback is a top-level navigation
 *   coming from login.microsoftonline.com, a cross-site redirect for which
 *   a Strict cookie would not be sent. Lax cookies are sent on top-level
 *   GET navigations only, which is exactly the callback;
 * - `Path=/api/auth/microsoft`: only the Microsoft routes receive it;
 * - `Secure` like the refresh cookie (REFRESH_COOKIE_SECURE);
 * - expires with the flow (10 minutes), and is cleared by the callback
 *   whatever its outcome, so a flow is single use.
 */
import type { CookieOptions, Request, Response } from "express";
import type { RefreshCookieConfig } from "./refresh-cookie.js";
import { readCookie } from "./refresh-cookie.js";

/** Name of the flow cookie. */
export const MICROSOFT_FLOW_COOKIE_NAME = "microsoft_oauth_flow";

/** Only the Microsoft routes receive the cookie. */
export const MICROSOFT_FLOW_COOKIE_PATH = "/api/auth/microsoft";

/** Attributes shared by the writing and the clearing of the cookie. */
function baseOptions(config: RefreshCookieConfig): CookieOptions {
	return {
		httpOnly: true,
		sameSite: "lax",
		path: MICROSOFT_FLOW_COOKIE_PATH,
		secure: config.secure,
	};
}

/** Sets the flow cookie, expiring with the flow. */
export function setMicrosoftFlowCookie(
	response: Response,
	sealedFlow: string,
	expiresAt: Date,
	config: RefreshCookieConfig,
): void {
	response.cookie(MICROSOFT_FLOW_COOKIE_NAME, sealedFlow, {
		...baseOptions(config),
		expires: expiresAt,
	});
}

/** Asks the browser to delete the flow cookie (same attributes). */
export function clearMicrosoftFlowCookie(
	response: Response,
	config: RefreshCookieConfig,
): void {
	response.clearCookie(MICROSOFT_FLOW_COOKIE_NAME, baseOptions(config));
}

/** Returns the sealed flow sent by the browser, or null. */
export function readMicrosoftFlowCookie(request: Request): string | null {
	return readCookie(request.headers.cookie, MICROSOFT_FLOW_COOKIE_NAME);
}
