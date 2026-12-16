/**
 * Session issuer: builds the token pair of an authenticated session (backend
 * plan D6, KAN-36), shared by the login and the refresh use cases.
 *
 * - the access token is a short-lived JWT (JWT_ACCESS_TTL, 15 min by
 *   default), sent by the client in `Authorization: Bearer`;
 * - the refresh token is an opaque random value (256 bits) that only the
 *   client keeps, in an httpOnly cookie: the database stores its SHA-256
 *   hash, never the value itself.
 *
 * A login starts a new token family; a refresh issues the next token of the
 * presented token's family (rotation, see RefreshSessionCommand).
 */
import type { StoredRefreshToken } from "../../domain/entities/refresh-token.js";
import type { SessionUser } from "../../domain/entities/user.js";
import type { RefreshTokenRepository } from "../../domain/repositories/refresh-token.repository.js";
import type { Clock } from "../../domain/services/clock.js";
import type { OpaqueTokenGenerator } from "../../domain/services/opaque-token.js";
import type { TokenIssuer } from "../../domain/services/token-issuer.js";
import type { TransactionOptions } from "../../domain/transaction.js";

/** Everything the HTTP layer needs to answer a login or a refresh. */
export interface IssuedSession {
	/** Identity of the authenticated user (the `user` of the response). */
	user: SessionUser;
	/** Signed JWT access token. */
	accessToken: string;
	/** Lifetime of the access token, in seconds (`expires_in`). */
	accessTokenExpiresInSeconds: number;
	/** Opaque refresh token, for the cookie only: never stored as is. */
	refreshToken: string;
	/** Expiry of the refresh token, also used as the cookie expiry. */
	refreshTokenExpiresAt: Date;
	/** The stored refresh token row (used to link a rotation). */
	storedRefreshToken: StoredRefreshToken;
}

/** Options of `SessionIssuer.issue`. */
export interface IssueSessionOptions extends TransactionOptions {
	/**
	 * Family of the new refresh token: the presented token's family for a
	 * rotation. A new family is started when omitted (login).
	 */
	familyId?: string;
}

/** Collaborators and settings injected into the session issuer. */
export interface SessionIssuerDependencies {
	tokens: TokenIssuer;
	refreshTokens: RefreshTokenRepository;
	opaqueTokens: OpaqueTokenGenerator;
	clock: Clock;
	/** Lifetime of a refresh token, in seconds (REFRESH_TOKEN_TTL). */
	refreshTokenTtlSeconds: number;
	/** Returns the id of a new token family (a UUID). */
	newFamilyId: () => string;
}

export class SessionIssuer {
	constructor(private readonly dependencies: SessionIssuerDependencies) {}

	/**
	 * Issues an access token and a new refresh token for `user`, storing the
	 * hash of the refresh token (inside `options.transaction` when given).
	 */
	async issue(
		user: SessionUser,
		options: IssueSessionOptions = {},
	): Promise<IssuedSession> {
		const {
			tokens,
			refreshTokens,
			opaqueTokens,
			clock,
			refreshTokenTtlSeconds,
			newFamilyId,
		} = this.dependencies;

		const access = tokens.issueAccessToken({
			userId: user.id,
			role: user.role,
		});
		const refreshToken = opaqueTokens.generate();
		const refreshTokenExpiresAt = new Date(
			clock().getTime() + refreshTokenTtlSeconds * 1000,
		);

		// Only the hash reaches the database: a leaked table cannot be replayed.
		const storedRefreshToken = await refreshTokens.create(
			{
				user_id: user.id,
				token_hash: opaqueTokens.hash(refreshToken),
				family_id: options.familyId ?? newFamilyId(),
				expires_at: refreshTokenExpiresAt,
			},
			options.transaction ? { transaction: options.transaction } : {},
		);

		return {
			user,
			accessToken: access.token,
			accessTokenExpiresInSeconds: access.expiresInSeconds,
			refreshToken,
			refreshTokenExpiresAt,
			storedRefreshToken,
		};
	}
}
