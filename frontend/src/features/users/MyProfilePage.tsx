import {
  type AccountHandover,
  UpdateMeSchema,
  type User,
} from '@time-manager/contracts/users';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiErrorMessage } from '../../lib/apiError';
import { clearSession } from '../auth/session';
import { ROLE_LABELS } from './permissions';
import { deleteMe, getHandover, getMe, updateMe } from './users.api';

export default function MyProfilePage() {
  const navigate = useNavigate();
  const [me, setMe] = useState<User | null>(null);
  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    phone_number: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [handover, setHandover] = useState<AccountHandover | null>(null);
  const [successors, setSuccessors] = useState<Record<number, string>>({});

  const load = useCallback((user: User) => {
    setMe(user);
    setForm({
      first_name: user.first_name,
      last_name: user.last_name,
      phone_number: user.phone_number ?? '',
    });
  }, []);

  useEffect(() => {
    getMe()
      .then(load)
      .catch(() => setError('Impossible de charger votre profil.'))
      .finally(() => setLoading(false));
    getHandover()
      .then(setHandover)
      // The API still refuses a deletion without the required successors.
      .catch(() => setHandover({ teams: [], candidates: [] }));
  }, [load]);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const parsed = UpdateMeSchema.safeParse({
      ...form,
      phone_number: form.phone_number || null,
    });
    if (!parsed.success) {
      setError('Données invalides.');
      return;
    }
    setSaving(true);
    try {
      load(await updateMe(parsed.data));
      setMessage('Profil enregistré.');
    } catch {
      setError('Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const ledTeams = handover?.teams ?? [];
  const candidates = handover?.candidates ?? [];
  const missingSuccessor =
    candidates.length > 0 && ledTeams.some((team) => !successors[team.id]);

  const onDelete = async () => {
    const warning = ledTeams.length
      ? ' Les administrateurs seront prévenus que vos équipes ont besoin d’un manager.'
      : '';
    if (
      !window.confirm(
        `Supprimer définitivement votre compte ? Vos données personnelles seront anonymisées (vos pointages sont conservés).${warning}`,
      )
    )
      return;
    setError(null);
    try {
      await deleteMe({
        successors: ledTeams
          .filter((team) => successors[team.id])
          .map((team) => ({
            team_id: team.id,
            manager_id: Number(successors[team.id]),
          })),
      });
      clearSession();
      navigate('/login');
    } catch (err) {
      setError(apiErrorMessage(err, 'Suppression impossible.'));
    }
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

  return (
    <main>
      <h1>Mon profil</h1>
      <dl>
        <dt>Email</dt>
        <dd>{me.email}</dd>
        <dt>Rôle</dt>
        <dd>{ROLE_LABELS[me.role]}</dd>
        <dt>Début de contrat</dt>
        <dd>{me.contract_start_date}</dd>
        <dt>Fin de contrat</dt>
        <dd>{me.contract_end_date ?? '—'}</dd>
        <dt>Équipe</dt>
        <dd>
          {me.team_id ? (
            <Link to={`/teams/${me.team_id}`}>Voir mon équipe</Link>
          ) : (
            '—'
          )}
        </dd>
      </dl>
      <form onSubmit={onSubmit}>
        <label>
          Prénom
          <input
            required
            maxLength={100}
            value={form.first_name}
            onChange={set('first_name')}
          />
        </label>
        <label>
          Nom
          <input
            required
            maxLength={100}
            value={form.last_name}
            onChange={set('last_name')}
          />
        </label>
        <label>
          Téléphone
          <input
            type="tel"
            maxLength={20}
            value={form.phone_number}
            onChange={set('phone_number')}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <button type="submit" disabled={saving}>
          {saving ? 'Enregistrement…' : 'Enregistrer'}
        </button>
        <Link to="/">Retour</Link>
      </form>
      <section>
        <h2>Supprimer mon compte</h2>
        {ledTeams.length > 0 && candidates.length > 0 ? (
          <fieldset>
            <legend>
              Proposez un remplaçant pour vos équipes (validé ensuite par un
              administrateur)
            </legend>
            {ledTeams.map((team) => (
              <label key={team.id}>
                {team.name}
                <select
                  value={successors[team.id] ?? ''}
                  onChange={(e) =>
                    setSuccessors((s) => ({ ...s, [team.id]: e.target.value }))
                  }
                >
                  <option value="">Choisir…</option>
                  {candidates.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.first_name} {user.last_name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
        ) : null}
        {ledTeams.length > 0 && candidates.length === 0 ? (
          <p>
            Aucun autre manager n'est disponible : les administrateurs seront
            prévenus pour désigner votre remplaçant.
          </p>
        ) : null}
        <button
          type="button"
          disabled={!handover || missingSuccessor}
          onClick={onDelete}
        >
          Supprimer mon compte
        </button>
      </section>
    </main>
  );
}
