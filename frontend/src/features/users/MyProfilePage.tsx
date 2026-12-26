import { UpdateMeSchema, type User } from '@time-manager/contracts/users';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { clearSession } from '../auth/session';
import { ROLE_LABELS } from './permissions';
import { deleteMe, getMe, updateMe } from './users.api';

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

  const onDelete = async () => {
    if (
      !window.confirm(
        'Supprimer définitivement votre compte ? Vos données personnelles seront anonymisées (vos pointages sont conservés).',
      )
    )
      return;
    setError(null);
    try {
      await deleteMe();
      clearSession();
      navigate('/login');
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response
        ?.status;
      setError(
        status === 409
          ? 'Vous êtes le dernier administrateur actif : désignez-en un autre avant de supprimer votre compte.'
          : 'Suppression impossible.',
      );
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
        <button type="button" onClick={onDelete}>
          Supprimer mon compte
        </button>
      </section>
    </main>
  );
}
