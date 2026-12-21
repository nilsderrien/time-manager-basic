import type { User } from '@time-manager/contracts/users';
import type { Role } from '../auth/session';

// UI hints only: the server remains the source of truth for access control.
// An admin can do everything; a manager only manages employees (within the
// perimeter enforced by the API), never himself nor other managers/admins.

export const canAccessUsers = (role: Role | null) =>
  role === 'manager' || role === 'admin';

export const canCreateUser = canAccessUsers;

export const canEditUser = (actor: Role | null, target: User) =>
  actor === 'admin' || (actor === 'manager' && target.role === 'employee');

export const canToggleUser = canEditUser;

export const canChangeRole = (actor: Role | null) => actor === 'admin';

export const canDeleteUser = (actor: Role | null) => actor === 'admin';

export const ROLE_LABELS: Record<Role, string> = {
  employee: 'Employé',
  manager: 'Manager',
  admin: 'Administrateur',
};
