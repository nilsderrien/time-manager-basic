/**
 * Port (interface) of the users persistence, implemented by the
 * infrastructure layer (see infrastructure/sequelize/repositories).
 *
 * Use cases depend on this interface only, so they can be unit tested with an
 * in-memory fake and never import Sequelize.
 */
import type { UserCredentials, UserSummary } from "../entities/user.js";

export interface UserRepository {
	/**
	 * Finds an active account by email, case-insensitively, with its password
	 * hash. Returns null when no active account matches.
	 */
	findActiveCredentialsByEmail(email: string): Promise<UserCredentials | null>;

	/** Lists the active users, ordered by id, without sensitive columns. */
	listActiveSummaries(): Promise<UserSummary[]>;
}
