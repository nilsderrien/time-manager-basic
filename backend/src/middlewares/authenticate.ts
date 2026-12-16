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
 */
import type { Request, RequestHandler } from "express";
import type { SessionUser } from "../domain/entities/user.js";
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

/**
 * Builds the `requireAuth` middleware around its use case. Express 5 forwards
 * the rejected promise of an async middleware to the error handler.
 */
export function createRequireAuth(
	authenticate: AuthenticateAccessTokenQuery,
): RequestHandler {
	return async (request, _response, next) => {
		const token = readBearerToken(request.headers.authorization);
		if (!token) throw invalidAccessTokenError();

		authenticatedUsers.set(request, await authenticate.execute(token));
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
