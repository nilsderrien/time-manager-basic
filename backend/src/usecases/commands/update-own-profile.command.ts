/**
 * Command use case: the authenticated user edits his own profile
 * (`PATCH /api/users/me`). Only the fields of UpdateMeSchema are accepted
 * (name and phone number); email, role and team stay under the control of
 * the managers and admins.
 */
import type { UpdateMeInput } from "@time-manager/contracts/users";
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import type { UserRecord } from "../../domain/entities/user.js";
import { NotFoundError } from "../../domain/errors.js";
import type {
	UserRecordPatch,
	UserRepository,
} from "../../domain/repositories/user.repository.js";
import type { TransactionManager } from "../../domain/transaction.js";
import { USER_NOT_FOUND } from "../services/user-scope.js";

export interface UpdateOwnProfileDependencies {
	users: UserRepository;
	transactions: TransactionManager;
	audit: AuditTrail;
}

export class UpdateOwnProfileCommand {
	constructor(private readonly deps: UpdateOwnProfileDependencies) {}

	async execute(actor: Actor, input: UpdateMeInput): Promise<UserRecord> {
		const { users, transactions, audit } = this.deps;
		const patch = Object.fromEntries(
			Object.entries(input).filter(([, value]) => value !== undefined),
		) as UserRecordPatch;

		return transactions.run(async (transaction) => {
			const updated = await users.updateRecord(actor.id, patch, {
				transaction,
			});
			if (!updated) throw new NotFoundError(USER_NOT_FOUND);
			await audit.record(
				{
					action: AUDIT_ACTIONS.userUpdated,
					gravity: "low",
					message: "Profil modifié par l'utilisateur",
					actorUserId: actor.id,
					targetType: "user",
					targetId: actor.id,
					changes: { fields: Object.keys(patch) },
				},
				{ transaction },
			);
			return updated;
		});
	}
}
