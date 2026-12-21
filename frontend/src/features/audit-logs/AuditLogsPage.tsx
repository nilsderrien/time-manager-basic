import type {
  AuditLog,
  AuditLogGravity,
  AuditLogListResponse,
  AuditLogQuery,
} from '@time-manager/contracts';
import { AuditLogGravitySchema } from '@time-manager/contracts';
import { type FormEvent, useEffect, useState } from 'react';
import { listAuditLogs } from './audit-logs.api';
import './audit-logs.css';

const PAGE_SIZE = 20;

type FilterValues = {
  actorId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  gravity: string;
  from: string;
  to: string;
};

// Keep these identifiers aligned with backend/src/domain/audit.ts.
const actionOptions = [
  ['auth.login.succeeded', 'Connexion réussie'],
  ['auth.login.failed', 'Connexion refusée'],
  ['auth.refresh.reused', 'Réutilisation d’une session révoquée'],
  ['auth.logout.succeeded', 'Déconnexion réussie'],
  ['auth.logout_all.succeeded', 'Déconnexion de toutes les sessions'],
  ['auth.password.changed', 'Mot de passe modifié'],
  ['auth.password.change_failed', 'Échec du changement de mot de passe'],
  ['auth.password.reset_requested', 'Réinitialisation demandée'],
  [
    'auth.password.reset_notification_failed',
    'Échec de l’envoi de la réinitialisation',
  ],
  ['auth.password.reset', 'Mot de passe réinitialisé'],
  ['auth.password.reset_failed', 'Échec de la réinitialisation'],
  ['auth.microsoft.login_succeeded', 'Connexion Microsoft réussie'],
  ['auth.microsoft.login_failed', 'Connexion Microsoft refusée'],
  ['auth.microsoft.linked', 'Compte Microsoft lié'],
  ['auth.microsoft.link_failed', 'Échec de liaison Microsoft'],
  ['auth.microsoft.unlinked', 'Compte Microsoft délié'],
  ['seed', 'Jeu de données initial chargé'],
] as const;

const gravityLabels: Record<AuditLogGravity, string> = {
  low: 'Faible',
  medium: 'Moyenne',
  high: 'Élevée',
  fatal: 'Critique',
};

type AppliedFilters = Omit<AuditLogQuery, 'page' | 'limit'>;

const emptyFilters: FilterValues = {
  actorId: '',
  action: '',
  resourceType: '',
  resourceId: '',
  gravity: '',
  from: '',
  to: '',
};

function dateBoundary(value: string, endOfDay: boolean): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(
    year,
    month - 1,
    day,
    endOfDay ? 23 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0,
  ).toISOString();
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(new Date(value));
}

function resourceLabel(log: AuditLog): string {
  if (!log.target_type) return '—';
  return log.target_id === null
    ? log.target_type
    : `${log.target_type} #${log.target_id}`;
}

