import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { getRole } from '../auth/session';
import { getMe } from './users.api';

/**
 * `/users/:id`: the page of the logged-in user is `/users/me`; managers and
 * admins reach the edit form of anyone else, other roles go back to their own.
 */
export default function UserRedirectPage() {
  const { id } = useParams();
  const [meId, setMeId] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getMe()
      .then((me) => setMeId(me.id))
      .catch(() => setFailed(true));
  }, []);

  if (failed) return <Navigate to="/login" replace />;
  if (meId === null)
    return (
      <main>
        <p>Chargement…</p>
      </main>
    );
  const role = getRole();
  if (Number(id) === meId || (role !== 'manager' && role !== 'admin'))
    return <Navigate to="/users/me" replace />;
  return <Navigate to={`/users/${id}/edit`} replace />;
}
