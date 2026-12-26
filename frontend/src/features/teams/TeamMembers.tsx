import type { Team } from '@time-manager/contracts/database';
import type { TeamMemberPage } from '@time-manager/contracts/teams';
import type { User, UserSummary } from '@time-manager/contracts/users';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { apiErrorMessage } from '../../lib/apiError';
import { ROLE_LABELS } from '../users/permissions';
import { canManageTeam } from './permissions';
import {
  addTeamMember,
  listTeamCandidates,
  listTeamMembers,
  removeTeamMember,
} from './teams.api';

const PAGE_SIZE = 20;

export default function TeamMembers({ team, me }: { team: Team; me: User }) {
  const canManage = canManageTeam(me, team);
  const [members, setMembers] = useState<TeamMemberPage | null>(null);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [candidates, setCandidates] = useState<UserSummary[] | null>(null);
  const [candidateTotal, setCandidateTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await listTeamMembers(team.id, page, PAGE_SIZE);
      // The last member of a page was removed: go back one page.
      if (result.data.length === 0 && page > 1) setPage(page - 1);
      else setMembers(result);
    } catch (err) {
      setError(apiErrorMessage(err, 'Impossible de charger les membres.'));
    }
  }, [team.id, page]);

  useEffect(() => {
    load();
  }, [load]);

  const search = async () => {
    const result = await listTeamCandidates(team.id, searchInput.trim());
    setCandidates(result.data);
    setCandidateTotal(result.total);
  };

  const run = async (action: () => Promise<void>, success?: string) => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await action();
      if (success) setMessage(success);
    } catch (err) {
      setError(apiErrorMessage(err, 'Action impossible.'));
    } finally {
      setBusy(false);
    }
  };

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    run(search);
  };

  const onAdd = (user: UserSummary) =>
    run(async () => {
      await addTeamMember(team.id, user.id);
      await Promise.all([load(), search()]);
    }, `${user.first_name} ${user.last_name} a rejoint l'équipe.`);

  const onRemove = (user: UserSummary) => {
    const name = `${user.first_name} ${user.last_name}`;
    if (!window.confirm(`Retirer ${name} de l'équipe ?`)) return;
    run(async () => {
      await removeTeamMember(team.id, user.id);
      await load();
      if (candidates) await search();
    }, `${name} a été retiré de l'équipe.`);
  };

  const total = members?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section>
      <h2>Membres</h2>
      {error ? <p role="alert">{error}</p> : null}
      {message ? <p role="status">{message}</p> : null}
      {members && total === 0 ? <p>Aucun membre.</p> : null}
      {members && total > 0 ? (
        <table>
          <caption>Membres de l'équipe ({total})</caption>
          <thead>
            <tr>
              <th scope="col">Nom</th>
              <th scope="col">Rôle</th>
              {canManage ? (
                <>
                  <th scope="col">Email</th>
                  <th scope="col">Statut</th>
                  <th scope="col">Actions</th>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {members.data.map((member) => (
              <tr key={member.id}>
                <td>
                  {member.first_name} {member.last_name}
                </td>
                <td>{ROLE_LABELS[member.role]}</td>
                {canManage ? (
                  <>
                    <td>{'email' in member ? member.email : '—'}</td>
                    <td>
                      {'is_active' in member && member.is_active
                        ? 'Actif'
                        : 'Désactivé'}
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRemove(member)}
                      >
                        Retirer
                      </button>
                    </td>
                  </>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {pageCount > 1 ? (
        <nav aria-label="Pagination des membres">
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
      {canManage ? (
        <>
          <h2>Ajouter un membre</h2>
          <search>
            <form onSubmit={onSearch}>
              <label>
                Nom ou email d'une personne sans équipe
                <input
                  type="search"
                  maxLength={100}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </label>
              <button type="submit" disabled={busy}>
                Rechercher
              </button>
            </form>
          </search>
          {candidates?.length === 0 ? (
            <p>Aucune personne sans équipe ne correspond.</p>
          ) : null}
          {candidates && candidates.length > 0 ? (
            <ul>
              {candidates.map((user) => (
                <li key={user.id}>
                  {user.first_name} {user.last_name} ({ROLE_LABELS[user.role]}){' '}
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Ajouter ${user.first_name} ${user.last_name}`}
                    onClick={() => onAdd(user)}
                  >
                    Ajouter
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {candidates && candidateTotal > candidates.length ? (
            <p>
              {candidates.length} résultats affichés sur {candidateTotal} :
              précisez la recherche.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
