import {
  CreateTeamSchema,
  type TeamView,
  UpdateTeamSchema,
} from '@time-manager/contracts/teams';
import type { User } from '@time-manager/contracts/users';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { apiErrorMessage } from '../../lib/apiError';
import { getMe } from '../users/users.api';
import { managerLabel, useManagers } from './managers';
import { canAdministerTeams, canManageTeam } from './permissions';
import {
  changeTeamManager,
  createTeam,
  deleteTeam,
  getTeam,
  updateTeam,
} from './teams.api';

const EMPTY = {
  name: '',
  description: '',
  department_id: '',
  id_manager: '',
};

/** `/teams/new` (admin) and `/teams/:teamId/edit` (its manager or an admin). */
export default function TeamFormPage() {
  const { teamId } = useParams();
  const id = teamId ? Number(teamId) : null;
  const navigate = useNavigate();
  const [me, setMe] = useState<User | null>(null);
  const [team, setTeam] = useState<TeamView | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const managers = useManagers(me);

  useEffect(() => {
    setLoading(true);
    Promise.all([getMe(), id === null ? null : getTeam(id)])
      .then(([user, loaded]) => {
        setMe(user);
        setTeam(loaded);
        setForm(
          loaded
            ? {
                name: loaded.name,
                description: loaded.description ?? '',
                department_id: String(loaded.department_id),
                // A vacant team starts on the proposed successor, if any.
                id_manager: String(
                  loaded.needs_manager
                    ? (loaded.proposed_manager_id ?? '')
                    : loaded.id_manager,
                ),
              }
            : EMPTY,
        );
      })
      .catch((err) =>
        setError(apiErrorMessage(err, "Impossible de charger l'équipe.")),
      )
      .finally(() => setLoading(false));
  }, [id]);

  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const run = async (action: () => Promise<void>) => {
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      await action();
    } catch (err) {
      setError(apiErrorMessage(err, 'Enregistrement impossible.'));
    } finally {
      setSaving(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const details = {
      name: form.name,
      description: form.description.trim() || null,
    };
    if (id === null) {
      const parsed = CreateTeamSchema.safeParse({
        ...details,
        department_id: Number(form.department_id),
        id_manager: Number(form.id_manager),
      });
      if (!parsed.success) {
        setError('Données invalides.');
        return;
      }
      run(async () => {
        const created = await createTeam(parsed.data);
        navigate(`/teams/${created.id}`);
      });
      return;
    }
    const parsed = UpdateTeamSchema.safeParse(details);
    if (!parsed.success) {
      setError('Données invalides.');
      return;
    }
    run(async () => {
      setTeam(await updateTeam(id, parsed.data));
      setMessage('Équipe enregistrée.');
    });
  };

  const onChangeManager = (e: FormEvent) => {
    e.preventDefault();
    if (id === null) return;
    run(async () => {
      setTeam(await changeTeamManager(id, Number(form.id_manager)));
      setMessage('Manager modifié.');
    });
  };

  const onDelete = () => {
    if (id === null || !team) return;
    if (!window.confirm(`Supprimer l'équipe « ${team.name} » ?`)) return;
    run(async () => {
      await deleteTeam(id);
      navigate('/teams');
    });
  };

  if (loading)
    return (
      <main>
        <p>Chargement…</p>
      </main>
    );
  if (!me || (id !== null && !team))
    return (
      <main>
        <p role="alert">{error}</p>
        <Link to="/teams">Retour aux équipes</Link>
      </main>
    );
  if (team && !canManageTeam(me, team))
    return <Navigate to={`/teams/${team.id}`} replace />;

  const isAdmin = canAdministerTeams(me);
  const managerSelect = (
    <label>
      Manager
      <select required value={form.id_manager} onChange={set('id_manager')}>
        <option value="">Choisir…</option>
        {/* The current manager may be deactivated, hence not listed. */}
        {team &&
        !team.needs_manager &&
        !managers.some((m) => m.id === team.id_manager) ? (
          <option value={team.id_manager}>
            {managerLabel(team.id_manager, me, managers)}
          </option>
        ) : null}
        {managers.map((manager) => (
          <option key={manager.id} value={manager.id}>
            {manager.first_name} {manager.last_name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <main>
      <h1>{team ? `Modifier ${team.name}` : 'Créer une équipe'}</h1>
      {error ? <p role="alert">{error}</p> : null}
      {message ? <p role="status">{message}</p> : null}
      <form onSubmit={onSubmit}>
        <label>
          Nom
          <input
            required
            maxLength={100}
            value={form.name}
            onChange={set('name')}
          />
        </label>
        <label>
          Description
          <textarea
            maxLength={2000}
            value={form.description}
            onChange={set('description')}
          />
        </label>
        {team ? null : (
          <>
            <label>
              Département (identifiant)
              <input
                type="number"
                required
                min={1}
                value={form.department_id}
                onChange={set('department_id')}
              />
            </label>
            {managerSelect}
          </>
        )}
        <button type="submit" disabled={saving}>
          {team ? 'Enregistrer' : 'Créer'}
        </button>
        <Link to={team ? `/teams/${team.id}` : '/teams'}>Retour</Link>
      </form>
      {team && isAdmin ? (
        <>
          <section>
            <h2>Changer le manager</h2>
            {team.needs_manager ? (
              <p>
                Le manager de cette équipe est parti.
                {team.proposed_manager_id
                  ? ' Le remplaçant qu’il propose est présélectionné.'
                  : ''}
              </p>
            ) : null}
            <form onSubmit={onChangeManager}>
              {managerSelect}
              <button
                type="submit"
                disabled={
                  saving ||
                  !form.id_manager ||
                  Number(form.id_manager) === team.id_manager
                }
              >
                Changer le manager
              </button>
            </form>
          </section>
          <section>
            <h2>Supprimer l'équipe</h2>
            <p>Une équipe ne peut être supprimée que sans membre.</p>
            <button type="button" disabled={saving} onClick={onDelete}>
              Supprimer l'équipe
            </button>
          </section>
        </>
      ) : null}
    </main>
  );
}
