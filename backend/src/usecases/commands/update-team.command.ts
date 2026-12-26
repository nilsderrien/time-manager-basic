/**
 * Command use case: renames or describes a team (`PATCH /api/teams/:teamId`),
 * by its manager or an admin.
 */
import type { UpdateTeamInput } from "@time-manager/contracts/teams";
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import type { TeamRecord } from "../../domain/entities/organization.js";
import { NotFoundError } from "../../domain/errors.js";
import type {
	TeamRecordPatch,
	TeamRepository,
} from "../../domain/repositories/team.repository.js";
import type { TransactionManager } from "../../domain/transaction.js";
import { loadManagedTeam, TEAM_NOT_FOUND } from "../services/team-scope.js";

export interface UpdateTeamDependencies {
	teams: TeamRepository;
	transactions: TransactionManager;
	audit: AuditTrail;
}

export class UpdateTeamCommand {
	constructor(private readonly deps: UpdateTeamDependencies) {}

	async execute(
		actor: Actor,
		id: number,
		input: UpdateTeamInput,
	): Promise<TeamRecord> {
		const { teams, transactions, audit } = this.deps;
		await loadManagedTeam(teams, actor, id);
		const patch = Object.fromEntries(
			Object.entries(input).filter(([, value]) => value !== undefined),
		) as TeamRecordPatch;

		return transactions.run(async (transaction) => {
			const updated = await teams.updateRecord(id, patch, { transaction });
			if (!updated) throw new NotFoundError(TEAM_NOT_FOUND);
			await audit.record(
				{
					action: AUDIT_ACTIONS.teamUpdated,
					message: "Équipe modifiée",
					actorUserId: actor.id,
					targetType: "team",
					targetId: id,
					changes: { fields: Object.keys(patch) },
				},
				{ transaction },
			);
			return updated;
		});
	}
}
