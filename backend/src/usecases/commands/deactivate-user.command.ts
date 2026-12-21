/**
 * Command use case: soft deletion of an account (`DELETE /api/users/:userId`).
 *
 * The account is kept (`is_active = false`) so its time entries and audit
 * history stay intact. Every refresh token of the user is revoked in the
 * same transaction, so he is logged out of all his devices (KAN-40); the
 * access tokens already issued stop working at once because requireAuth
 * re-reads `is_active`. Nobody deactivates himself.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import { ForbiddenError } from "../../domain/errors.js";
import type { RefreshTokenRepository } from "../../domain/repositories/refresh-token.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { Clock } from "../../domain/services/clock.js";
import type { TransactionManager } from "../../domain/transaction.js";
import { loadManagedUser } from "../services/user-scope.js";

export interface DeactivateUserDependencies {
	users: UserRepository;
	refreshTokens: RefreshTokenRepository;
	transactions: TransactionManager;
	clock: Clock;
	audit: AuditTrail;
}

export class DeactivateUserCommand {
	constructor(private readonly deps: DeactivateUserDependencies) {}

	async execute(actor: Actor, id: number): Promise<void> {
		const { users, refreshTokens, transactions, clock, audit } = this.deps;
		const target = await loadManagedUser(users, actor, id);
		if (target.id === actor.id) {
			throw new ForbiddenError("Vous ne pouvez pas désactiver votre compte");
		}

		await transactions.run(async (transaction) => {
			await users.updateRecord(id, { is_active: false }, { transaction });
			const revoked = await refreshTokens.revokeAllForUser(id, clock(), {
				transaction,
			});
			await audit.record(
				{
					action: AUDIT_ACTIONS.userDeactivated,
					gravity: "high",
					message: "Compte désactivé",
					actorUserId: actor.id,
					targetType: "user",
					targetId: id,
					changes: {
						is_active: { from: target.is_active, to: false },
						revoked,
					},
				},
				{ transaction },
			);
		});
	}
}
