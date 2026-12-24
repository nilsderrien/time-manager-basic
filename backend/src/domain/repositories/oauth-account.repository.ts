/**
 * Port of the `oauth_accounts` persistence (KAN-38), implemented in
 * infrastructure/sequelize/repositories.
 *
 * The table has a unique index on (provider, provider_user_id): one
 * external identity belongs to at most one user. The "one Microsoft account
 * per user" rule is enforced by the use cases.
 */
import type {
	NewOAuthAccountLink,
	OAuthAccountLink,
} from "../entities/oauth-account.js";
import type { TransactionOptions } from "../transaction.js";

export interface OAuthAccountRepository {
	/** Finds the link of an external identity, whoever owns it. */
	findByProviderUserId(
		provider: string,
		providerUserId: string,
		options?: TransactionOptions,
	): Promise<OAuthAccountLink | null>;

	/** Finds the link of `userId` for `provider` (the oldest one if several). */
	findByUser(
		userId: number,
		provider: string,
		options?: TransactionOptions,
	): Promise<OAuthAccountLink | null>;

	/**
	 * Inserts a link. Returns null, without throwing, when the external
	 * identity is already linked (unique index violation, e.g. a concurrent
	 * request linked it first).
	 */
	create(
		link: NewOAuthAccountLink,
		options?: TransactionOptions,
	): Promise<OAuthAccountLink | null>;

	/**
	 * Deletes every link of `userId`, whatever the provider.
	 *
	 * @returns The number of links deleted.
	 */
	deleteAllForUser(
		userId: number,
		options?: TransactionOptions,
	): Promise<number>;

	/**
	 * Deletes every link of `userId` for `provider`.
	 *
	 * @returns The number of links deleted.
	 */
	deleteForUser(
		userId: number,
		provider: string,
		options?: TransactionOptions,
	): Promise<number>;
}
