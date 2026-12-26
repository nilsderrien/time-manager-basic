import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { listTeams, MANAGER_CHANGED } from './teams.api';

/** Warns an admin, on every page, that teams need a manager. */
export default function VacantTeamsNotice() {
  const { pathname } = useLocation();
  const [count, setCount] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: recount on each page change.
  useEffect(() => {
    const recount = () =>
      listTeams({ needsManager: true, limit: 1 })
        .then((page) => setCount(page.total))
        .catch(() => setCount(0));
    recount();
    window.addEventListener(MANAGER_CHANGED, recount);
    return () => window.removeEventListener(MANAGER_CHANGED, recount);
  }, [pathname]);

  // The teams page shows the detail itself.
  if (count === 0 || pathname === '/teams') return null;
  return (
    <p role="status">
      {count === 1
        ? '1 équipe attend un nouveau manager.'
        : `${count} équipes attendent un nouveau manager.`}{' '}
      <Link to="/teams">Désigner un remplaçant</Link>
    </p>
  );
}
