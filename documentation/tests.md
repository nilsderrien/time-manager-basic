# Tests du backend

Le backend contient la logique métier : il est testé avec le runner natif de
Node.js (`node:test`, exécuté par `tsx`) et `fetch` pour les tests HTTP. Aucune
dépendance de test supplémentaire.

## Lancer les tests

```bash
# Base PostgreSQL dédiée aux tests (jamais celle de dev : les tables sont vidées)
docker run -d --name tm-test-pg -e POSTGRES_USER=ci -e POSTGRES_PASSWORD=ci \
  -e POSTGRES_DB=ci -p 55432:5432 postgres:16-alpine

cd backend
export DB_HOST=localhost DB_PORT=55432 DB_USER=ci DB_PASSWORD=ci DB_NAME=ci NODE_ENV=test
npm run db:migrate
LOG_LEVEL=silent npm test
```

Sans `DB_HOST` ni `NODE_ENV=test`, les suites qui utilisent la base sont
ignorées (skip) et seuls les tests sans base s'exécutent.

## Types de tests

| Type | Où | Ce qui est vérifié |
| --- | --- | --- |
| Unitaires | `tests/auth/*-command.test.ts`, `tests/auth/microsoft-sign-in-commands.test.ts`, `tests/auth/session-issuer.test.ts`, `tests/auth/password-reset-notifiers.test.ts`, `tests/auth/microsoft-identity.test.ts`, `tests/auth/microsoft-config.test.ts`, `tests/auth/secret-box.test.ts`, `tests/auth/openid-microsoft-provider.test.ts`, `tests/users/*-query.test.ts`, `tests/audit/` | Cas d'usage et services métier avec des fakes en mémoire (`tests/helpers/`) ; adaptateur openid-client contre un faux Microsoft (discovery, JWKS et jetons signés RS256 servis par un `fetch` injecté, sans réseau) |
| HTTP sans base | `tests/auth/*-routes.test.ts` (dont `microsoft-routes.test.ts`), `tests/http/`, `tests/users/users-validation.test.ts` | Routes, middlewares (auth, rôles, validation Zod, CORS, erreurs, 404), Swagger |
| Intégration | `tests/db/`, `tests/auth/login.test.ts`, `sessions.test.ts`, `password-change.test.ts`, `password-reset.test.ts`, `microsoft-sign-in.test.ts`, `tests/users/users-list.test.ts`, `tests/teams/teams-routes.test.ts` | Routes et dépôts sur une vraie base migrée, réversibilité des migrations |
| Contrats | `tests/contracts/` | Schémas Zod partagés avec le frontend |

Chaque fichier de test s'exécute seul (`--test-concurrency=1`) : les suites de
base vident les tables avant chaque test.

## CI

Le job `test-backend` ([`backend-ci.yml`](../.github/workflows/backend-ci.yml))
lance PostgreSQL 16, applique les migrations (up, undo all, up), exécute toute
la suite avec la couverture native de Node.js et publie le rapport LCOV en
artefact. Le résumé du job affiche la couverture des lignes, des branches et
des fonctions ; sous 80 % de lignes, un avertissement est émis.

## Couverture des routes

Statuts testés pour chaque route exposée. Un tiret signifie que le cas ne
s'applique pas à la route (pas de corps, pas de paramètre d'URL, pas de rôle
requis...).

