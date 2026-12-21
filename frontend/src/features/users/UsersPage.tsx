import type { User, UserRole } from '@time-manager/contracts/users';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getRole } from '../auth/session';
import {
  canCreateUser,
  canDeactivateUser,
  canEditUser,
  ROLE_LABELS,
} from './permissions';
import { deactivateUser, listUsers, reactivateUser } from './users.api';

const PAGE_SIZE = 20;

export default function UsersPage() {
  const role = getRole();
  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRole | ''>('');
  const [status, setStatus] = useState<'' | 'true' | 'false'>('');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await listUsers({
        page,
        limit: PAGE_SIZE,
        ...(search ? { search } : {}),
        ...(roleFilter ? { role: roleFilter } : {}),
        ...(status ? { isActive: status === 'true' } : {}),
      });
      setUsers(result.data);
      setTotal(result.total);
      setError(null);
    } catch {
      setError('Impossible de charger les utilisateurs.');
    }
  }, [page, search, roleFilter, status]);

  useEffect(() => {
    load();
  }, [load]);

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const onDeactivate = async (user: User) => {
    const name = `${user.first_name} ${user.last_name}`;
    if (!window.confirm(`Désactiver le compte de ${name} ?`)) return;
    setBusyId(user.id);
    try {
      await deactivateUser(user.id);
      await load();
    } catch {
      setError('Action impossible (droits insuffisants ou erreur serveur).');
    } finally {
      setBusyId(null);
    }
  };

  const onReactivate = async (user: User) => {
    setBusyId(user.id);
    try {
      await reactivateUser(user.id);
      await load();
    } catch {
      setError('Action impossible (droits insuffisants ou erreur serveur).');
    } finally {
      setBusyId(null);
    }
  };

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <main>
      <h1>Utilisateurs</h1>
      {canCreateUser(role) ? (
        <Link to="/users/new">Ajouter un utilisateur</Link>
      ) : null}
      <search>
        <form onSubmit={onSearch}>
          <label>
            Recherche
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </label>
          <label>
            Rôle
            <select
              value={roleFilter}
              onChange={(e) => {
                setPage(1);
                setRoleFilter(e.target.value as UserRole | '');
              }}
            >
              <option value="">Tous</option>
              {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Statut
            <select
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value as '' | 'true' | 'false');
              }}
            >
              <option value="">Tous</option>
              <option value="true">Actifs</option>
              <option value="false">Désactivés</option>
            </select>
          </label>
          <button type="submit">Rechercher</button>
        </form>
      </search>
      {error ? <p role="alert">{error}</p> : null}
      <table>
        <caption>Liste des utilisateurs ({total})</caption>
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
                {user.is_active && canDeactivateUser(role, user) ? (
                  <button
                    type="button"
                    disabled={busyId === user.id}
                    onClick={() => onDeactivate(user)}
                  >
                    Désactiver
                  </button>
                ) : null}
                {!user.is_active && canDeactivateUser(role, user) ? (
                  <button
                    type="button"
                    disabled={busyId === user.id}
                    onClick={() => onReactivate(user)}
                  >
                    Réactiver
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <nav aria-label="Pagination">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((p) => p - 1)}
        >
          Précédent
        </button>
        <span>
          Page {page} / {pageCount}
        </span>
        <button
          type="button"
          disabled={page >= pageCount}
          onClick={() => setPage((p) => p + 1)}
        >
          Suivant
        </button>
      </nav>
    </main>
  );
}