export default function AuditLogsPage() {
  const [values, setValues] = useState<FilterValues>(emptyFilters);
  const [filters, setFilters] = useState<AppliedFilters>({});
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<AuditLogListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setRequestError(null);
    setResult(null);

    listAuditLogs({ ...filters, page, limit: PAGE_SIZE })
      .then((response) => {
        if (active) setResult(response);
      })
      .catch(() => {
        if (active) {
          setRequestError('Impossible de charger les journaux d’audit.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [filters, page]);

  function updateFilter(field: keyof FilterValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setPage(1);
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilterError(null);

    if (values.from && values.to && values.from > values.to) {
      setFilterError(
        'La date de début doit précéder ou égaler la date de fin.',
      );
      return;
    }

    const nextFilters: AppliedFilters = {};
    if (values.actorId) nextFilters.actorId = Number(values.actorId);
    if (values.action.trim()) nextFilters.action = values.action.trim();
    if (values.resourceType.trim()) {
      nextFilters.resourceType = values.resourceType.trim();
    }
    if (values.resourceId) nextFilters.resourceId = Number(values.resourceId);
    if (values.gravity) {
      const gravity = AuditLogGravitySchema.safeParse(values.gravity);
      if (!gravity.success) {
        setFilterError('La gravité sélectionnée est invalide.');
        return;
      }
      nextFilters.gravity = gravity.data;
    }
    if (values.from) nextFilters.from = dateBoundary(values.from, false);
    if (values.to) nextFilters.to = dateBoundary(values.to, true);

    setFilters(nextFilters);
    setPage(1);
  }

  function clearFilters() {
    setValues(emptyFilters);
    setFilters({});
    setFilterError(null);
    setPage(1);
  }

  const pageCount = result
    ? Math.max(1, Math.ceil(result.total / result.limit))
    : 1;

  return (
    <main className="audit-logs-page">
      <header className="audit-logs-header">
        <h1>Journaux d’audit</h1>
        <p>Consultez les événements enregistrés dans l’application.</p>
      </header>

      <form className="audit-logs-filters" onSubmit={applyFilters}>
        <label>
          ID de l’acteur
          <small>Utilisateur à l’origine de l’événement.</small>
          <input
            type="number"
            min="1"
            step="1"
            value={values.actorId}
            onChange={(event) => updateFilter('actorId', event.target.value)}
          />
        </label>
        <label>
          Action
          <small>Choisissez un événement à filtrer.</small>
          <select
            value={values.action}
            onChange={(event) => updateFilter('action', event.target.value)}
          >
            <option value="">Toutes les actions</option>
            {actionOptions.map(([value, label]) => (
              <option key={value} value={value}>
                {label} ({value})
              </option>
            ))}
          </select>
        </label>
        <label>
          Type de ressource
          <small>
            Type de l’objet ciblé, par exemple un compte utilisateur.
          </small>
          <select
            value={values.resourceType}
            onChange={(event) =>
              updateFilter('resourceType', event.target.value)
            }
          >
            <option value="">Tous les types</option>
            <option value="user">Compte utilisateur (user)</option>
          </select>
        </label>
        <label>
          ID de la ressource ciblée
          <small>
            Ce n’est pas l’ID de l’acteur. « user #1 » désigne le compte
            utilisateur 1.
          </small>
          <input
            type="number"
            min="1"
            step="1"
            value={values.resourceId}
            onChange={(event) => updateFilter('resourceId', event.target.value)}
          />
        </label>
        <label>
          Gravité
          <select
            value={values.gravity}
            onChange={(event) => updateFilter('gravity', event.target.value)}
          >
            <option value="">Toutes les gravités</option>
            {AuditLogGravitySchema.options.map((gravity) => (
              <option key={gravity} value={gravity}>
                {gravityLabels[gravity]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Du
          <input
            type="date"
            value={values.from}
            onChange={(event) => updateFilter('from', event.target.value)}
          />
        </label>
        <label>
          Au
          <input
            type="date"
            value={values.to}
            onChange={(event) => updateFilter('to', event.target.value)}
          />
        </label>
        <div className="audit-logs-filter-actions">
          <button type="submit">Appliquer les filtres</button>
          <button type="button" className="secondary" onClick={clearFilters}>
            Réinitialiser
          </button>
        </div>
      </form>

      {filterError ? (
        <p className="audit-logs-error" role="alert">
          {filterError}
        </p>
      ) : null}
      {requestError ? (
        <p className="audit-logs-error" role="alert">
          {requestError}
        </p>
      ) : null}

      {loading ? (
        <p className="audit-logs-status" role="status">
          Chargement des journaux d’audit…
        </p>
      ) : null}

      {!loading && result?.data.length === 0 ? (
        <p className="audit-logs-status">Aucun journal d’audit trouvé.</p>
      ) : null}

      {!loading && result && result.data.length > 0 ? (
        <>
          <div className="audit-logs-table-wrap">
            <table className="audit-logs-table">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Acteur</th>
                  <th scope="col">Action</th>
                  <th scope="col">Ressource</th>
                  <th scope="col">Gravité</th>
                  <th scope="col">Message</th>
                </tr>
              </thead>
              <tbody>
                {result.data.map((log) => (
                  <tr key={log.id}>
                    <td>
                      <time dateTime={log.created_at}>
                        {formatDate(log.created_at)}
                      </time>
                    </td>
                    <td>{log.actor_user_id ?? 'Système'}</td>
                    <td>{log.action}</td>
                    <td>{resourceLabel(log)}</td>
                    <td>{gravityLabels[log.gravity]}</td>
                    <td>{log.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <nav className="audit-logs-pagination" aria-label="Pagination">
            <span>
              {result.total} résultat{result.total > 1 ? 's' : ''} — page {page}{' '}
              sur {pageCount}
            </span>
            <div>
              <button
                type="button"
                className="secondary"
                disabled={page <= 1 || loading}
                onClick={() => setPage((current) => current - 1)}
              >
                Précédent
              </button>
              <button
                type="button"
                className="secondary"
                disabled={page >= pageCount || loading}
                onClick={() => setPage((current) => current + 1)}
              >
                Suivant
              </button>
            </div>
          </nav>
        </>
      ) : null}
    </main>
  );
}
