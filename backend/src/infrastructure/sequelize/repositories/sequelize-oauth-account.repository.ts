/**
 * Sequelize implementation of the OAuthAccountRepository port (KAN-38).
 *
 * Every query goes through the ORM with explicit columns. A duplicate
 * external identity (unique index oauth_accounts_provider_provider_user_id_key)
 * is reported as `null` by `create`; the insert then runs in a savepoint
 * when the caller gave a transaction, so the failed statement does not
 * abort the caller's PostgreSQL transaction.
 */
import { UniqueConstraintError } from "sequelize";
import type {
	NewOAuthAccountLink,
	OAuthAccountLink,
} from "../../../domain/entities/oauth-account.js";
import type { OAuthAccountRepository } from "../../../domain/repositories/oauth-account.repository.js";
import type { TransactionOptions } from "../../../domain/transaction.js";
import { OAuthAccount } from "../models/index.js";
import { sequelize } from "../sequelize.js";
import { toSequelizeTransaction } from "../transaction-manager.js";

/** Columns read back (the table holds no secret, but stay explicit). */
const ATTRIBUTES = [
	"id",
	"user_id",
	"provider",
	"provider_user_id",
	"created_at",
] as const;

/** Maps a model instance to the domain shape. */
function toLink(account: OAuthAccount): OAuthAccountLink {
	return {
		id: account.id,
		user_id: account.user_id,
		provider: account.provider,
		provider_user_id: account.provider_user_id,
		created_at: account.created_at,
	};
}

/** Sequelize options for the caller's transaction (none when omitted). */
function inTransaction({ transaction }: TransactionOptions) {
	const sequelizeTransaction = toSequelizeTransaction(transaction);
	return sequelizeTransaction ? { transaction: sequelizeTransaction } : {};
}

export class SequelizeOAuthAccountRepository implements OAuthAccountRepository {
	/** Looks a link up by its external identity. */
	async findByProviderUserId(
		provider: string,
		providerUserId: string,
		options: TransactionOptions = {},
	): Promise<OAuthAccountLink | null> {
		const account = await OAuthAccount.findOne({
			attributes: [...ATTRIBUTES],
			where: { provider, provider_user_id: providerUserId },
			...inTransaction(options),
		});
		return account ? toLink(account) : null;
	}

	/** Looks the (oldest) link of a user for one provider up. */
	async findByUser(
		userId: number,
		provider: string,
		options: TransactionOptions = {},
	): Promise<OAuthAccountLink | null> {
		const account = await OAuthAccount.findOne({
			attributes: [...ATTRIBUTES],
			where: { user_id: userId, provider },
			order: [["id", "ASC"]],
			...inTransaction(options),
		});
		return account ? toLink(account) : null;
	}

	/** Inserts a link; null when the external identity is already linked. */
	async create(
		link: NewOAuthAccountLink,
		options: TransactionOptions = {},
	): Promise<OAuthAccountLink | null> {
		const parent = toSequelizeTransaction(options.transaction);
		try {
			// With a parent transaction, Sequelize opens a SAVEPOINT: a unique
			// violation only rolls the savepoint back, not the caller's work.
			const created = parent
				? await sequelize.transaction({ transaction: parent }, (transaction) =>
						OAuthAccount.create(link, { transaction }),
					)
				: await OAuthAccount.create(link);
			return toLink(created);
		} catch (error) {
			if (error instanceof UniqueConstraintError) return null;
			throw error;
		}
	}

	/** Deletes the links of a user for one provider; returns their count. */
	async deleteAllForUser(
		userId: number,
		options: TransactionOptions = {},
	): Promise<number> {
		return OAuthAccount.destroy({
			where: { user_id: userId },
			...inTransaction(options),
		});
	}

	async deleteForUser(
		userId: number,
		provider: string,
		options: TransactionOptions = {},
	): Promise<number> {
		return OAuthAccount.destroy({
			where: { user_id: userId, provider },
			...inTransaction(options),
		});
	}
}
