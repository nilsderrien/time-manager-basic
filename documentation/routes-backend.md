# Routes du projet Time Manager

Toutes les routes métier utilisent le préfixe **`/api`**.

Les routes ci-dessous décrivent le périmètre fonctionnel visé. Leur état est indiqué ainsi :

- ✅ **Réalisée** : la route et sa fonctionnalité principale sont implémentées.
- 🟡 **Partielle** : la route existe, mais il manque une partie importante de la fonctionnalité ou de ses règles métier.
- ⬜ **Non réalisée** : la route est une proposition et n’est pas encore implémentée.

Les fonctionnalités centrales du projet sont distinguées des routes complémentaires déduites des tables de congés, de plannings, de justifications de retard et d’audit. Une route présente dans cette documentation n’est donc pas nécessairement disponible dans l’application.

## 1. Authentification et gestion des sessions

Ces routes permettent de se connecter, de renouveler une session, de gérer son mot de passe et de se connecter avec Microsoft OAuth 2.0.

| État | Méthode | Route | Fonction |
|---|---|---|---|
| ✅ | `POST` | `/auth/login` | Se connecter avec email et mot de passe |
| ✅ | `POST` | `/login` | Alias historique de `/auth/login`, encore utilisé par le frontend |
| ✅ | `POST` | `/auth/refresh` | Renouveler la session avec un refresh token |
| ✅ | `POST` | `/auth/logout` | Fermer la session courante et révoquer son token |
| ✅ | `POST` | `/auth/logout-all` | Révoquer toutes les sessions de l’utilisateur |
| ✅ | `GET` | `/auth/me` | Récupérer l’identité et le rôle associés à la session |
| 🟡 | `POST` | `/auth/password/forgot` | Demander une réinitialisation du mot de passe ; l’envoi réel d’email reste à implémenter |
| ✅ | `POST` | `/auth/password/reset` | Réinitialiser le mot de passe avec un jeton valide |
| ✅ | `PATCH` | `/auth/password` | Modifier son mot de passe en étant connecté |
| ✅ | `GET` | `/auth/microsoft` | Démarrer la connexion avec Microsoft |
| ✅ | `GET` | `/auth/microsoft/callback` | Recevoir le retour du fournisseur Microsoft |
| ✅ | `GET` | `/auth/microsoft/link` | Démarrer l’association d’un compte Microsoft au compte courant |
| ✅ | `DELETE` | `/auth/microsoft/link` | Dissocier le compte Microsoft du compte courant |

**Connexion Microsoft (KAN-38) :** OpenID Connect (flux *authorization code* + PKCE S256, `state` et `nonce`) sur la plateforme d’identité Microsoft v2.0, avec `openid-client`. Aucun compte n’est jamais créé : le compte Microsoft est rattaché à un utilisateur existant.

- `GET /auth/microsoft` (public, navigation du navigateur) : pose le cookie `microsoft_oauth_flow` (state, vérificateur PKCE, nonce et mode chiffrés en AES-256-GCM avec une clé dérivée de `JWT_SECRET` ; HttpOnly, SameSite=Lax, Path=/api/auth/microsoft, 10 minutes, Secure comme le cookie refresh) puis redirige (302) vers Microsoft.
- `GET /auth/microsoft/callback` (public) : vérifie le cookie et le `state`, échange le code et valide l’ID token, efface le cookie de flux, puis redirige **toujours** vers `FRONTEND_URL`. Connexion : l’identité Microsoft (`tid` + `oid`, stockée dans `oauth_accounts`) déjà liée ouvre la session de cet utilisateur s’il est actif ; sinon l’email n’est utilisé que si Microsoft le garantit (compte personnel, ou claim `xms_edov` = true) et qu’il correspond (insensible à la casse) à un utilisateur actif sans autre compte Microsoft : le lien est alors créé. La session est celle du login par mot de passe (cookie `refresh_token`) : le frontend appelle ensuite `POST /auth/refresh` pour obtenir son access token. Échec : `?auth_error=<code>` (`MICROSOFT_INVALID_STATE`, `MICROSOFT_CANCELLED`, `MICROSOFT_PROVIDER_ERROR`, `MICROSOFT_LOGIN_REFUSED` identique pour email inconnu, non vérifié ou compte désactivé, `SERVER_ERROR`). Liaison réussie : `?microsoft_linked=1` ; échecs de liaison : `MICROSOFT_ACCOUNT_ALREADY_LINKED`, `MICROSOFT_LINK_ALREADY_EXISTS`, `MICROSOFT_LINK_REFUSED`.
- `GET /auth/microsoft/link` (connecté, bearer) : répond **200 `{ authorization_url }`** et pose le cookie de flux lié à l’utilisateur courant ; le frontend navigue ensuite vers cette URL (`window.location.assign`). Pas de 302 ici : la route est appelée en `fetch` avec le bearer token, et un script ne peut pas suivre une redirection cross-origin vers Microsoft (CORS) ; une navigation simple, elle, n’enverrait pas le bearer token. 502 `MICROSOFT_PROVIDER_ERROR` si Microsoft est injoignable.
- `DELETE /auth/microsoft/link` (connecté) : 204 ; 404 `MICROSOFT_LINK_NOT_FOUND` sans lien ; 409 `LAST_LOGIN_METHOD` si le compte n’a pas de mot de passe (Microsoft serait son seul moyen de connexion).
- Sans `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` et `MICROSOFT_TENANT_ID`, ces quatre routes répondent 503 `OAUTH_NOT_CONFIGURED` et l’API démarre normalement. La découverte OpenID est faite au premier usage puis mise en cache (aucun appel réseau au démarrage). Les jetons Microsoft ne sont jamais stockés. Chaque succès et échec est journalisé dans l’audit (`auth.microsoft.*`, raison interne uniquement).

