# Architecture du projet

Le projet est organisé en plusieurs parties afin de séparer le frontend, le backend, la base de données et la configuration technique.

```text
.
├── backend/
├── frontend/
├── documentation/
├── nginx/
├── compose.yaml
├── compose.override.yaml
└── compose.prod.yaml
```

## Backend

Le dossier `backend/` contient l'API et la logique applicative.

* `src/commands/` : commandes qui représentent les actions pouvant modifier les données.
* `src/queries/` : requêtes utilisées pour récupérer les données.
* `src/controllers/` : gestion des requêtes HTTP et des réponses de l'API.
* `src/usecases/` : logique métier et orchestration des actions.
* `src/schemas/` : schémas Zod utilisés pour valider les données reçues ou manipulées par l'API.
* `src/infrastructure/sequelize/` : instance Sequelize partagée, configuration par environnement, modèles et associations, migrations et seeders (voir ci-dessous).
* `tests/` : tests du backend, organisés par fonctionnalité.
* `Dockerfile` : image Docker du backend.

Les schémas Zod utilisés comme contrats entre le frontend et le backend peuvent être placés dans un espace partagé du projet, par exemple `shared/` ou dans un package dédié si le projet évolue vers une organisation en monorepo.


### Base de données et migrations

* Le schéma PostgreSQL est décrit dans `documentation/schema.dbml` et créé **uniquement par des migrations** (`src/infrastructure/sequelize/migrations/`). `sequelize.sync()` n'est jamais utilisé.
* Les migrations et les seeders sont écrits en TypeScript et exécutés par **Umzug** (le moteur de sequelize-cli) : sequelize-cli ne charge que du CommonJS alors que le backend est en ESM. Ils partagent l'instance Sequelize et la configuration de l'application.
* Les migrations exécutées sont tracées dans la table `SequelizeMeta`, les seeders dans `SequelizeData`.
* Au démarrage du conteneur backend, les migrations en attente sont appliquées ; le jeu de données de développement n'est chargé que si `NODE_ENV=development`. La CI applique les migrations (aller, retour complet, aller) avant les tests.
* Les modèles excluent par défaut les données sensibles (`users.password`, `token_hash`).
* Commandes et procédure détaillée : `database/README.md`.

## Frontend

Le dossier `frontend/` contient l'application React.

* `src/components/` : composants réutilisables.
* `src/pages/` : pages de l'application.
* `src/services/` : communication avec l'API et services frontend.
* `Dockerfile` : image Docker du frontend.

## Documentation

Le dossier `documentation/` contient la documentation technique du projet.

* `architecture.md` : organisation et architecture du projet.
* `schema.dbml` : définition du schéma de la base de données.

## Nginx

Le dossier `nginx/` contient la configuration du reverse proxy, point d'entrée unique en dev comme en prod : `templates/default.conf.template` envoie `/api/` au backend et le reste au frontend (seul l'upstream du frontend change : Vite en dev, nginx statique en prod). `frontend.conf` est la configuration du nginx qui sert le build du frontend en prod.

## Docker Compose

`compose.yaml` décrit le socle commun (PostgreSQL, backend, frontend, proxy, réseaux et volume). Deux overlays l'adaptent : `compose.override.yaml` pour le dev (chargé automatiquement, hot reload, seed) et `compose.prod.yaml` pour la prod (images compilées, redémarrage automatique, secrets obligatoires). Les commandes sont dans le `README.md` à la racine.
