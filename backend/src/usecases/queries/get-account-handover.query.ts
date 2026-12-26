/**
 * Query use case: what the current user has to hand over before deleting his
 * account (`GET /api/users/me/handover`): the teams he leads and the other
 * active managers who could take them.
 */
import type { Actor } from "../../domain/authorization.js";
import type { TeamRecord } from "../../domain/entities/organization.js";
import type { UserRecord } from "../../domain/entities/user.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";

/** More than any realistic number of teams or managers. */
const ALL = { page: 1, limit: 100 };

export interface GetAccountHandoverDependencies {
	teams: TeamRepository;
	users: UserRepository;
}

export interface AccountHandover {
	teams: TeamRecord[];
	candidates: UserRecord[];
}

export class GetAccountHandoverQuery {
	constructor(private readonly deps: GetAccountHandoverDependencies) {}

	async execute(actor: Actor): Promise<AccountHandover> {
		const led = await this.deps.teams.listRecords(
			{ scopeTeamIds: null, managerId: actor.id },
			ALL,
		);
		if (led.total === 0) return { teams: [], candidates: [] };
		const managers = await this.deps.users.listRecords(
			{ scopeTeamIds: null, role: "manager", isActive: true },
			ALL,
		);
		return {
			teams: led.rows,
			candidates: managers.rows.filter((user) => user.id !== actor.id),
		};
	}
}
