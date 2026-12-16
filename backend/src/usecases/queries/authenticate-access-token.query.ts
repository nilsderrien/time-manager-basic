/**
 * Query use case: resolves the user behind an access token (used by the
 * `requireAuth` middleware on every protected request).
 *
 * The token only proves who the caller was when it was issued. The account
 * is read again from the database on every request, so a deactivated or
 * deleted account loses access immediately instead of when its token
 * expires (KAN-40), and the role used for authorization is always the
 * current one, not the one frozen in the token.
 *
 * Every failure (missing, forged or expired token, unknown or inactive
 * account) is the same generic 401, so the answer reveals nothing about the
 * account.
 */
import type { SessionUser } from "../../domain/entities/user.js";
import { UnauthorizedError } from "../../domain/errors.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { AccessTokenVerifier } from "../../domain/services/token-issuer.js";

/** Collaborators injected into the query. */
export interface AuthenticateAccessTokenDependencies {
	tokens: AccessTokenVerifier;
	users: UserRepository;
}

/** The generic error of every authentication failure. */
export function invalidAccessTokenError(): UnauthorizedError {
	return new UnauthorizedError("Authentification requise", {
		code: "UNAUTHORIZED",
	});
}

export class AuthenticateAccessTokenQuery {
	constructor(
		private readonly dependencies: AuthenticateAccessTokenDependencies,
	) {}

	/**
	 * Returns the active user identified by `token`.
	 *
	 * @throws UnauthorizedError UNAUTHORIZED when the token is invalid or
	 *   expired, or when its account no longer exists or is deactivated.
	 */
	async execute(token: string): Promise<SessionUser> {
		const subject = this.dependencies.tokens.verifyAccessToken(token);
		if (!subject) throw invalidAccessTokenError();

		const user = await this.dependencies.users.findActiveSessionUserById(
			subject.userId,
		);
		if (!user) throw invalidAccessTokenError();
		return user;
	}
}
