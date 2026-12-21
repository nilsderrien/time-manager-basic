import {
  CreateUserSchema,
  UpdateUserSchema,
  type User,
  type UserRole,
} from '@time-manager/contracts/users';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { getRole } from '../auth/session';
import { canChangeRole, canEditUser, ROLE_LABELS } from './permissions';
import { createUser, getUser, updateUser } from './users.api';

const ROLES: UserRole[] = ['employee', 'manager', 'admin'];

interface FormState {
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string;
  role: UserRole;
  contract_start_date: string;
  contract_end_date: string;
  team_id: string;
}

const EMPTY: FormState = {
  first_name: '',
  last_name: '',
  email: '',
  phone_number: '',
  role: 'employee',
  contract_start_date: '',
  contract_end_date: '',
  team_id: '',
};

const toForm = (u: User): FormState => ({
  first_name: u.first_name,
  last_name: u.last_name,
  email: u.email,
  phone_number: u.phone_number ?? '',
  role: u.role,
  contract_start_date: u.contract_start_date,
  contract_end_date: u.contract_end_date ?? '',
  team_id: u.team_id?.toString() ?? '',
});

export default function UserFormPage() {
  const { id } = useParams();
  const userId = id ? Number(id) : null;
  const navigate = useNavigate();
  const role = getRole();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [target, setTarget] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(userId !== null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (userId === null) return;
    getUser(userId)
      .then((user) => {
        setTarget(user);
        setForm(toForm(user));
      })
      .catch(() => setError("Impossible de charger l'utilisateur."))
      .finally(() => setLoading(false));
  }, [userId]);

  const set = (key: keyof FormState) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  if (target && !canEditUser(role, target))
    return <Navigate to="/users" replace />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const payload = {
      first_name: form.first_name,
      last_name: form.last_name,
      email: form.email,
      phone_number: form.phone_number || null,
      contract_start_date: form.contract_start_date,
      contract_end_date: form.contract_end_date || null,
      team_id: form.team_id ? Number(form.team_id) : null,
      // Only an admin sends a role; the server enforces it anyway.
      ...(canChangeRole(role) ? { role: form.role } : {}),
    };
    setSaving(true);
    try {
      if (userId === null) {
        const parsed = CreateUserSchema.safeParse(payload);
        if (!parsed.success) throw new Error('invalid');
        await createUser(parsed.data);
      } else {
        const parsed = UpdateUserSchema.safeParse(payload);
        if (!parsed.success) throw new Error('invalid');
        await updateUser(userId, parsed.data);
      }
      navigate('/users');
    } catch {
      setError(
        'Enregistrement impossible (données invalides ou droits insuffisants).',
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <main>
        <p>Chargement…</p>
      </main>
    );
  }

  return (
    <main>
      <h1>
        {userId === null ? 'Ajouter un utilisateur' : "Modifier l'utilisateur"}
      </h1>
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
          Email
          <input
            type="email"
            required
            maxLength={255}
            value={form.email}
            onChange={set('email')}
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
        <label>
          Rôle
          <select
            value={form.role}
            onChange={set('role')}
            disabled={!canChangeRole(role)}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Début de contrat
          <input
            type="date"
            required
            value={form.contract_start_date}
            onChange={set('contract_start_date')}
          />
        </label>
        <label>
          Fin de contrat
          <input
            type="date"
            value={form.contract_end_date}
            onChange={set('contract_end_date')}
          />
        </label>
        <label>
          Équipe (identifiant)
          <input
            type="number"
            min={1}
            value={form.team_id}
            onChange={set('team_id')}
          />
        </label>
        {error ? <p role="alert">{error}</p> : null}
        <button type="submit" disabled={saving}>
          {saving ? 'Enregistrement…' : 'Enregistrer'}
        </button>
        <Link to="/users">Annuler</Link>
      </form>
    </main>
  );
}
