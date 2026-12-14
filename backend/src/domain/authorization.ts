/**
 * Authorization policies shared by the use cases (backend plan D4 and the
 * rights matrix, section 2):
 *
 * - admin: global access;
 * - manager: limited to the teams he leads (`teams.id_manager`);
 * - employee: only his own data.
 *
 * These are pure functions over data the use case has already loaded, so
 * they stay independent from Express and Sequelize. The role check of a
 * route is done earlier by the `requireRole` middleware; these helpers
 * answer the finer "is this resource in the actor's scope" question.
 *
 * TODO(Phase 4/5): the scoped listings (users of the manager's teams,
 * filters by team) need a repository method returning the ids of the teams
 * a manager leads; it arrives with the users and teams use cases.
 */
import type { UserRole } from "./entities/user.js";

/** The authenticated user, as seen by the policies. */
export interface Actor {
	id: number;
	role: UserRole;
}

/** The part of a team the scope policies need. */
export interface TeamScope {
	/** Manager of the team, null when the team has none. */
	id_manager: number | null;
}

/**
 * True when `actor` may manage `team`: always for an admin, only for the
 * manager leading it, never for an employee.
 */
export function canManageTeam(actor: Actor, team: TeamScope): boolean {
	if (actor.role === "admin") return true;
	return actor.role === "manager" && team.id_manager === actor.id;
}

/**
 * True when `actor` may read the personal data of `userId` belonging to
 * `team` (null when the user is in no team): himself, an admin, or the
 * manager of that team.
 */
export function canAccessUser(
	actor: Actor,
	userId: number,
	team: TeamScope | null,
): boolean {
	if (actor.id === userId) return true;
	return team === null ? actor.role === "admin" : canManageTeam(actor, team);
}
