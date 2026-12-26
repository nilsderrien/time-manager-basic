import type { TeamView } from '@time-manager/contracts/teams';
import type { User } from '@time-manager/contracts/users';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiErrorMessage } from '../../lib/apiError';
import { getMe } from '../users/users.api';
import { managerLabel, useManagers } from './managers';
import { canAdministerTeams, canManageTeam } from './permissions';
import { listTeams } from './teams.api';
import VacantTeams from './VacantTeams';

const PAGE_SIZE = 20;

export default function TeamsPage() {
  const [me, setMe] = useState<User | null>(null);
  const [teams, setTeams] = useState<TeamView[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [departmentInput, setDepartmentInput] = useState('');
  const [departmentId, setDepartmentId] = useState<number | null>(null);
  const [managerId, setManagerId] = useState('');
  const [ownOnly, setOwnOnly] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const managers = useManagers(me);

  useEffect(() => {
    getMe()
      .then(setMe)
      .catch(() => {
        setError('Impossible de charger votre profil.');
        setLoading(false);
      });
  }, []);

  const load = useCallback(async () => {
    if (!me) return;
    const managerFilter =
      me.role === 'manager' && ownOnly ? me.id : Number(managerId) || null;
    try {
      const result = await listTeams({
        page,
        limit: PAGE_SIZE,
        ...(departmentId ? { departmentId } : {}),
        ...(managerFilter ? { managerId: managerFilter } : {}),
      });
      setTeams(result.data);
      setTotal(result.total);
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Impossible de charger les équipes.'));
    } finally {
      setLoading(false);
    }
  }, [me, page, departmentId, managerId, ownOnly]);

  useEffect(() => {
    load();
  }, [load]);

  const onFilter = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    setDepartmentId(Number(departmentInput) || null);
  };

  if (loading)
    return (
      <main>
        <p>Chargement…</p>
      </main>
    );
  if (!me)
    return (
      <main>
        <p role="alert">{error}</p>
      </main>
    );

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <main>
      <h1>{me.role === 'employee' ? 'Mon équipe' : 'Équipes'}</h1>
      {canAdministerTeams(me) ? (
        <>
          <Link to="/teams/new">Créer une équipe</Link>
          <VacantTeams managers={managers} onChanged={load} />
        </>
      ) : null}
      {me.role !== 'employee' ? (
        <search>
          <form onSubmit={onFilter}>
            {me.role === 'manager' ? (
              <label>
                <input
                  type="checkbox"
                  checked={ownOnly}
                  onChange={(e) => {
                    setPage(1);
                    setOwnOnly(e.target.checked);
                  }}
                />
                Seulement les équipes que je dirige
              </label>
            ) : (
              <label>
                Manager
                <select
                  value={managerId}
                  onChange={(e) => {
                    setPage(1);
                    setManagerId(e.target.value);
                  }}
                >
                  <option value="">Tous</option>
                  {managers.map((manager) => (
                    <option key={manager.id} value={manager.id}>
                      {manager.first_name} {manager.last_name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Département (identifiant)
              <input
                type="number"
                min={1}
                value={departmentInput}
                onChange={(e) => setDepartmentInput(e.target.value)}
              />
            </label>
            <button type="submit">Filtrer</button>
          </form>
        </search>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {!error && teams.length === 0 ? (
        <p>
          {me.role === 'employee'
            ? "Vous n'êtes rattaché à aucune équipe."
            : 'Aucune équipe.'}
        </p>
      ) : null}
      {teams.length > 0 ? (
        <table>
          <caption>Liste des équipes ({total})</caption>
          <thead>
            <tr>
              <th scope="col">Nom</th>
              <th scope="col">Description</th>
              <th scope="col">Département</th>
              <th scope="col">Manager</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => (
              <tr key={team.id}>
                <td>{team.name}</td>
                <td>{team.description ?? '—'}</td>
                <td>n°{team.department_id}</td>
                <td>
                  {team.needs_manager
                    ? 'À désigner'
                    : managerLabel(team.id_manager, me, managers)}
                </td>
                <td>
                  <Link to={`/teams/${team.id}`}>Voir</Link>{' '}
                  {canManageTeam(me, team) ? (
                    <Link to={`/teams/${team.id}/edit`}>Modifier</Link>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {pageCount > 1 ? (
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
      ) : null}
    </main>
  );
}
