/**
 * Command use case: replaces the manager of a team
 * (`PATCH /api/teams/:teamId/manager`, admin only).
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import type { TeamRecord } from "../../domain/entities/organization.js";
import { NotFoundError } from "../../domain/errors.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { TransactionManager } from "../../domain/transaction.js";
import {
	assertCanLeadTeam,
	loadTeam,
	TEAM_NOT_FOUND,
} from "../services/team-scope.js";

export interface ChangeTeamManagerDependencies {
	teams: TeamRepository;
	users: UserRepository;
	transactions: TransactionManager;
	audit: AuditTrail;
}

export class ChangeTeamManagerCommand {
	constructor(private readonly deps: ChangeTeamManagerDependencies) {}

	async execute(
		actor: Actor,
		teamId: number,
		managerId: number,
	): Promise<TeamRecord> {
		const { teams, users, transactions, audit } = this.deps;
		const current = await loadTeam(teams, teamId);
		await assertCanLeadTeam(users, managerId);

		return transactions.run(async (transaction) => {
			const updated = await teams.updateRecord(
				teamId,
				// Assigning a manager settles any pending proposal.
				{ id_manager: managerId, proposed_manager_id: null },
				{ transaction },
			);
			if (!updated) throw new NotFoundError(TEAM_NOT_FOUND);
			await audit.record(
				{
					action: AUDIT_ACTIONS.teamManagerChanged,
					gravity: "high",
					message: "Manager d’une équipe modifié",
					actorUserId: actor.id,
					targetType: "team",
					targetId: teamId,
					changes: {
						id_manager: { from: current.id_manager, to: managerId },
						...(current.proposed_manager_id !== null && {
							proposed_manager_id: current.proposed_manager_id,
						}),
					},
				},
				{ transaction },
			);
			return updated;
		});
	}
}
