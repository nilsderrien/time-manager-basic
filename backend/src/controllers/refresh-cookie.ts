/**
 * The refresh token cookie (backend plan D6): how it is written, cleared and
 * read back.
 *
 * Attributes: `HttpOnly` (unreadable by scripts, so an XSS cannot steal it),
 * `SameSite=Strict` (never sent by a cross-site request, which blocks CSRF on
 * the refresh and logout routes), `Path=/api/auth` (only sent to the session
 * routes, not to every API call) and `Secure` when configured (production,
 * see REFRESH_COOKIE_SECURE in config/auth.ts).
 *
 * The cookie is read with a small parser of the `Cookie` header instead of
 * the cookie-parser dependency: one named cookie is all the API needs.
 */
import type { CookieOptions, Request, Response } from "express";

/** Name of the refresh token cookie. */
export const REFRESH_COOKIE_NAME = "refresh_token";

/** Only the session routes receive the cookie. */
export const REFRESH_COOKIE_PATH = "/api/auth";

/** Environment-dependent settings of the cookie. */
export interface RefreshCookieConfig {
	/** Adds the `Secure` attribute (HTTPS only). */
	secure: boolean;
}

/** Attributes shared by the writing and the clearing of the cookie. */
function baseOptions(config: RefreshCookieConfig): CookieOptions {
	return {
		httpOnly: true,
		sameSite: "strict",
		path: REFRESH_COOKIE_PATH,
		secure: config.secure,
	};
}

/**
 * Sets the refresh token cookie, expiring with the token itself.
 */
export function setRefreshCookie(
	response: Response,
	token: string,
	expiresAt: Date,
	config: RefreshCookieConfig,
): void {
	response.cookie(REFRESH_COOKIE_NAME, token, {
		...baseOptions(config),
		expires: expiresAt,
	});
}

/**
 * Asks the browser to delete the refresh token cookie. The attributes must
 * match the ones it was set with, or the browser keeps the cookie.
 */
export function clearRefreshCookie(
	response: Response,
	config: RefreshCookieConfig,
): void {
	response.clearCookie(REFRESH_COOKIE_NAME, baseOptions(config));
}

/**
 * Returns the value of a named cookie in a `Cookie` request header, or null
 * when the header is missing, has no such cookie or the value is empty or
 * malformed. Exported for the tests.
 */
export function readCookie(
	header: string | undefined,
	name: string,
): string | null {
	if (!header) return null;
	// "a=1; refresh_token=xyz": pairs separated by ";", value after the first "=".
	for (const pair of header.split(";")) {
		const separator = pair.indexOf("=");
		if (separator === -1) continue;
		if (pair.slice(0, separator).trim() !== name) continue;

		let value = pair.slice(separator + 1).trim();
		// A value may be sent between double quotes (RFC 6265).
		if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
			value = value.slice(1, -1);
		}
		try {
			// Express URI-encodes the values it writes (res.cookie).
			const decoded = decodeURIComponent(value);
			return decoded.length > 0 ? decoded : null;
		} catch {
			return null;
		}
	}
	return null;
}

/** Returns the refresh token sent by the browser, or null. */
export function readRefreshCookie(request: Request): string | null {
	return readCookie(request.headers.cookie, REFRESH_COOKIE_NAME);
}
