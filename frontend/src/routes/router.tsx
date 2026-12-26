import { createBrowserRouter } from 'react-router-dom';
import LoginPage from '../features/auth/LoginPage';
import ProtectedRoute from '../features/auth/ProtectedRoute';
import KpiDashboardPage from '../features/kpi/KpiDashboardPage';
import TeamDetailPage from '../features/teams/TeamDetailPage';
import TeamFormPage from '../features/teams/TeamFormPage';
import TeamsPage from '../features/teams/TeamsPage';
import ClockPage from '../features/time/ClockPage';
import MyProfilePage from '../features/users/MyProfilePage';
import UserFormPage from '../features/users/UserFormPage';
import UserRedirectPage from '../features/users/UserRedirectPage';
import UsersPage from '../features/users/UsersPage';

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <ProtectedRoute />, // connecté, tous rôles
    children: [
      { path: '/', element: <ClockPage /> },
      { path: '/users/me', element: <MyProfilePage /> },
      { path: '/users/:id', element: <UserRedirectPage /> },
      { path: '/teams', element: <TeamsPage /> },
      { path: '/teams/:teamId', element: <TeamDetailPage /> },
    ],
  },
  {
    element: <ProtectedRoute roles={['manager']} />, // managers uniquement
    children: [{ path: '/dashboard', element: <KpiDashboardPage /> }],
  },
  {
    element: <ProtectedRoute roles={['manager', 'admin']} />, // gestion des utilisateurs et équipes
    children: [
      { path: '/users', element: <UsersPage /> },
      { path: '/users/new', element: <UserFormPage /> },
      { path: '/users/:id/edit', element: <UserFormPage /> },
      { path: '/teams/:teamId/edit', element: <TeamFormPage /> },
    ],
  },
  {
    element: <ProtectedRoute roles={['admin']} />, // création d'équipe
    children: [{ path: '/teams/new', element: <TeamFormPage /> }],
  },
]);
