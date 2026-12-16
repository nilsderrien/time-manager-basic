/**
 * Command use case: the authenticated user removes the link to his
 * Microsoft account (KAN-38, `DELETE /api/auth/microsoft/link`).
 *
 * - No link: 404 MICROSOFT_LINK_NOT_FOUND.
 * - The account has no password: Microsoft is its only way to sign in, so
 *   removing the link would lock the user out: 409 LAST_LOGIN_METHOD (he
 *   must first set a password, e.g. through the forgotten password flow).
 * - Otherwise the link is deleted and the action audited, in one
 *   transaction. Open sessions are kept: they were legitimately opened.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import { MICROSOFT_PROVIDER } from "../../domain/entities/microsoft-identity.js";
import type { SessionUser } from "../../domain/entities/user.js";
import { ConflictError, NotFoundError } from "../../domain/errors.js";
import type { OAuthAccountRepository } from "../../domain/repositories/oauth-account.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { TransactionManager } from "../../domain/transaction.js";
import { invalidAccessTokenError } from "../queries/authenticate-access-token.query.js";

/** Collaborators injected into the command. */
export interface UnlinkMicrosoftAccountDependencies {
	users: UserRepository;
	oauthAccounts: OAuthAccountRepository;
	transactions: TransactionManager;
	audit: AuditTrail;
}

export class UnlinkMicrosoftAccountCommand {
	constructor(
		private readonly dependencies: UnlinkMicrosoftAccountDependencies,
	) {}

	/**
	 * Removes the Microsoft link of `user` (from requireAuth).
	 *
	 * @throws NotFoundError MICROSOFT_LINK_NOT_FOUND when there is no link.
	 * @throws ConflictError LAST_LOGIN_METHOD when the user has no password.
	 * @throws UnauthorizedError when the account was deactivated meanwhile.
	 */
	async execute(user: SessionUser): Promise<void> {
		const { users, oauthAccounts, transactions, audit } = this.dependencies;

		const link = await oauthAccounts.findByUser(user.id, MICROSOFT_PROVIDER);
		if (!link) {
			throw new NotFoundError("Aucun compte Microsoft n'est lié", {
				code: "MICROSOFT_LINK_NOT_FOUND",
			});
		}
		const credentials = await users.findActiveCredentialsById(user.id);
		if (!credentials) throw invalidAccessTokenError();
		if (credentials.passwordHash === null) {
			throw new ConflictError(
				"Définissez d'abord un mot de passe : le compte Microsoft est votre seul moyen de connexion",
				{ code: "LAST_LOGIN_METHOD" },
			);
		}

		await transactions.run(async (transaction) => {
			await oauthAccounts.deleteForUser(user.id, MICROSOFT_PROVIDER, {
				transaction,
			});
			await audit.record(
				{
					action: AUDIT_ACTIONS.microsoftUnlinked,
					message: "Compte Microsoft délié",
					actorUserId: user.id,
					targetType: "user",
					targetId: user.id,
					changes: { provider: MICROSOFT_PROVIDER },
				},
				{ transaction },
			);
		});
	}
}
