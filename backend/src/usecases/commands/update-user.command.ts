/**
 * Command use case: modifies an account (`PATCH /api/users/:userId`).
 *
 * An admin modifies anyone; a manager only the employees of his teams, and
 * cannot move one outside his teams. Only an admin changes a role.
 */
import type { UpdateUserInput } from "@time-manager/contracts/users";
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import { isAnonymized, type UserRecord } from "../../domain/entities/user.js";
import {
	ConflictError,
	ForbiddenError,
	NotFoundError,
} from "../../domain/errors.js";
import type {
	UserRecordPatch,
	UserRepository,
} from "../../domain/repositories/user.repository.js";
import type { TransactionManager } from "../../domain/transaction.js";
import {
	assertCanSetRole,
	inPerimeter,
	loadManagedUser,
	managedTeamIds,
	USER_NOT_FOUND,
} from "../services/user-scope.js";

export interface UpdateUserDependencies {
	users: UserRepository;
	transactions: TransactionManager;
	audit: AuditTrail;
}

export class UpdateUserCommand {
	constructor(private readonly deps: UpdateUserDependencies) {}

	async execute(
		actor: Actor,
		id: number,
		input: UpdateUserInput,
	): Promise<UserRecord> {
		const { users, transactions, audit } = this.deps;
		const current = await loadManagedUser(users, actor, id);

		const roleChanged = input.role !== undefined && input.role !== current.role;
		if (input.role !== undefined) assertCanSetRole(actor);
		if (
			input.team_id !== undefined &&
			!inPerimeter(await managedTeamIds(users, actor), input.team_id)
		) {
			throw new ForbiddenError("Équipe hors de votre périmètre");
		}
		if (input.team_id != null && isAnonymized(current)) {
			throw new ConflictError(
				"Un compte anonymisé ne peut pas rejoindre une équipe",
				{ code: "ACCOUNT_ANONYMIZED" },
			);
		}

		const patch = Object.fromEntries(
			Object.entries(input).filter(([, value]) => value !== undefined),
		) as UserRecordPatch;

		return transactions.run(async (transaction) => {
			const updated = await users.updateRecord(id, patch, { transaction });
			// Deleted between the load and the update: same answer as a miss.
			if (!updated) throw new NotFoundError(USER_NOT_FOUND);
			await audit.record(
				{
					action: roleChanged
						? AUDIT_ACTIONS.userRoleChanged
						: AUDIT_ACTIONS.userUpdated,
					gravity: roleChanged ? "high" : "medium",
					message: roleChanged ? "Rôle modifié" : "Compte modifié",
					actorUserId: actor.id,
					targetType: "user",
					targetId: id,
					changes: {
						fields: Object.keys(patch),
						...(roleChanged && {
							role: { from: current.role, to: updated.role },
						}),
						...(updated.team_id !== current.team_id && {
							team_id: { from: current.team_id, to: updated.team_id },
						}),
					},
				},
				{ transaction },
			);
			return updated;
		});
	}
}