**Configuration Azure (Microsoft Entra ID → Inscriptions d’applications) :**

1. *Nouvelle inscription* : types de comptes pris en charge selon `MICROSOFT_TENANT_ID` (« cet annuaire uniquement » pour un GUID de tenant, « tout annuaire + comptes personnels » pour `common`).
2. *Authentification* → plateforme **Web** → URI de redirection : exactement `MICROSOFT_REDIRECT_URI` (par défaut `http://localhost/api/auth/microsoft/callback` ; en production l’URL HTTPS publique, par exemple `https://<domaine>/api/auth/microsoft/callback`). Aucun flux implicite n’est nécessaire.
3. *Certificats et secrets* → nouveau secret client : sa **valeur** va dans `MICROSOFT_CLIENT_SECRET` (à renouveler avant expiration).
4. *Configuration du jeton* → revendications facultatives de l’**ID token** : ajouter `email` et `xms_edov` (sans `xms_edov`, un compte professionnel n’est jamais rattaché automatiquement par email : l’utilisateur doit lier son compte via `GET /auth/microsoft/link` après une connexion par mot de passe).
5. *Autorisations d’API* : `openid`, `profile`, `email` (Microsoft Graph, délégués ; Azure propose de les ajouter avec la revendication `email`). L’utilisateur y consent à sa première connexion, sauf si un administrateur a accordé le consentement pour tout le tenant (obligatoire quand le tenant interdit le consentement des utilisateurs).
6. *Vue d’ensemble* : « ID d’application (client) » → `MICROSOFT_CLIENT_ID` ; « ID de l’annuaire (locataire) » → `MICROSOFT_TENANT_ID` (production), ou `common` / `organizations` / `consumers` (démo).

Variables : `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID` (GUID ou `common` / `organizations` / `consumers`), `MICROSOFT_REDIRECT_URI` (défaut `http://localhost/api/auth/microsoft/callback`), `FRONTEND_URL` (défaut `http://localhost/`). Avec une autorité multi-tenant, l’émetteur publié par Microsoft contient `{tenantid}` : `openid-client` le remplace par le claim `tid` du jeton, puis le backend vérifie à nouveau que `iss` correspond à `tid` et que le tenant appartient à la population configurée (le GUID exact, pas de compte personnel pour `organizations`, uniquement des comptes personnels pour `consumers`).

**À noter :** la table `refresh_tokens` permet de gérer les sessions renouvelables. Les jetons de réinitialisation sont stockés hachés (SHA-256) dans `password_reset_tokens` (`purpose` = `reset` ou `invitation`) : usage unique, validité de 30 minutes, compteur `failed_attempts` (révocation au 5e corps rejeté). `POST /auth/password/forgot` répond toujours 202, que l'email existe ou non ; `POST /auth/password/reset` répond 204 et révoque toutes les sessions de l'utilisateur.

**Limite actuelle :** le notificateur de réinitialisation est un adaptateur temporaire qui journalise le lien ; aucun email réel n’est envoyé. Le flux de réinitialisation n’est donc pas encore utilisable de bout en bout sans accès au jeton par un autre moyen.

## 2. Utilisateurs et comptes employés

Ces routes couvrent la consultation, la création, la modification et la suppression des utilisateurs.

