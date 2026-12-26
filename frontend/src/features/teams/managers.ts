import type { User } from '@time-manager/contracts/users';
import { useEffect, useState } from 'react';
import { listUsers } from '../users/users.api';

const MANAGERS_LIMIT = 100;

/** Active managers, for the admin only: other roles cannot list them. */
export function useManagers(me: User | null) {
  const [managers, setManagers] = useState<User[]>([]);
  const isAdmin = me?.role === 'admin';

  useEffect(() => {
    if (!isAdmin) return;
    listUsers({ role: 'manager', isActive: true, limit: MANAGERS_LIMIT })
      .then((page) => setManagers(page.data))
      .catch(() => setManagers([]));
  }, [isAdmin]);

  return managers;
}

/** Name of a team manager when the current user can know it. */
export function managerLabel(
  managerId: number,
  me: User,
  managers: User[],
): string {
  if (managerId === me.id) return 'Vous';
  const manager = managers.find((user) => user.id === managerId);
  return manager
    ? `${manager.first_name} ${manager.last_name}`
    : `Utilisateur n°${managerId}`;
}
