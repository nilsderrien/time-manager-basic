/**
 * Command use case: creates a team (`POST /api/teams`, admin only). Its
 * manager does not become a member.
 */
import type { CreateTeamInput } from "@time-manager/contracts/teams";
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import type { TeamRecord } from "../../domain/entities/organization.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { TransactionManager } from "../../domain/transaction.js";
import { assertCanLeadTeam } from "../services/team-scope.js";

export interface CreateTeamDependencies {
	teams: TeamRepository;
	users: UserRepository;
	transactions: TransactionManager;
	audit: AuditTrail;
}

export class CreateTeamCommand {
	constructor(private readonly deps: CreateTeamDependencies) {}

	async execute(actor: Actor, input: CreateTeamInput): Promise<TeamRecord> {
		const { teams, users, transactions, audit } = this.deps;
		await assertCanLeadTeam(users, input.id_manager);

		return transactions.run(async (transaction) => {
			const team = await teams.createRecord(
				{ ...input, description: input.description ?? null },
				{ transaction },
			);
			await audit.record(
				{
					action: AUDIT_ACTIONS.teamCreated,
					gravity: "medium",
					message: "Équipe créée",
					actorUserId: actor.id,
					targetType: "team",
					targetId: team.id,
					changes: { id_manager: { from: null, to: team.id_manager } },
				},
				{ transaction },
			);
			return team;
		});
	}
}
