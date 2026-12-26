/**
 * Command use case: puts a user in a team
 * (`POST /api/teams/:teamId/members`), by its manager or an admin.
 *
 * A manager only adds employees, because membership gives him access to their
 * data. A user belongs to one team at most: 409 when he already has one.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import type { UserRecord } from "../../domain/entities/user.js";
import {
	ConflictError,
	ForbiddenError,
	ValidationError,
} from "../../domain/errors.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { TransactionManager } from "../../domain/transaction.js";
import { loadManagedTeam } from "../services/team-scope.js";

export interface AddTeamMemberDependencies {
	teams: TeamRepository;
	users: UserRepository;
	transactions: TransactionManager;
	audit: AuditTrail;
}

export class AddTeamMemberCommand {
	constructor(private readonly deps: AddTeamMemberDependencies) {}

	async execute(
		actor: Actor,
		teamId: number,
		userId: number,
	): Promise<UserRecord> {
		const { teams, users, transactions, audit } = this.deps;
		await loadManagedTeam(teams, actor, teamId);
		const user = await users.findRecordById(userId);
		if (!user?.is_active) {
			throw new ValidationError("Ce compte n’existe pas ou est désactivé", {
				code: "INVALID_MEMBER",
			});
		}
		if (actor.role !== "admin" && user.role !== "employee") {
			throw new ForbiddenError("Un manager n’ajoute que des employés");
		}

		await transactions.run(async (transaction) => {
			if (!(await teams.addMember(teamId, userId, { transaction }))) {
				throw new ConflictError("Cet utilisateur a déjà une équipe", {
					code: "USER_ALREADY_IN_TEAM",
				});
			}
			await audit.record(
				{
					action: AUDIT_ACTIONS.teamMemberAdded,
					gravity: "medium",
					message: "Membre ajouté à une équipe",
					actorUserId: actor.id,
					targetType: "team",
					targetId: teamId,
					changes: { user_id: userId },
				},
				{ transaction },
			);
		});
		return { ...user, team_id: teamId };
	}
}