| Méthode | Route | Fonction |
|---|---|---|
| `GET` | `/users` | Lister les utilisateurs du périmètre (paginé) |
| `POST` | `/users` | Créer un utilisateur, notamment par un manager |
| `GET` | `/users/me` | Récupérer son propre profil |
| `PATCH` | `/users/me` | Modifier son propre profil (`first_name`, `last_name`, `phone_number` uniquement ; tout autre champ → 400) |
| `DELETE` | `/users/me` | Supprimer son compte (anonymisation RGPD, 409 `LAST_ADMIN` pour le dernier admin actif) |
| `GET` | `/users/me/handover` | Équipes dirigées et managers pouvant les reprendre |
| `GET` | `/users/:userId` | Consulter un utilisateur précis |
| `PATCH` | `/users/:userId` | Modifier un utilisateur |
| `PATCH` | `/users/:userId/status` | Réactiver un compte désactivé (`{ "is_active": true }`) |
| `DELETE` | `/users/:userId` | Désactiver un utilisateur (suppression douce, sessions révoquées) |

**`DELETE /users/me` (RGPD) :** en une transaction, le compte est anonymisé (nom « Utilisateur supprimé », email `deleted-<id>@invalid`, téléphone, photo et mot de passe effacés), quitte son équipe, les liaisons Microsoft sont supprimées, tous les refresh tokens révoqués et `is_active` passe à `false`. Pointages, congés et justificatifs sont conservés (obligation légale) et l'action est auditée (`user.self_deleted`). Refus 409 `LAST_ADMIN` si le compte est le dernier administrateur actif. Un compte anonymisé ne peut plus rejoindre d'équipe (409 `ACCOUNT_ANONYMIZED` sur `PATCH /users/:userId`).

**Remplacement d’un manager :** celui qui dirige des équipes envoie `{ "successors": [{ "team_id": 1, "manager_id": 2 }] }`, un remplaçant par équipe, choisi parmi les autres managers actifs (`GET /users/me/handover`). C’est obligatoire s’il en existe un (409 `SUCCESSOR_REQUIRED`, 400 `INVALID_SUCCESSOR`). La proposition (`teams.proposed_manager_id`) ne donne aucun droit : l’équipe reste « à pourvoir » (`needs_manager`, `GET /teams?needsManager=true`) jusqu’à ce qu’un admin la valide ou choisisse quelqu’un d’autre avec `PATCH /teams/:teamId/manager`. Les admins sont prévenus dans tous les cas (audit `team.manager.replacement_requested`, alerte dans l’application ; l’envoi réel d’email reste à implémenter).

**Paramètres utiles pour `GET /users` :** `search`, `role`, `teamId`, `departmentId`, `isActive`, `page` et `limit`.

**Règles d’accès à prévoir :** un employé ne doit accéder qu’à ses propres données, sauf autorisation particulière. Les managers doivent être limités aux équipes dont ils ont la responsabilité. Les administrateurs peuvent disposer d’un accès global.

Pour `DELETE`, une désactivation logique via `is_active` plutôt qu’une suppression physique immédiate peut préserver les historiques de pointage et faciliter l’application d’une politique de conservation des données.

## 3. Départements

La BDD contient une table `departments`. Ces routes permettent d’administrer la structure de l’entreprise.

| État | Méthode | Route | Fonction |
|---|---|---|---|
| ⬜ | `GET` | `/departments` | Lister les départements |
| ⬜ | `POST` | `/departments` | Créer un département |
| ⬜ | `GET` | `/departments/:departmentId` | Consulter un département |
| ⬜ | `PATCH` | `/departments/:departmentId` | Modifier un département |
| ⬜ | `DELETE` | `/departments/:departmentId` | Supprimer un département si les contraintes le permettent |
| ⬜ | `GET` | `/departments/:departmentId/teams` | Lister les équipes d’un département |

## 4. Équipes et membres

Le CRUD des équipes fait partie des fonctionnalités demandées.

| État | Méthode | Route | Fonction | Accès |
|---|---|---|---|---|
| ✅ | `GET` | `/teams` | Lister les équipes (paginé ; filtres `departmentId`, `managerId`, `needsManager`) | employé : sa propre équipe ; manager et admin : toutes |
| ✅ | `POST` | `/teams` | Créer une équipe (`name`, `description`, `department_id`, `id_manager`) | admin |
| ✅ | `GET` | `/teams/:teamId` | Consulter une équipe | membre, manager, admin (sinon 404) |
| ✅ | `PATCH` | `/teams/:teamId` | Modifier le nom ou la description | manager de l’équipe, admin |
| ✅ | `DELETE` | `/teams/:teamId` | Supprimer une équipe sans membre (sinon 409 `TEAM_NOT_EMPTY`) | admin |
| ✅ | `GET` | `/teams/:teamId/members` | Lister les membres (paginé) | manager de l’équipe et admin : profils complets ; autres membres : résumé des collègues actifs |
| ✅ | `GET` | `/teams/:teamId/candidates` | Rechercher les comptes actifs sans équipe (`search`, paginé ; résumés) | manager de l’équipe (employés uniquement), admin |
| ✅ | `POST` | `/teams/:teamId/members` | Ajouter un membre (`{ "user_id": 1 }`, 409 `USER_ALREADY_IN_TEAM`) | manager de l’équipe (employés uniquement), admin |
| ✅ | `DELETE` | `/teams/:teamId/members/:userId` | Retirer un membre | manager de l’équipe, admin |
| ✅ | `PATCH` | `/teams/:teamId/manager` | Remplacer le manager (`{ "id_manager": 1 }`, compte actif de rôle manager) | admin |