| Route | Nominal | 400 | 401 | 403 | 404 | 409 | Autres |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST /api/auth/login` | oui | oui | oui | - | - | - | email insensible à la casse, compte inactif, audit |
| `POST /api/login` (alias déprécié) | oui | oui | oui | - | - | - | mêmes tests que `/api/auth/login` |
| `POST /api/auth/refresh` | oui | - | oui | - | - | - | rotation, réutilisation, expiration, compte désactivé |
| `POST /api/auth/logout` | oui | - | - | - | - | - | idempotent sans session, audit |
| `POST /api/auth/logout-all` | oui | - | oui | - | - | - | révoque uniquement l'utilisateur courant |
| `GET /api/auth/me` | oui | - | oui | - | - | - | autorisé avec mot de passe temporaire |
| `PATCH /api/auth/password` | oui | oui | oui | - | - | - | mot de passe actuel faux, révocation des autres sessions |
| `POST /api/auth/password/forgot` | 202 | oui | - | - | - | - | route publique ; 202 identique pour email inconnu ou compte désactivé (aucun jeton créé), jeton stocké haché valable 30 min, lien précédent révoqué, audit |
| `POST /api/auth/password/reset` | 204 | oui | - | - | - | - | route publique ; 400 `INVALID_RESET_TOKEN` (inconnu, expiré, déjà utilisé, révoqué, invitation, compte désactivé), sessions révoquées, ancien mot de passe refusé, `must_change_password` remis à false, `failed_attempts` (révocation au 5e corps rejeté) |
| `GET /api/auth/microsoft` | 302 | - | - | - | - | - | route publique ; redirection vers Microsoft, cookie de flux chiffré (HttpOnly, SameSite=Lax, Path=/api/auth/microsoft, 10 min), Microsoft injoignable (302 `auth_error=MICROSOFT_PROVIDER_ERROR`), 503 `OAUTH_NOT_CONFIGURED` |
| `GET /api/auth/microsoft/callback` | 302 | - | - | - | - | - | route publique, toujours une redirection vers le frontend ; connexion par liaison existante et par email vérifié (insensible à la casse), refus identique pour email non vérifié / absent / inconnu et utilisateur désactivé (`MICROSOFT_LOGIN_REFUSED`, aucun compte créé), session comme un login (refresh puis `POST /auth/refresh`), mot de passe temporaire (403 ensuite sur `GET /api/users`), state absent / falsifié / différent, annulation, code refusé, rejeu, erreur inattendue (`SERVER_ERROR`), liaison (`microsoft_linked=1`), compte déjà lié à un autre, utilisateur désactivé pendant la liaison, audit, 503 |
| `GET /api/auth/microsoft/link` | 200 | - | oui | oui | - | - | `{ authorization_url }` et cookie de flux lié à l'utilisateur ; 403 `PASSWORD_CHANGE_REQUIRED` ; 502 `MICROSOFT_PROVIDER_ERROR` ; 503 |
| `DELETE /api/auth/microsoft/link` | 204 | - | oui | - | oui | oui | 404 `MICROSOFT_LINK_NOT_FOUND`, 409 `LAST_LOGIN_METHOD` (compte sans mot de passe), audit, 503 |
| `GET /api/users` | oui | - | oui | oui | - | - | ouvert aux managers et admins ; 403 `PASSWORD_CHANGE_REQUIRED` |
| `POST /api/users` | 501 | oui | oui | oui | - | - | voir justification ci-dessous |
| `GET /api/teams` | oui | oui | oui | - | - | - | employé limité à son équipe, filtres, pagination |
| `POST /api/teams` | 201 | oui | oui | oui | - | - | manager ou département invalide, audit |
| `GET /api/teams/:teamId` | oui | oui | oui | - | oui | - | membre, tout manager, admin |
| `PATCH /api/teams/:teamId` | oui | oui | oui | oui | oui | - | 404 pour le manager d'une autre équipe, audit |
| `DELETE /api/teams/:teamId` | 204 | - | oui | oui | oui | oui | 409 `TEAM_NOT_EMPTY`, audit |
| `GET /api/teams/:teamId/members` | oui | - | oui | - | oui | - | profils complets ou résumés selon l'appelant |
| `GET /api/teams/:teamId/candidates` | oui | - | oui | oui | oui | - | employés seuls pour un manager, recherche |
| `POST /api/teams/:teamId/members` | 201 | oui | oui | oui | oui | oui | une seule équipe, ajouts concurrents, audit |
| `DELETE /api/teams/:teamId/members/:userId` | 204 | - | oui | oui | oui | - | audit |
| `PATCH /api/teams/:teamId/manager` | oui | oui | oui | oui | oui | - | transfert des droits, audit |
| `GET /api/users/me/handover` | oui | - | - | - | - | - | listes vides pour qui ne dirige aucune équipe |
| `DELETE /api/users/me` | 204 | oui | oui | - | - | oui | 409 `LAST_ADMIN` et `SUCCESSOR_REQUIRED`, sortie d'équipe, admins prévenus, validation par l'admin |
| `GET /api/health` | oui | - | - | - | - | - | ne dépend pas de la base |
| `GET /api/health/db` | oui | - | - | - | - | - | 503 si la base est injoignable |
| `GET /api/docs` | oui | - | - | - | - | - | le Swagger documente toutes les routes servies |
| Route inconnue | - | - | - | - | oui | - | 404 `NOT_FOUND` |

Le 409 (conflit de contrainte unique) est testé au niveau du gestionnaire
d'erreurs (`tests/http/error-handler.test.ts`) ; aucune route actuelle ne crée
de ressource unique par son corps. Les doublons de `oauth_accounts` sont
testés dans le dépôt (`tests/db/oauth-account-repository.test.ts` : `null`
au lieu d'une erreur, transaction de l'appelant toujours utilisable grâce au
SAVEPOINT).

Les tests de la connexion Microsoft remplacent seulement le fournisseur
d'identité par `FakeMicrosoftIdentityProvider` (codes à usage unique, contrôle
du state, du PKCE et du nonce) ; le cookie de flux AES-GCM, les dépôts, les
sessions et l'audit sont les vrais.

## Éléments non testés et justification

- **`POST /api/users`** : route réservée qui répond `501 NOT_IMPLEMENTED`
  jusqu'aux cas d'usage utilisateurs (phase 4). Seuls l'authentification, le
  rôle et la validation du corps sont testés ; elle est volontairement absente
  du Swagger tant que le contrat n'existe pas.
- **Seeder de développement** (`seeders/202612140001-development-dataset.ts`) :
  données de démonstration qui refusent de s'exécuter hors
  `NODE_ENV=development` ; ce n'est pas de la logique métier.
- **Envoi réel des emails de réinitialisation** : aucun mailer n'existe encore
  (TODO dans `domain/services/password-reset-notifier.ts`). L'adaptateur de
  remplacement qui journalise une ligne expurgée est testé, et les tests
  d'intégration lisent le jeton via le notificateur en mémoire.
- **Égalité des temps de réponse de `POST /api/auth/password/forgot`** : les
  deux chemins (email connu ou non) font le même travail principal (lecture,
  génération du jeton, une écriture d'audit) mais une mesure de temps serait
  instable en CI ; seule l'identité des réponses est testée.
- **Connexion réelle à Microsoft** : aucun test n'appelle
  login.microsoftonline.com (pas de réseau en CI, pas de compte de test). Le
  protocole est couvert par l'adaptateur openid-client face à un faux
  Microsoft qui signe de vrais ID tokens RS256 (émetteur `{tenantid}` des
  autorités `common` / `organizations` / `consumers`, tenant GUID, nonce,
  audience, expiration, erreurs OAuth). Une vérification manuelle avec une
  vraie inscription Azure reste à faire avant la mise en production (voir
  `documentation/routes-backend.md`).
- **Points d'entrée** (`server.ts`, CLI des migrations) : démarrage du
  processus et lecture des arguments, couverts par la CI (migrations up/undo/up)
  et le build Docker, pas par des tests unitaires.
