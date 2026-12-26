/**
 * Scope rules of the teams use cases: an admin reaches every team, a manager
 * reads every team but modifies only those he leads, an employee only reads
 * his own. Anything outside the scope answers 404.
 */
import { type Actor, canManageTeam } from "../../domain/authorization.js";
import type { TeamRecord } from "../../domain/entities/organization.js";
import { NotFoundError, ValidationError } from "../../domain/errors.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";

export const TEAM_NOT_FOUND = "Équipe introuvable";

export async function loadTeam(
	teams: TeamRepository,
	id: number,
): Promise<TeamRecord> {
	const team = await teams.findRecordById(id);
	if (!team) throw new NotFoundError(TEAM_NOT_FOUND);
	return team;
}

/** Loads a team the actor may modify: 404 unless he is admin or leads it. */
export async function loadManagedTeam(
	teams: TeamRepository,
	actor: Actor,
	id: number,
): Promise<TeamRecord> {
	const team = await loadTeam(teams, id);
	if (!canManageTeam(actor, team)) throw new NotFoundError(TEAM_NOT_FOUND);
	return team;
}

/** A team is led by an active account with the manager role. */
export async function assertCanLeadTeam(
	users: UserRepository,
	userId: number,
): Promise<void> {
	const user = await users.findRecordById(userId);
	if (!user?.is_active || user.role !== "manager") {
		throw new ValidationError(
			"Le responsable doit être un compte actif avec le rôle manager",
			{ code: "INVALID_MANAGER" },
		);
	}
}
