/**
 * Command use case: the authenticated user deletes his own account
 * (`DELETE /api/users/me`), GDPR style.
 *
 * The row is anonymized, not removed: the time entries, leaves and
 * justifications that point to it must be kept (legal obligation). In one
 * transaction the personal data is erased, the Microsoft links are deleted,
 * every refresh token is revoked and the account is deactivated (the access
 * tokens already issued stop working at once because requireAuth re-reads
 * `is_active`). The last active admin cannot leave: 409 LAST_ADMIN.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import { ConflictError } from "../../domain/errors.js";
import type { OAuthAccountRepository } from "../../domain/repositories/oauth-account.repository.js";
import type { RefreshTokenRepository } from "../../domain/repositories/refresh-token.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { Clock } from "../../domain/services/clock.js";
import type { TransactionManager } from "../../domain/transaction.js";

export interface DeleteOwnAccountDependencies {
	users: UserRepository;
	oauthAccounts: OAuthAccountRepository;
	refreshTokens: RefreshTokenRepository;
	transactions: TransactionManager;
	clock: Clock;
	audit: AuditTrail;
}

export class DeleteOwnAccountCommand {
	constructor(private readonly deps: DeleteOwnAccountDependencies) {}

	/** @throws ConflictError LAST_ADMIN when he is the last active admin. */
	async execute(actor: Actor): Promise<void> {
		const { users, oauthAccounts, refreshTokens, transactions, clock, audit } =
			this.deps;

		await transactions.run(async (transaction) => {
			if (actor.role === "admin") {
				const adminIds = await users.lockActiveAdminIds({ transaction });
				if (adminIds.every((id) => id === actor.id)) {
					throw new ConflictError(
						"Vous êtes le dernier administrateur actif : désignez-en un autre avant de supprimer votre compte",
						{ code: "LAST_ADMIN" },
					);
				}
			}

			await users.anonymizeRecord(actor.id, { transaction });
			const unlinked = await oauthAccounts.deleteAllForUser(actor.id, {
				transaction,
			});
			const revoked = await refreshTokens.revokeAllForUser(actor.id, clock(), {
				transaction,
			});
			await audit.record(
				{
					action: AUDIT_ACTIONS.userSelfDeleted,
					gravity: "high",
					message: "Compte supprimé (anonymisé) par l'utilisateur",
					actorUserId: actor.id,
					targetType: "user",
					targetId: actor.id,
					changes: { is_active: { from: true, to: false }, unlinked, revoked },
				},
				{ transaction },
			);
		});
	}
}
