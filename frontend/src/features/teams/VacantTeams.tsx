import type { TeamView } from '@time-manager/contracts/teams';
import type { User } from '@time-manager/contracts/users';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiErrorMessage } from '../../lib/apiError';
import { changeTeamManager, listTeams } from './teams.api';

/**
 * Admin only: the teams whose manager left, with the successor he proposed,
 * to validate or to replace.
 */
export default function VacantTeams({
  managers,
  onChanged,
}: {
  managers: User[];
  onChanged: () => void;
}) {
  const [teams, setTeams] = useState<TeamView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const page = await listTeams({ needsManager: true, limit: 100 });
      setTeams(page.data);
    } catch (err) {
      setError(apiErrorMessage(err, 'Impossible de charger les équipes.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const validate = async (teamId: number, managerId: number) => {
    setError(null);
    setBusy(true);
    try {
      await changeTeamManager(teamId, managerId);
      await load();
      onChanged();
    } catch (err) {
      setError(apiErrorMessage(err, 'Validation impossible.'));
    } finally {
      setBusy(false);
    }
  };

  if (teams.length === 0 && !error) return null;

  return (
    <section>
      <h2>Managers à désigner</h2>
      {error ? <p role="alert">{error}</p> : null}
      <ul>
        {teams.map((team) => {
          const proposed = managers.find(
            (user) => user.id === team.proposed_manager_id,
          );
          const name = proposed
            ? `${proposed.first_name} ${proposed.last_name}`
            : null;
          return (
            <li key={team.id}>
              {team.name} : {name ? `${name} proposé` : 'aucun remplaçant'}{' '}
              {proposed ? (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Valider ${name} pour ${team.name}`}
                  onClick={() => validate(team.id, proposed.id)}
                >
                  Valider
                </button>
              ) : null}{' '}
              <Link to={`/teams/${team.id}/edit`}>
                {proposed ? 'Choisir un autre' : 'Choisir'}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
