/**
 * Command use case: reactivates a deactivated account
 * (`PATCH /api/users/:userId/status`). Same scope as the deactivation: an
 * admin reaches anyone, a manager the employees of his teams (404 otherwise).
 * Sessions revoked at deactivation stay revoked: the user logs in again.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import type { UserRecord } from "../../domain/entities/user.js";
import { NotFoundError } from "../../domain/errors.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { TransactionManager } from "../../domain/transaction.js";
import { loadManagedUser, USER_NOT_FOUND } from "../services/user-scope.js";

export interface ActivateUserDependencies {
	users: UserRepository;
	transactions: TransactionManager;
	audit: AuditTrail;
}

export class ActivateUserCommand {
	constructor(private readonly deps: ActivateUserDependencies) {}

	async execute(actor: Actor, id: number): Promise<UserRecord> {
		const { users, transactions, audit } = this.deps;
		const target = await loadManagedUser(users, actor, id);
		if (target.is_active) return target;

		return transactions.run(async (transaction) => {
			const updated = await users.updateRecord(
				id,
				{ is_active: true },
				{ transaction },
			);
			if (!updated) throw new NotFoundError(USER_NOT_FOUND);
			await audit.record(
				{
					action: AUDIT_ACTIONS.userActivated,
					gravity: "high",
					message: "Compte réactivé",
					actorUserId: actor.id,
					targetType: "user",
					targetId: id,
					changes: { is_active: { from: false, to: true } },
				},
				{ transaction },
			);
			return updated;
		});
	}
}
