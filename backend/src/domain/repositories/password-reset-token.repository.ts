/**
 * Port of the `password_reset_tokens` persistence (KAN-99), implemented in
 * infrastructure/sequelize/repositories.
 *
 * Every write accepts the caller's transaction: a reset (consume the token,
 * store the new password, revoke the sessions, audit) must be atomic.
 */
import type {
	NewPasswordResetToken,
	PasswordTokenPurpose,
	StoredPasswordResetToken,
} from "../entities/password-reset-token.js";
import type { TransactionOptions } from "../transaction.js";

/** Options of a lookup that may lock the row. */
export interface FindPasswordResetTokenOptions extends TransactionOptions {
	/**
	 * Locks the row until the transaction ends (SELECT ... FOR UPDATE), so
	 * two concurrent resets with the same token are serialized and only one
	 * of them consumes it. Requires a transaction.
	 */
	lock?: boolean;
}

export interface PasswordResetTokenRepository {
	/** Finds a token by the hash of its value, whatever its state. */
	findByHash(
		tokenHash: string,
		options?: FindPasswordResetTokenOptions,
	): Promise<StoredPasswordResetToken | null>;

	/** Inserts a token and returns it as stored. */
	create(
		token: NewPasswordResetToken,
		options?: TransactionOptions,
	): Promise<StoredPasswordResetToken>;

	/**
	 * Revokes every still pending token (neither used nor revoked) of a user
	 * for `purpose`: a new reset request, or a completed reset, invalidates
	 * the links sent before. Tokens already used or revoked keep their date.
	 *
	 * @returns The number of tokens revoked by this call.
	 */
	revokePendingForUser(
		userId: number,
		purpose: PasswordTokenPurpose,
		revokedAt: Date,
		options?: TransactionOptions,
	): Promise<number>;

	/** Marks a token as consumed (single use). */
	markUsed(
		id: number,
		usedAt: Date,
		options?: TransactionOptions,
	): Promise<void>;

	/**
	 * Stores the new failed attempt count of a token and, when the limit is
	 * reached, its revocation date (null leaves it usable).
	 */
	recordFailedAttempt(
		id: number,
		failedAttempts: number,
		revokedAt: Date | null,
		options?: TransactionOptions,
	): Promise<void>;
}
