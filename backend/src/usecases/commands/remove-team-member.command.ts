/**
 * Command use case: removes a user from a team
 * (`DELETE /api/teams/:teamId/members/:userId`), by its manager or an admin.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import { NotFoundError } from "../../domain/errors.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { TransactionManager } from "../../domain/transaction.js";
import { loadManagedTeam } from "../services/team-scope.js";

export interface RemoveTeamMemberDependencies {
	teams: TeamRepository;
	transactions: TransactionManager;
	audit: AuditTrail;
}

export class RemoveTeamMemberCommand {
	constructor(private readonly deps: RemoveTeamMemberDependencies) {}

	async execute(actor: Actor, teamId: number, userId: number): Promise<void> {
		const { teams, transactions, audit } = this.deps;
		await loadManagedTeam(teams, actor, teamId);

		await transactions.run(async (transaction) => {
			if (!(await teams.removeMember(teamId, userId, { transaction }))) {
				throw new NotFoundError("Membre introuvable dans cette équipe");
			}
			await audit.record(
				{
					action: AUDIT_ACTIONS.teamMemberRemoved,
					gravity: "medium",
					message: "Membre retiré d’une équipe",
					actorUserId: actor.id,
					targetType: "team",
					targetId: teamId,
					changes: { user_id: userId },
				},
				{ transaction },
			);
		});
	}
}