Les opérations sur les membres correspondent au champ `users.team_id` de la BDD. Avec ce modèle, un utilisateur ne peut être affecté qu’à une seule équipe à la fois. Le manager d’une équipe n’en est pas automatiquement membre.

Un manager consulte toutes les équipes mais ne modifie que celles qu’il dirige (404 sinon). Les créations, modifications et suppressions d’équipes, ainsi que tout changement de membre ou de manager, sont tracés dans le journal d’audit (`team.*`).

**Schéma :** la table `teams` contient un champ `description` depuis la migration `202612140006-fix-schema-gaps`.

## 5. Plannings et horaires habituels

Cette partie repose sur la table `employee_schedules`, qui enregistre les horaires prévus pour chaque jour de la semaine.

| État | Méthode | Route | Fonction |
|---|---|---|---|
| ⬜ | `GET` | `/users/:userId/schedules` | Consulter le planning d’un employé |
| ⬜ | `POST` | `/users/:userId/schedules` | Ajouter un horaire à son planning |
| ⬜ | `PUT` | `/users/:userId/schedules` | Remplacer l’ensemble du planning hebdomadaire |
| ⬜ | `GET` | `/schedules/:scheduleId` | Consulter un horaire précis |
| ⬜ | `PATCH` | `/schedules/:scheduleId` | Modifier un horaire |
| ⬜ | `DELETE` | `/schedules/:scheduleId` | Supprimer un horaire |

## 6. Pointages : arrivées, départs et historiques

Cette famille couvre l’enregistrement des arrivées et des départs ainsi que la consultation des pointages par l’utilisateur concerné ou par un manager autorisé.

| État | Méthode | Route | Fonction |
|---|---|---|---|
| ⬜ | `POST` | `/time-entries/clock-in` | Enregistrer l’arrivée de l’utilisateur connecté |
| ⬜ | `POST` | `/time-entries/clock-out` | Enregistrer son départ |
| ⬜ | `GET` | `/time-entries` | Lister les pointages selon les droits et les filtres |
| ⬜ | `GET` | `/time-entries/:timeEntryId` | Consulter un pointage précis |
| ⬜ | `PATCH` | `/time-entries/:timeEntryId` | Corriger un pointage avec les autorisations nécessaires |
| ⬜ | `GET` | `/users/:userId/time-entries` | Consulter l’historique d’un employé |

Filtres recommandés pour `GET /time-entries` : `userId`, `teamId`, `from`, `to` et `page`.

Au moment du pointage d’arrivée, le backend doit récupérer le planning applicable et enregistrer les valeurs `scheduled_start_at` et `scheduled_end_at` dans `time_entries`. Ces valeurs sont des copies des horaires prévus au moment du pointage : elles ne doivent pas être modifiées rétroactivement si le planning change.

Pour les corrections de pointage, il est recommandé de conserver une trace d’audit plutôt que d’effacer l’historique.

## 7. Justifications de retard

Cette fonctionnalité s’appuie sur `late_justifications`, avec les statuts `pending`, `approved` et `rejected`.

| État | Méthode | Route | Fonction |
|---|---|---|---|
| ⬜ | `GET` | `/late-justifications` | Lister les justifications accessibles |
| ⬜ | `POST` | `/late-justifications` | Soumettre une justification de retard |
| ⬜ | `GET` | `/late-justifications/:justificationId` | Consulter une justification |
| ⬜ | `PATCH` | `/late-justifications/:justificationId` | Modifier une justification encore modifiable |
| ⬜ | `POST` | `/late-justifications/:justificationId/approve` | Approuver une justification |
| ⬜ | `POST` | `/late-justifications/:justificationId/reject` | Refuser une justification |

La création doit identifier le pointage concerné et le propriétaire du compte à partir des informations authentifiées. Le manager chargé de l’examen ne doit pas être librement choisi par un employé dans le corps de la requête.

