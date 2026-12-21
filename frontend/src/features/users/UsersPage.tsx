import type { User } from '@time-manager/contracts/users';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getRole } from '../auth/session';
import {
  canCreateUser,
  canDeleteUser,
  canEditUser,
  canToggleUser,
  ROLE_LABELS,
} from './permissions';
import { deleteUser, listUsers, setUserActive } from './users.api';

export default function UsersPage() {
  const role = getRole();
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setUsers(await listUsers());
      setError(null);
    } catch {
      setError('Impossible de charger les utilisateurs.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (user: User, action: () => Promise<unknown>) => {
    setBusyId(user.id);
    try {
      await action();
      await load();
    } catch {
      setError('Action impossible (droits insuffisants ou erreur serveur).');
    } finally {
      setBusyId(null);
    }
  };

  const onToggle = (user: User) =>
    run(user, () => setUserActive(user.id, !user.is_active));

  const onDelete = (user: User) => {
    const name = `${user.first_name} ${user.last_name}`;
    if (!window.confirm(`Supprimer définitivement ${name} ?`)) return;
    return run(user, () => deleteUser(user.id));
  };

  return (
    <main>
      <h1>Utilisateurs</h1>
      {canCreateUser(role) ? (
        <Link to="/users/new">Ajouter un utilisateur</Link>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <table>
        <caption>Liste des utilisateurs</caption>
        <thead>
          <tr>
            <th scope="col">Nom</th>
            <th scope="col">Email</th>
            <th scope="col">Rôle</th>
            <th scope="col">Statut</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id}>
              <td>
                {user.first_name} {user.last_name}
              </td>
              <td>{user.email}</td>
              <td>{ROLE_LABELS[user.role]}</td>
              <td>{user.is_active ? 'Actif' : 'Désactivé'}</td>
              <td>
                {canEditUser(role, user) ? (
                  <Link to={`/users/${user.id}/edit`}>Modifier</Link>
                ) : null}
                {canToggleUser(role, user) ? (
                  <button
                    type="button"
                    disabled={busyId === user.id}
                    onClick={() => onToggle(user)}
                  >
                    {user.is_active ? 'Désactiver' : 'Réactiver'}
                  </button>
                ) : null}
                {canDeleteUser(role) ? (
                  <button
                    type="button"
                    disabled={busyId === user.id}
                    onClick={() => onDelete(user)}
                  >
                    Supprimer
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
