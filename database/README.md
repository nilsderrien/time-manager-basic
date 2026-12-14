# Base de données : migrations et seeders

Le schéma PostgreSQL est géré **uniquement par les migrations Sequelize** du
backend. Il n'y a plus de script SQL d'initialisation (`init.sql`) ni de
`populate.sql` : `sequelize.sync()` n'est jamais appelé.

| Élément | Emplacement |
|---|---|
| Instance Sequelize partagée | `backend/src/infrastructure/sequelize/sequelize.ts` |
| Configuration (variables `DB_*`) | `backend/src/infrastructure/sequelize/config.ts` |
| Migrations (ordre dans `index.ts`) | `backend/src/infrastructure/sequelize/migrations/` |
| Seeders de développement | `backend/src/infrastructure/sequelize/seeders/` |
| Modèles et associations | `backend/src/infrastructure/sequelize/models/` |
| CLI (Umzug) | `backend/src/infrastructure/sequelize/cli.ts` |

Les migrations exécutées sont enregistrées dans la table `SequelizeMeta`, les
seeders dans `SequelizeData` : chacun ne s'exécute qu'une fois par base.

## Variables d'environnement

`DB_HOST` (défaut `localhost`), `DB_PORT` (défaut `5432`), `DB_USER`,
`DB_PASSWORD`, `DB_NAME`, `DB_SSL=true` pour une base distante en TLS, et
`NODE_ENV` (`development`, `test` ou `production`). En production,
`DB_USER`, `DB_PASSWORD` et `DB_NAME` sont obligatoires.

## Avec Docker Compose

Rien à faire : au démarrage, le conteneur backend applique les migrations en
attente, puis charge le jeu de données de développement si
`NODE_ENV=development` (overlay dev `compose.override.yaml`). En production
(`compose.prod.yaml`), seules les migrations sont appliquées. En dev, PostgreSQL
est publié sur le port `DB_PORT` de l'hôte pour les outils locaux.

> **Base créée avec l'ancien `init.sql`** : elle n'a pas de table
> `SequelizeMeta` et la première migration échouera (`type "user_role" already
> exists`). Si ces données de dev peuvent être perdues, recréer le volume une
> seule fois : `docker compose down -v` puis `docker compose up --build`.

## Commandes (depuis `backend/`)

| Commande | Effet |
|---|---|
| `npm run db:migrate` | Applique les migrations en attente |
| `npm run db:migrate:status` | Liste les migrations exécutées et en attente |
| `npm run db:migrate:undo` | Annule la dernière migration |
| `npm run db:migrate:undo:all` | Annule toutes les migrations (schéma vide) |
| `npm run db:seed` | Charge les seeders en attente (**development uniquement**) |
| `npm run db:seed:undo` | Supprime les données des seeders (development uniquement) |
| `npm run db:reset` | Seeders et migrations annulés, puis réappliqués (development uniquement) |

En production, annuler une migration est refusé sauf avec
`ALLOW_MIGRATION_UNDO=true`.

Exemple dans le conteneur de dev :

```bash
docker compose exec backend npm run db:migrate:status
docker compose exec backend npm run db:reset
```

Exemple en local, avec PostgreSQL exposé sur le port du `.env` (Git Bash) :

```bash
cd backend
DB_HOST=localhost DB_PORT=5432 DB_USER=timemanager DB_PASSWORD=... DB_NAME=timemanager \
NODE_ENV=development npm run db:migrate
```

## Comptes de développement

Le seeder crée `alice.martin@example.com` (admin), `bruno.durand@example.com`
(manager), `chloe.petit@example.com` et `david.leroy@example.com` (employés),
tous avec le mot de passe `Password123!`.

## Tests avec une base

Deux familles de tests utilisent PostgreSQL, toutes ignorées sans `DB_HOST`
(le `npm test` sans base reste vert) :

- les tests en transaction annulée (`tests/db/models.test.ts`,
  `database-errors.test.ts`, `audit-log.test.ts`...) : ils ne laissent aucune
  donnée et demandent seulement `DB_HOST` ;
- les suites qui utilisent `useTestDatabase()` (`tests/helpers/database.ts`,
  par exemple `tests/auth/login.test.ts`) : elles appliquent les migrations
  avant la suite puis **vident toutes les tables avant chaque test**
  (`TRUNCATE ... RESTART IDENTITY CASCADE`). Elles exigent en plus
  `NODE_ENV=test` et ne doivent tourner que sur une base dédiée aux tests.

Les fichiers de test s'exécutent un par un (`--test-concurrency=1`). Les
helpers `tests/helpers/` créent des utilisateurs par rôle (`loginAs`,
`loginAllRoles`) et renvoient des clients authentifiés (`client.get(...)`,
`client.patch(...)` avec `Authorization: Bearer`).

Pour lancer tous les tests sur une base jetable :

```bash
docker run -d --name tm-pg-test -e POSTGRES_USER=tm -e POSTGRES_PASSWORD=tm -e POSTGRES_DB=tm -p 55432:5432 postgres:16-alpine
cd backend
export DB_HOST=localhost DB_PORT=55432 DB_USER=tm DB_PASSWORD=tm DB_NAME=tm NODE_ENV=test
npm run db:migrate && npm test
docker rm -f tm-pg-test
```

## Ajouter une migration

1. Créer `backend/src/infrastructure/sequelize/migrations/<AAAAMMJJNNNN>-<description>.ts`
   qui exporte un objet `Migration` (`name`, `up`, `down`), en s'inspirant des
   migrations existantes (`inTransaction`, SQL statique uniquement).
2. L'ajouter **à la fin** du tableau de `migrations/index.ts`.
3. Ne jamais modifier une migration déjà appliquée : en créer une nouvelle.
4. Mettre à jour `documentation/schema.dbml` et le modèle correspondant.
