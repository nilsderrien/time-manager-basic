/**
 * Authentication middleware (KAN-37, KAN-40).
 *
 * `createRequireAuth` builds the `requireAuth` middleware: it reads the
 * access token of the `Authorization: Bearer <token>` header, resolves the
 * user through the AuthenticateAccessTokenQuery use case (signature, expiry,
 * then account still active in the database) and attaches that user to the
 * request. Any failure is a generic 401 UNAUTHORIZED.
 *
 * The identity is stored aside in a WeakMap (released with the request), the
 * same pattern as `validatedParams`, rather than on a mutable property of
 * the Express request: handlers read it back with `getAuthenticatedUser`,
 * which is statically typed and fails loudly when a route forgot
 * `requireAuth`.
 *
 * Temporary passwords (KAN-39): while the authenticated user has
 * `must_change_password=true`, `requireAuth` answers 403
 * PASSWORD_CHANGE_REQUIRED. Only the routes built with
 * `allowPasswordChangeRequired` (GET /auth/me, PATCH /auth/password,
 * POST /auth/logout-all) let such a user through; POST /auth/logout does
 * not use requireAuth at all. Enforcing it inside requireAuth makes every
 * new protected route safe by default.
 *
 * The flag is read from the database, not from a JWT claim: requireAuth
 * already re-reads the account on every request (is_active, role), so it
 * costs nothing more, and the flag clears on the very next request after
 * the password change, without waiting for a new access token.
 */
import type { Request, RequestHandler } from "express";
import type { SessionUser } from "../domain/entities/user.js";
import { ForbiddenError } from "../domain/errors.js";
import {
	type AuthenticateAccessTokenQuery,
	invalidAccessTokenError,
} from "../usecases/queries/authenticate-access-token.query.js";

/** Authenticated user of each request, released with the request. */
const authenticatedUsers = new WeakMap<Request, SessionUser>();

/**
 * Extracts the token of an `Authorization: Bearer <token>` header (the scheme
 * is case-insensitive, RFC 7235). Returns null for a missing header, another
 * scheme or an empty token.
 */
export function readBearerToken(header: string | undefined): string | null {
	if (!header) return null;
	const match = /^Bearer[ ]+(\S+)[ ]*$/i.exec(header);
	return match?.[1] ?? null;
}

/** Options of `createRequireAuth`. */
export interface RequireAuthOptions {
	/**
	 * Lets through a user who still has to replace a temporary password.
	 * Only for the routes he needs to do so (see the file comment).
	 */
	allowPasswordChangeRequired?: boolean;
}

/** The 403 answered to a user who must first replace his password. */
export function passwordChangeRequiredError(): ForbiddenError {
	return new ForbiddenError(
		"Vous devez changer votre mot de passe avant de continuer",
		{ code: "PASSWORD_CHANGE_REQUIRED" },
	);
}

/**
 * Builds the `requireAuth` middleware around its use case. Express 5 forwards
 * the rejected promise of an async middleware to the error handler.
 */
export function createRequireAuth(
	authenticate: AuthenticateAccessTokenQuery,
	{ allowPasswordChangeRequired = false }: RequireAuthOptions = {},
): RequestHandler {
	return async (request, _response, next) => {
		const token = readBearerToken(request.headers.authorization);
		if (!token) throw invalidAccessTokenError();

		// Fresh from the database (see AuthenticateAccessTokenQuery).
		const user = await authenticate.execute(token);
		if (user.must_change_password && !allowPasswordChangeRequired) {
			throw passwordChangeRequiredError();
		}
		authenticatedUsers.set(request, user);
		next();
	};
}

/**
 * Returns the user attached by `requireAuth` to this request.
 *
 * @throws Error when the route did not run `requireAuth` first (programming
 *   error, answered with a 500 rather than serving an anonymous request).
 */
export function getAuthenticatedUser(request: Request): SessionUser {
	const user = authenticatedUsers.get(request);
	if (!user) {
		throw new Error("The route did not run requireAuth before this handler");
	}
	return user;
}
