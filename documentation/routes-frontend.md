## Routes du frontend React

Ce document distingue les pages prévues des pages actuellement présentes dans le routeur frontend.

- ✅ **Réalisée** : la route est déclarée et sa fonctionnalité principale est utilisable.
- 🟡 **Partielle** : la route est déclarée, mais la page est un placeholder ou il manque une partie importante de la fonctionnalité.
- ⬜ **Non réalisée** : la route n’est pas déclarée dans le routeur frontend.

Les routes sont définies dans `frontend/src/routes/router.tsx`. Une page frontend ne remplace jamais les contrôles d’authentification et d’autorisation du backend.

| État | Type | Route frontend | Page / état actuel |
|---|---|---|---|
| ✅ | Authentification | `/login` | Connexion par email et mot de passe |
| ⬜ | Authentification | `/forgot-password` | Demande de réinitialisation du mot de passe |
| ⬜ | Authentification | `/reset-password` | Réinitialisation du mot de passe |
| ⬜ | Authentification | `/auth/microsoft/callback` | Retour de connexion Microsoft |
| 🟡 | Commun | `/` | Pointage (`ClockPage`), page protégée mais encore placeholder |
| 🟡 | Commun | `/dashboard` | Tableau de bord KPI, réservé aux managers et encore placeholder |
| ✅ | Commun | `/users/me` | Profil de la personne connectée : consultation, modification (prénom, nom, téléphone) et suppression (anonymisation) du compte ; un manager y propose un remplaçant pour chacune de ses équipes |
| ✅ | Commun | `/users/:id` | Redirige vers `/users/me` si `:id` est l'utilisateur connecté (ou pour un employé) ; sinon vers `/users/:id/edit` pour un manager ou un administrateur |
| ✅ | Commun | `/teams` | Liste des équipes : sa propre équipe pour un employé ; toutes pour un manager (filtrées par défaut sur celles qu'il dirige) et un administrateur ; accessible depuis le profil (« Voir mon équipe ») ; l'administrateur y valide les remplaçants proposés (une alerte le prévient sur toutes les pages) |
| ✅ | Commun | `/teams/:teamId` | Détail et membres ; le manager de l'équipe et l'administrateur ajoutent et retirent des membres |
| ✅ | Manager / Administrateur | `/teams/:teamId/edit` | Nom et description (manager de l'équipe, administrateur) ; changement de manager et suppression (administrateur) |
| ✅ | Administrateur | `/teams/new` | Création d'une équipe |
| ⬜ | Employé | `/my-time` | Historique et synthèse des heures |
| ⬜ | Employé | `/time-clock` | Enregistrer une arrivée ou un départ ; le placeholder actuel est sur `/` |
| ⬜ | Employé | `/my-schedule` | Consulter son planning |
| ⬜ | Employé | `/my-leaves` | Consulter ses demandes de congés |
| ⬜ | Employé | `/my-leaves/new` | Créer une demande de congé |
| ⬜ | Employé | `/my-late-justifications` | Consulter et déposer ses justifications |
| ✅ | Manager | `/manager/team` | Vue de son équipe : couverte par `/teams` |
| ⬜ | Manager | `/manager/employees` | Liste de ses employés ; une page de liste existe sur `/users` |
| ⬜ | Manager | `/manager/employees/:userId` | Détail et statistiques d’un employé |
| ⬜ | Manager | `/manager/schedules` | Gestion des plannings |
| ⬜ | Manager | `/manager/leave-requests` | Traitement des demandes de congés |
| ⬜ | Manager | `/manager/late-justifications` | Traitement des justifications de retard |
| ⬜ | Manager | `/manager/reports` | Rapports et KPI |
| ⬜ | Administrateur | `/admin/users` | Administration des comptes ; une liste partielle existe sur `/users`, mais cette route n’est pas déclarée |
| ⬜ | Administrateur | `/admin/departments` | Gestion des départements |
| ✅ | Administrateur | `/admin/teams` | Gestion globale des équipes : couverte par `/teams` |
| ⬜ | Administrateur | `/admin/audit-logs` | Consultation des journaux d’audit |

### Routes actuellement déclarées mais distinctes du périmètre prévu

| État | Route frontend | Page / accès |
|---|---|---|
| 🟡 | `/users` | Liste les utilisateurs pour les managers ; l’API permet aussi aux administrateurs, mais le routeur frontend ne leur donne pas accès à cette page |

La connexion appelle encore l’alias backend historique `/api/login`. La page utilisateurs appelle `GET /api/users` et valide la réponse avec le contrat partagé ; les pages pointage et KPI n’ont pas encore de fonctionnalité métier.
