/**
 * Command use case: deletes an empty team (`DELETE /api/teams/:teamId`, admin
 * only). The database would silently detach the members (ON DELETE SET NULL),
 * hence the 409 while any account, even deactivated, is still in the team.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import { ConflictError, NotFoundError } from "../../domain/errors.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { TransactionManager } from "../../domain/transaction.js";
import { TEAM_NOT_FOUND } from "../services/team-scope.js";

export interface DeleteTeamDependencies {
	teams: TeamRepository;
	transactions: TransactionManager;
	audit: AuditTrail;
}

export class DeleteTeamCommand {
	constructor(private readonly deps: DeleteTeamDependencies) {}

	async execute(actor: Actor, id: number): Promise<void> {
		const { teams, transactions, audit } = this.deps;

		await transactions.run(async (transaction) => {
			if (!(await teams.lockRecord(id, { transaction }))) {
				throw new NotFoundError(TEAM_NOT_FOUND);
			}
			if ((await teams.countMembers(id, { transaction })) > 0) {
				throw new ConflictError("L’équipe a encore des membres", {
					code: "TEAM_NOT_EMPTY",
				});
			}
			await teams.deleteRecord(id, { transaction });
			await audit.record(
				{
					action: AUDIT_ACTIONS.teamDeleted,
					gravity: "high",
					message: "Équipe supprimée",
					actorUserId: actor.id,
					targetType: "team",
					targetId: id,
				},
				{ transaction },
			);
		});
	}
}
