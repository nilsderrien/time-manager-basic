/**
 * Users management use cases (rights matrix, section 2).
 *
 * - admin: everything, except deactivating or deleting himself;
 * - manager: employees of the teams he leads only; cannot change a role,
 *   touch an admin or another manager, nor delete an account;
 * - employee: no access (already refused by the route).
 *
 * A resource outside the actor's scope answers 404 so its existence is not
 * revealed. Every change is audited.
 */
import type {
	CreateUserInput,
	UpdateUserInput,
} from "@time-manager/contracts/users";
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import type { UserRecord } from "../../domain/entities/user.js";
import { ForbiddenError, NotFoundError } from "../../domain/errors.js";
import type {
	UserRecordPatch,
	UserRepository,
} from "../../domain/repositories/user.repository.js";

export class UsersAdminService {
	constructor(
		private readonly users: UserRepository,
		private readonly audit: AuditTrail,
	) {}

	async list(actor: Actor): Promise<UserRecord[]> {
		if (actor.role === "admin") return this.users.listRecords(null);
		this.requireManager(actor);
		const teamIds = await this.users.findLedTeamIds(actor.id);
		if (teamIds.length === 0) return [];
		const members = await this.users.listRecords(teamIds);
		return members.filter((user) => user.role === "employee");
	}

	async get(actor: Actor, id: number): Promise<UserRecord> {
		return this.loadManageable(actor, id);
	}

	async create(actor: Actor, input: CreateUserInput): Promise<UserRecord> {
		const role = input.role ?? "employee";
		if (actor.role !== "admin") {
			this.requireManager(actor);
			if (role !== "employee") {
				throw new ForbiddenError("Seul un admin attribue ce rôle");
			}
			await this.requireLedTeam(actor, input.team_id ?? null);
		}
		const created = await this.users.createRecord({
			first_name: input.first_name,
			last_name: input.last_name,
			email: input.email,
			phone_number: input.phone_number ?? null,
			profile_picture: input.profile_picture ?? null,
			role,
			contract_start_date: input.contract_start_date,
			contract_end_date: input.contract_end_date ?? null,
			team_id: input.team_id ?? null,
		});
		await this.audit.record({
			action: AUDIT_ACTIONS.userCreated,
			gravity: "medium",
			message: `Compte créé (${created.role})`,
			actorUserId: actor.id,
			targetType: "user",
			targetId: created.id,
		});
		return created;
	}

	async update(
		actor: Actor,
		id: number,
		input: UpdateUserInput,
	): Promise<UserRecord> {
		const current = await this.loadManageable(actor, id);
		if (actor.role !== "admin") {
			if (input.role !== undefined && input.role !== current.role) {
				throw new ForbiddenError("Seul un admin modifie les rôles");
			}
			if (input.team_id !== undefined) {
				await this.requireLedTeam(actor, input.team_id);
			}
		}
		const { role, ...fields } = input;
		const updated = await this.users.updateRecord(id, {
			...stripUndefined(fields),
			...(role === undefined ? {} : { role }),
		});
		if (!updated) throw new NotFoundError("Utilisateur introuvable");
		await this.audit.record({
			action:
				role !== undefined && role !== current.role
					? AUDIT_ACTIONS.userRoleChanged
					: AUDIT_ACTIONS.userUpdated,
			gravity: role !== undefined && role !== current.role ? "high" : "medium",
			message: "Compte modifié",
			actorUserId: actor.id,
			targetType: "user",
			targetId: id,
			changes: {
				fields: Object.keys(input),
				role: { from: current.role, to: updated.role },
			},
		});
		return updated;
	}

	async setActive(
		actor: Actor,
		id: number,
		isActive: boolean,
	): Promise<UserRecord> {
		const current = await this.loadManageable(actor, id);
		if (!isActive && actor.id === id) {
			throw new ForbiddenError("Vous ne pouvez pas désactiver votre compte");
		}
		const updated = await this.users.updateRecord(id, { is_active: isActive });
		if (!updated) throw new NotFoundError("Utilisateur introuvable");
		await this.audit.record({
			action: isActive
				? AUDIT_ACTIONS.userActivated
				: AUDIT_ACTIONS.userDeactivated,
			gravity: "high",
			message: isActive ? "Compte réactivé" : "Compte désactivé",
			actorUserId: actor.id,
			targetType: "user",
			targetId: current.id,
		});
		return updated;
	}

	async delete(actor: Actor, id: number): Promise<void> {
		if (actor.role !== "admin") {
			throw new ForbiddenError("Seul un admin supprime un compte");
		}
		if (actor.id === id) {
			throw new ForbiddenError("Vous ne pouvez pas supprimer votre compte");
		}
		if (!(await this.users.deleteRecord(id))) {
			throw new NotFoundError("Utilisateur introuvable");
		}
		await this.audit.record({
			action: AUDIT_ACTIONS.userDeleted,
			gravity: "high",
			message: "Compte supprimé",
			actorUserId: actor.id,
			targetType: "user",
			targetId: id,
		});
	}

	/** Loads a user the actor may manage, 404 otherwise. */
	private async loadManageable(actor: Actor, id: number): Promise<UserRecord> {
		const user = await this.users.findRecordById(id);
		if (!user) throw new NotFoundError("Utilisateur introuvable");
		if (actor.role === "admin") return user;
		this.requireManager(actor);
		const teamIds = await this.users.findLedTeamIds(actor.id);
		const inScope =
			user.role === "employee" &&
			user.team_id !== null &&
			teamIds.includes(user.team_id);
		if (!inScope) throw new NotFoundError("Utilisateur introuvable");
		return user;
	}

	private requireManager(actor: Actor): void {
		if (actor.role !== "manager") throw new ForbiddenError("Accès refusé");
	}

	private async requireLedTeam(
		actor: Actor,
		teamId: number | null,
	): Promise<void> {
		const teamIds = await this.users.findLedTeamIds(actor.id);
		if (teamId === null || !teamIds.includes(teamId)) {
			throw new ForbiddenError("Équipe hors de votre périmètre");
		}
	}
}

/** Drops the absent fields so they are not written as undefined. */
function stripUndefined(value: object): UserRecordPatch {
	return Object.fromEntries(
		Object.entries(value).filter(([, v]) => v !== undefined),
	) as UserRecordPatch;
}
