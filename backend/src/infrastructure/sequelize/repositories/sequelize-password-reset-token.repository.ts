/**
 * Sequelize implementation of the PasswordResetTokenRepository port
 * (KAN-99).
 *
 * Lookups go through the `withTokenHash` scope (the hash is hidden by the
 * default scope) but only the hash is ever compared, never returned: the
 * mapped StoredPasswordResetToken has no hash field.
 */
import { Op } from "sequelize";
import type {
	NewPasswordResetToken,
	PasswordTokenPurpose,
	StoredPasswordResetToken,
} from "../../../domain/entities/password-reset-token.js";
import type {
	FindPasswordResetTokenOptions,
	PasswordResetTokenRepository,
} from "../../../domain/repositories/password-reset-token.repository.js";
import type { TransactionOptions } from "../../../domain/transaction.js";
import { PasswordResetToken } from "../models/index.js";
import { toSequelizeTransaction } from "../transaction-manager.js";

/** Columns read back, never the hash. */
const ATTRIBUTES = [
	"id",
	"user_id",
	"purpose",
	"expires_at",
	"used_at",
	"revoked_at",
	"failed_attempts",
] as const;

/** Maps a model instance to the domain shape. */
function toStoredToken(token: PasswordResetToken): StoredPasswordResetToken {
	return {
		id: token.id,
		user_id: token.user_id,
		purpose: token.purpose,
		expires_at: token.expires_at,
		used_at: token.used_at ?? null,
		revoked_at: token.revoked_at ?? null,
		failed_attempts: token.failed_attempts,
	};
}

/** Sequelize options for the caller's transaction (none when omitted). */
function inTransaction({ transaction }: TransactionOptions) {
	const sequelizeTransaction = toSequelizeTransaction(transaction);
	return sequelizeTransaction ? { transaction: sequelizeTransaction } : {};
}

export class SequelizePasswordResetTokenRepository
	implements PasswordResetTokenRepository
{
	/** Looks a token up by its hash, optionally locking the row (FOR UPDATE). */
	async findByHash(
		tokenHash: string,
		options: FindPasswordResetTokenOptions = {},
	): Promise<StoredPasswordResetToken | null> {
		const transactionOptions = inTransaction(options);
		const token = await PasswordResetToken.scope("withTokenHash").findOne({
			attributes: [...ATTRIBUTES],
			where: { token_hash: tokenHash },
			...transactionOptions,
			// FOR UPDATE only makes sense inside a transaction.
			...(options.lock && "transaction" in transactionOptions
				? { lock: true }
				: {}),
		});
		return token ? toStoredToken(token) : null;
	}

	/** Inserts a token (the caller already hashed it) and maps it back. */
	async create(
		token: NewPasswordResetToken,
		options: TransactionOptions = {},
	): Promise<StoredPasswordResetToken> {
		const created = await PasswordResetToken.create(
			token,
			inTransaction(options),
		);
		return toStoredToken(created);
	}

	/**
	 * Revokes the pending (unused, unrevoked) tokens of a user for one
	 * purpose; returns how many were revoked.
	 */
	async revokePendingForUser(
		userId: number,
		purpose: PasswordTokenPurpose,
		revokedAt: Date,
		options: TransactionOptions = {},
	): Promise<number> {
		const [count] = await PasswordResetToken.update(
			{ revoked_at: revokedAt },
			{
				where: {
					user_id: userId,
					purpose,
					used_at: { [Op.is]: null },
					revoked_at: { [Op.is]: null },
				},
				...inTransaction(options),
			},
		);
		return count;
	}

	/** Records the consumption date of a token. */
	async markUsed(
		id: number,
		usedAt: Date,
		options: TransactionOptions = {},
	): Promise<void> {
		await PasswordResetToken.update(
			{ used_at: usedAt },
			{ where: { id }, ...inTransaction(options) },
		);
	}

	/**
	 * Stores the failed attempt count and, when given, the revocation date.
	 * The caller computes the new values on the row it locked, so this is a
	 * plain UPDATE (no read-modify-write race inside the transaction).
	 */
	async recordFailedAttempt(
		id: number,
		failedAttempts: number,
		revokedAt: Date | null,
		options: TransactionOptions = {},
	): Promise<void> {
		await PasswordResetToken.update(
			{
				failed_attempts: failedAttempts,
				// Never clear an existing revocation: only set one.
				...(revokedAt === null ? {} : { revoked_at: revokedAt }),
			},
			{ where: { id }, ...inTransaction(options) },
		);
	}
}