## 8. Demandes de congés

Le schéma BDD prévoit une table `leave_requests` pour gérer les demandes de congés. Ces routes permettent d’exploiter cette fonctionnalité.

| État | Méthode | Route | Fonction |
|---|---|---|---|
| ⬜ | `GET` | `/leave-requests` | Lister les demandes accessibles |
| ⬜ | `POST` | `/leave-requests` | Déposer une demande de congé |
| ⬜ | `GET` | `/leave-requests/:requestId` | Consulter une demande |
| ⬜ | `PATCH` | `/leave-requests/:requestId` | Modifier une demande encore en attente |
| ⬜ | `POST` | `/leave-requests/:requestId/cancel` | Annuler une demande selon les règles définies |
| ⬜ | `POST` | `/leave-requests/:requestId/approve` | Approuver une demande |
| ⬜ | `POST` | `/leave-requests/:requestId/reject` | Refuser une demande |

Filtres recommandés pour la liste : `userId`, `reviewerId`, `status`, `leaveType`, `from` et `to`.

Il faut contrôler les dates, le chevauchement des demandes et les permissions du responsable. Une annulation doit modifier le statut en `cancelled` plutôt que supprimer l’historique de la demande.

## 9. Soldes et droits à congés

Cette famille de routes s’appuie sur `leave_balances`, qui stocke les jours acquis et utilisés par personne, type de congé et année.

| État | Méthode | Route | Fonction |
|---|---|---|---|
| ⬜ | `GET` | `/leaves` | Lister les congés |
| ⬜ | `GET` | `/leave/me` | Consulter ses propres congés |
| ⬜ | `GET` | `/users/:userId/leave` | Consulter les congés d’un employé |
| ⬜ | `DELETE` | `/users/:userId/leave/:leaveId` | Supprimer un congé |

La valeur du solde disponible peut être calculée à partir de `entitled_days` et `used_days`. Il faudra définir à quel moment les jours sont considérés comme utilisés : à l’approbation, au début du congé ou après celui-ci.

## 10. Rapports horaires et statistiques

Cette partie couvre les heures quotidiennes et hebdomadaires des employés, les moyennes des équipes ainsi que les rapports globaux de KPI.

| État | Méthode | Route | Fonction |
|---|---|---|---|
| ⬜ | `GET` | `/reports/time-summary` | Obtenir une synthèse horaire filtrée |
| ⬜ | `GET` | `/reports/users/:userId/hours` | Consulter les heures quotidiennes ou hebdomadaires d’un employé |
| ⬜ | `GET` | `/reports/teams/:teamId/average-hours` | Calculer les moyennes quotidiennes et hebdomadaires d’une équipe |
| ⬜ | `GET` | `/reports/kpis` | Obtenir le rapport global de KPI |
| ⬜ | `GET` | `/users/:userId/stats` | Récupérer les statistiques enregistrées pour un employé |
| ⬜ | `GET` | `/stats` | Lister les statistiques selon les droits et les filtres |
| ⬜ | `GET` | `/dashboards/me` | Récupérer les indicateurs du tableau de bord personnel |
| ⬜ | `GET` | `/dashboards/users/:userId` | Récupérer le tableau de bord d’un employé autorisé |
| ⬜ | `GET` | `/dashboards/teams/:teamId` | Récupérer le tableau de bord d’une équipe autorisée |

Pour les rapports horaires, prévoir des filtres cohérents comme `from`, `to`, `groupBy=day|week`, `teamId` et `departmentId`.

### KPI a definir


## 11. Journal d’audit et traçabilité

Cette famille de routes exploite `audit_logs`. Elle est utile pour tracer les actions sensibles : corrections de pointages, validation de congés, changements de rôle et désactivation de comptes.

| État | Méthode | Route | Fonction |
|---|---|---|---|
| ⬜ | `GET` | `/audit-logs` | Renvoie les logs du dernier mois |
| ⬜ | `POST` | `/audit-logs/` | Consulter des événements filtrés (date, type) |

Filtres recommandés : `userId`, `gravity`, `from` et `to`.

## 12. Santé du backend

Ces routes complémentaires facilitent la supervision du service et les contrôles de déploiement.

| État | Méthode | Route | Fonction |
|---|---|---|---|
| ✅ | `GET` | `/health` | Vérifier que le backend répond |
| ✅ | `GET` | `/health/db` | Vérifier que la base de données répond |
| ✅ | `GET` | `/docs` | Consulter la documentation OpenAPI/Swagger |

La route de disponibilité peut notamment vérifier que les dépendances indispensables, comme PostgreSQL, sont accessibles.