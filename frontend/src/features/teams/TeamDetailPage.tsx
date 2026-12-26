import type { TeamView } from '@time-manager/contracts/teams';
import type { User } from '@time-manager/contracts/users';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiErrorMessage } from '../../lib/apiError';
import { getMe, getUser } from '../users/users.api';
import { managerLabel } from './managers';
import { canManageTeam, canViewMembers } from './permissions';
import TeamMembers from './TeamMembers';
import { getTeam } from './teams.api';

export default function TeamDetailPage() {
  const teamId = Number(useParams().teamId);
  const [data, setData] = useState<{ me: User; team: TeamView } | null>(null);
  const [manager, setManager] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setManager(null);
    setError(null);
    Promise.all([getMe(), getTeam(teamId)])
      .then(([me, team]) => {
        setData({ me, team });
        // Only an admin may read any manager; others get a 404.
        if (me.role === 'admin' && !team.needs_manager) {
          getUser(team.id_manager)
            .then(setManager)
            .catch(() => {});
        }
      })
      .catch((err) =>
        setError(apiErrorMessage(err, "Impossible de charger l'équipe.")),
      );
  }, [teamId]);

  if (!data)
    return (
      <main>
        {error ? <p role="alert">{error}</p> : <p>Chargement…</p>}
        <Link to="/teams">Retour aux équipes</Link>
      </main>
    );
  const { me, team } = data;

  return (
    <main>
      <h1>{team.name}</h1>
      <dl>
        <dt>Description</dt>
        <dd>{team.description ?? '—'}</dd>
        <dt>Département</dt>
        <dd>n°{team.department_id}</dd>
        <dt>Manager</dt>
        <dd>
          {' '}
          {team.needs_manager
            ? "À désigner (en attente d'un administrateur)"
            : managerLabel(team.id_manager, me, manager ? [manager] : [])}
        </dd>
      </dl>
      {canManageTeam(me, team) ? (
        <Link to={`/teams/${team.id}/edit`}>Modifier l'équipe</Link>
      ) : null}{' '}
      <Link to="/teams">Retour aux équipes</Link>
      {canViewMembers(me, team) ? (
        <TeamMembers team={team} me={me} />
      ) : (
        <p>Les membres ne sont visibles que par le manager de l'équipe.</p>
      )}
    </main>
  );
}
