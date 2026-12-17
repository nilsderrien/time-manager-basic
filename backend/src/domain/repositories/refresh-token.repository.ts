/**
 * Port of the `refresh_tokens` persistence, implemented in
 * infrastructure/sequelize/repositories.
 *
 * Every write accepts the caller's transaction: a rotation (read, insert the
 * successor, revoke the presented token) must be atomic.
 */
import type {
	NewRefreshToken,
	StoredRefreshToken,
} from "../entities/refresh-token.js";
import type { TransactionOptions } from "../transaction.js";

/** Options of a lookup that may lock the row. */
export interface FindRefreshTokenOptions extends TransactionOptions {
	/**
	 * Locks the row until the transaction ends (SELECT ... FOR UPDATE), so
	 * two concurrent refreshes of the same token are serialized. Requires a
	 * transaction.
	 */
	lock?: boolean;
}

/** Options of a user wide revocation. */
export interface RevokeAllForUserOptions extends TransactionOptions {
	/**
	 * Family left untouched: the session the user is currently using, kept
	 * alive by a password change while every other device is logged out.
	 */
	exceptFamilyId?: string;
}

export interface RefreshTokenRepository {
	/** Finds a token by the hash of its value, revoked or not. */
	findByHash(
		tokenHash: string,
		options?: FindRefreshTokenOptions,
	): Promise<StoredRefreshToken | null>;

	/** Inserts a token and returns it as stored. */
	create(
		token: NewRefreshToken,
		options?: TransactionOptions,
	): Promise<StoredRefreshToken>;

	/** Revokes a rotated token and records its successor. */
	markRotated(
		id: number,
		replacedById: number,
		revokedAt: Date,
		options?: TransactionOptions,
	): Promise<void>;

	/**
	 * Revokes every still active token of a family (tokens already revoked
	 * keep their original date).
	 *
	 * @returns The number of tokens revoked by this call.
	 */
	revokeFamily(
		familyId: string,
		revokedAt: Date,
		options?: TransactionOptions,
	): Promise<number>;

	/**
	 * Revokes every still active token of a user, whatever its family, except
	 * `options.exceptFamilyId` when given (used by "log out everywhere" and
	 * by a password change).
	 *
	 * TODO(KAN-40): the account deactivation use case (PATCH
	 * /users/:userId/status, DELETE /users/:userId) does not exist yet; it
	 * must call this method when it lands. Until then a deactivated account
	 * already loses access: requireAuth and the refresh both re-read
	 * `is_active` (the refresh also revokes the presented family).
	 *
	 * @returns The number of tokens revoked by this call.
	 */
	revokeAllForUser(
		userId: number,
		revokedAt: Date,
		options?: RevokeAllForUserOptions,
	): Promise<number>;
}
