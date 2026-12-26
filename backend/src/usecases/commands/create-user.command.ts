/**
 * Command use case: creates an employee account (`POST /api/users`).
 *
 * - A manager creates only employees, in a team he leads; an admin creates
 *   any role in any team (or none).
 * - The account gets a random temporary password (stored hashed) and
 *   `must_change_password = true`; the clear password goes only to the
 *   notifier (KAN-136), after the transaction is committed.
 * - A duplicate email (case-insensitive) is a 409 raised by the unique index.
 * - A failing delivery does not cancel the account: it is audited so the
 *   admin can see it.
 */
import type { CreateUserInput } from "@time-manager/contracts/users";
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import type { UserRecord } from "../../domain/entities/user.js";
import { ForbiddenError } from "../../domain/errors.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { OpaqueTokenGenerator } from "../../domain/services/opaque-token.js";
import type { PasswordHasher } from "../../domain/services/password-hasher.js";
import type { TemporaryPasswordNotifier } from "../../domain/services/temporary-password-notifier.js";
import type { TransactionManager } from "../../domain/transaction.js";
import { inPerimeter, managedTeamIds } from "../services/user-scope.js";

/** Length of the generated temporary password. */
const TEMPORARY_PASSWORD_LENGTH = 16;

export interface CreateUserDependencies {
	users: UserRepository;
	passwords: PasswordHasher;
	opaqueTokens: OpaqueTokenGenerator;
	notifier: TemporaryPasswordNotifier;
	transactions: TransactionManager;
	audit: AuditTrail;
}

export class CreateUserCommand {
	constructor(private readonly deps: CreateUserDependencies) {}

	async execute(actor: Actor, input: CreateUserInput): Promise<UserRecord> {
		const { users, transactions, audit } = this.deps;
		const role = input.role ?? "employee";
		const teamId = input.team_id ?? null;

		if (actor.role !== "admin") {
			if (actor.role !== "manager" || role !== "employee") {
				throw new ForbiddenError("Seul un admin crée ce type de compte");
			}
			if (!inPerimeter(await managedTeamIds(users, actor), teamId)) {
				throw new ForbiddenError("Équipe hors de votre périmètre");
			}
		}

		const temporaryPassword = this.deps.opaqueTokens
			.generate()
			.slice(0, TEMPORARY_PASSWORD_LENGTH);
		const passwordHash = await this.deps.passwords.hash(temporaryPassword);

		const created = await transactions.run(async (transaction) => {
			const user = await users.createRecord(
				{
					first_name: input.first_name,
					last_name: input.last_name,
					email: input.email,
					phone_number: input.phone_number ?? null,
					profile_picture: input.profile_picture ?? null,
					role,
					contract_start_date: input.contract_start_date,
					contract_end_date: input.contract_end_date ?? null,
					team_id: teamId,
				},
				passwordHash,
				{ transaction },
			);
			await audit.record(
				{
					action: AUDIT_ACTIONS.userCreated,
					gravity: "medium",
					message: `Compte ${role} créé`,
					actorUserId: actor.id,
					targetType: "user",
					targetId: user.id,
					...(teamId !== null && {
						changes: { team_id: { from: null, to: teamId } },
					}),
				},
				{ transaction },
			);
			return user;
		});

		try {
			await this.deps.notifier.sendTemporaryPassword({
				userId: created.id,
				email: created.email,
				firstName: created.first_name,
				temporaryPassword,
			});
		} catch {
			await audit.record({
				action: AUDIT_ACTIONS.temporaryPasswordNotificationFailed,
				gravity: "medium",
				message: "Mot de passe temporaire non envoyé",
				actorUserId: actor.id,
				targetType: "user",
				targetId: created.id,
			});
		}
		return created;
	}
}
