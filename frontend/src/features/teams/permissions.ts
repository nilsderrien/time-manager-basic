import type { Team } from '@time-manager/contracts/database';
import type { User } from '@time-manager/contracts/users';

// UI hints only: the API enforces the same rules. `me` comes from
// GET /users/me, so the role is the current one, not the one of the login.

/** Create, delete a team and change its manager. */
export const canAdministerTeams = (me: User) => me.role === 'admin';

export const leadsTeam = (me: User, team: Team) =>
  me.role === 'manager' && team.id_manager === me.id;

/** Edit the team and its members. */
export const canManageTeam = (me: User, team: Team) =>
  me.role === 'admin' || leadsTeam(me, team);

export const canViewMembers = (me: User, team: Team) =>
  canManageTeam(me, team) || me.team_id === team.id;
