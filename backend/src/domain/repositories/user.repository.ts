/**
 * Port (interface) of the users persistence, implemented by the
 * infrastructure layer (see infrastructure/sequelize/repositories).
 *
 * Use cases depend on this interface only, so they can be unit tested with an
 * in-memory fake and never import Sequelize.
 */
import type {
	SessionUser,
	UserCredentials,
	UserSummary,
} from "../entities/user.js";
import type { TransactionOptions } from "../transaction.js";

export interface UserRepository {
	/**
	 * Finds an active account by email, case-insensitively, with its password
	 * hash. Returns null when no active account matches.
	 */
	findActiveCredentialsByEmail(email: string): Promise<UserCredentials | null>;

	/**
	 * Finds the identity of an active account by id. Returns null when the
	 * account does not exist or is deactivated, which is how a deactivation
	 * revokes access immediately (KAN-40).
	 */
	findActiveSessionUserById(id: number): Promise<SessionUser | null>;

	/**
	 * Finds an active account by id, with its password hash (password
	 * change, KAN-39). Returns null when the account does not exist or is
	 * deactivated.
	 */
	findActiveCredentialsById(id: number): Promise<UserCredentials | null>;

	/**
	 * Replaces the password hash of an account and clears its
	 * `must_change_password` flag: the user has just chosen this password
	 * himself, so it is no longer a temporary one (KAN-39).
	 */
	updatePassword(
		id: number,
		passwordHash: string,
		options?: TransactionOptions,
	): Promise<void>;

	/** Lists the active users, ordered by id, without sensitive columns. */
	listActiveSummaries(): Promise<UserSummary[]>;
}
