/**
 * Sequelize implementation of the RefreshTokenRepository port.
 *
 * Lookups go through the `withTokenHash` scope (the hash is hidden by the
 * default scope) but only the hash is ever compared, never returned: the
 * mapped StoredRefreshToken has no hash field.
 */
import { Op } from "sequelize";
import type {
	NewRefreshToken,
	StoredRefreshToken,
} from "../../../domain/entities/refresh-token.js";
import type {
	FindRefreshTokenOptions,
	RefreshTokenRepository,
	RevokeAllForUserOptions,
} from "../../../domain/repositories/refresh-token.repository.js";
import type { TransactionOptions } from "../../../domain/transaction.js";
import { RefreshToken } from "../models/index.js";
import { toSequelizeTransaction } from "../transaction-manager.js";

/** Columns read back, never the hash. */
const ATTRIBUTES = [
	"id",
	"user_id",
	"family_id",
	"expires_at",
	"revoked_at",
	"replaced_by_id",
] as const;

/** Maps a model instance to the domain shape. */
function toStoredRefreshToken(token: RefreshToken): StoredRefreshToken {
	return {
		id: token.id,
		user_id: token.user_id,
		family_id: token.family_id,
		expires_at: token.expires_at,
		revoked_at: token.revoked_at ?? null,
		replaced_by_id: token.replaced_by_id ?? null,
	};
}

/** Sequelize options for the caller's transaction (none when omitted). */
function inTransaction({ transaction }: TransactionOptions) {
	const sequelizeTransaction = toSequelizeTransaction(transaction);
	return sequelizeTransaction ? { transaction: sequelizeTransaction } : {};
}

export class SequelizeRefreshTokenRepository implements RefreshTokenRepository {
	/** Looks a token up by its hash, optionally locking the row (FOR UPDATE). */
	async findByHash(
		tokenHash: string,
		options: FindRefreshTokenOptions = {},
	): Promise<StoredRefreshToken | null> {
		const transactionOptions = inTransaction(options);
		const token = await RefreshToken.scope("withTokenHash").findOne({
			attributes: [...ATTRIBUTES],
			where: { token_hash: tokenHash },
			...transactionOptions,
			// FOR UPDATE only makes sense inside a transaction.
			...(options.lock && "transaction" in transactionOptions
				? { lock: true }
				: {}),
		});
		return token ? toStoredRefreshToken(token) : null;
	}

	/** Inserts a token (the caller already hashed it) and maps it back. */
	async create(
		token: NewRefreshToken,
		options: TransactionOptions = {},
	): Promise<StoredRefreshToken> {
		const created = await RefreshToken.create(token, inTransaction(options));
		return toStoredRefreshToken(created);
	}

	/** Revokes a rotated token and links it to its successor, in one UPDATE. */
	async markRotated(
		id: number,
		replacedById: number,
		revokedAt: Date,
		options: TransactionOptions = {},
	): Promise<void> {
		await RefreshToken.update(
			{ revoked_at: revokedAt, replaced_by_id: replacedById },
			{ where: { id }, ...inTransaction(options) },
		);
	}

	/** Revokes the active tokens of a family; returns how many were revoked. */
	async revokeFamily(
		familyId: string,
		revokedAt: Date,
		options: TransactionOptions = {},
	): Promise<number> {
		const [count] = await RefreshToken.update(
			{ revoked_at: revokedAt },
			{
				where: { family_id: familyId, revoked_at: { [Op.is]: null } },
				...inTransaction(options),
			},
		);
		return count;
	}

	/**
	 * Revokes the active tokens of a user, optionally sparing one family;
	 * returns how many were revoked.
	 */
	async revokeAllForUser(
		userId: number,
		revokedAt: Date,
		options: RevokeAllForUserOptions = {},
	): Promise<number> {
		// Same rule as revokeFamily: already revoked tokens keep their date.
		const [count] = await RefreshToken.update(
			{ revoked_at: revokedAt },
			{
				where: {
					user_id: userId,
					revoked_at: { [Op.is]: null },
					// family_id is NOT NULL, so "<>" never drops a row by NULL logic.
					...(options.exceptFamilyId === undefined
						? {}
						: { family_id: { [Op.ne]: options.exceptFamilyId } }),
				},
				...inTransaction(options),
			},
		);
		return count;
	}
}
