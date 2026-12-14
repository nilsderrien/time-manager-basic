/**
 * Query use case: lists the active users with their non-sensitive columns.
 *
 * Temporary behaviour (public, unpaginated): authentication, the manager
 * scope and pagination arrive in Phases 3 and 4 of the backend plan.
 */
import type { UserSummary } from "../../domain/entities/user.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";

export class ListActiveUsersQuery {
	constructor(private readonly users: UserRepository) {}

	/** Returns the active users ordered by id. */
	execute(): Promise<UserSummary[]> {
		return this.users.listActiveSummaries();
	}
}
