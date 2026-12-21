/**
 * Scope rules of the users use cases (rights matrix): an admin reaches every
 * account, a manager the accounts of the teams he leads, an employee only
 * himself. Anything outside the scope answers 404, so the existence of an
 * account is never revealed.
 */
import type { Actor } from "../../domain/authorization.js";
import type { UserRecord } from "../../domain/entities/user.js";
import { ForbiddenError, NotFoundError } from "../../domain/errors.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";

export const USER_NOT_FOUND = "Utilisateur introuvable";

/** Teams the actor may act on: null for an admin (all), [] for an employee. */
export async function managedTeamIds(
	users: UserRepository,
	actor: Actor,
): Promise<number[] | null> {
	if (actor.role === "admin") return null;
	if (actor.role === "manager") return users.findLedTeamIds(actor.id);
	return [];
}

/** True when `team_id` belongs to the actor's perimeter. */
export function inPerimeter(
	teamIds: number[] | null,
	teamId: number | null,
): boolean {
	return teamIds === null || (teamId !== null && teamIds.includes(teamId));
}

/**
 * Loads a user the actor may modify: any user for an admin, an employee of
 * his teams for a manager. 404 otherwise (an employee never modifies).
 */
export async function loadManagedUser(
	users: UserRepository,
	actor: Actor,
	id: number,
): Promise<UserRecord> {
	const user = await users.findRecordById(id);
	if (!user) throw new NotFoundError(USER_NOT_FOUND);
	if (actor.role === "admin") return user;
	const teamIds = await managedTeamIds(users, actor);
	if (user.role !== "employee" || !inPerimeter(teamIds, user.team_id)) {
		throw new NotFoundError(USER_NOT_FOUND);
	}
	return user;
}

/** Throws 403 when a non-admin tries to set a role. */
export function assertCanSetRole(actor: Actor): void {
	if (actor.role !== "admin") {
		throw new ForbiddenError("Seul un admin attribue ou modifie les rôles");
	}
}
