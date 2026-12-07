# Time Manager

Application web de pointage pour les ressources humaines de Trinity Market : les employés pointent leurs arrivées et départs, les managers suivent leur équipe et valident les justifications de retard, les administrateurs gèrent les comptes.

Projet EPITECH MSc 1 (T-DEV-700), réalisé en groupe de 5.

## Lancer le projet

Seul **Docker** est nécessaire (Docker Desktop ou OrbStack sous macOS, Docker Desktop sous Windows, Docker Engine sous Linux). Aucun fichier de configuration n'est à créer.

```bash
git clone https://github.com/nilsderrien/time-manager-basic.git
cd time-manager-basic
docker compose up --build
```

Le premier démarrage prend une à deux minutes (téléchargement des images et installation des dépendances). Le projet est prêt quand les logs affichent `Backend listening on port 3000` et l'adresse de Vite.

| Service | Adresse |
| --- | --- |
| Application (frontend) | http://localhost:5173 |
| API (backend) | http://localhost:3000/api |
| Documentation de l'API (Swagger) | http://localhost:3000/api/docs |
| État de l'API et de la base | http://localhost:3000/api/health/db |
| PostgreSQL | `localhost:5432` |

Pour arrêter : `Ctrl+C`, puis `docker compose down`. Pour repartir d'une base vide : `docker compose down -v`.

### Données de démonstration

Au premier démarrage, la base est remplie automatiquement avec un jeu de données de démo (`database/populate.sql`) :

| Nom | E-mail | Rôle |
| --- | --- | --- |
| Alice Martin | alice.martin@example.com | admin |
| Bruno Durand | bruno.durand@example.com | manager de l'équipe Backend |
| Chloé Petit | chloe.petit@example.com | employée |
| David Leroy | david.leroy@example.com | employé |

Ces comptes n'ont pas de mot de passe : la connexion se fera via Microsoft ou par réinitialisation du mot de passe, une fois l'authentification terminée.

### Version production

```bash
docker compose -f docker-compose.prod.yml up --build -d
```

L'application est alors servie sur http://localhost (port 80) derrière un reverse proxy nginx : le backend est compilé, le frontend est servi en fichiers statiques et la base n'est pas exposée hors du réseau Docker. Aucune donnée de démo n'est chargée.

### Configuration (facultatif)

Toutes les variables ont une valeur par défaut adaptée à la démo. Pour les changer (en particulier les mots de passe et les secrets JWT en vraie production), copier `.env.example` en `.env` et modifier les valeurs. Le fichier `.env` n'est jamais versionné.

## Stack technique

| Partie | Technologies |
| --- | --- |
| Frontend | React 19, Vite, React Router, Axios |
| Backend | Node.js 22, Express 5, TypeScript, Swagger |
| Contrats partagés | Zod (schémas et types communs au backend et au frontend) |
| Base de données | PostgreSQL 16 |
| Authentification (en cours) | JWT avec refresh tokens, OAuth2 Microsoft |
| Infrastructure | Docker, Docker Compose, nginx |
| Qualité | Biome (lint et format), tests Node, pa11y (accessibilité), GitHub Actions |

Les choix sont détaillés dans [`documentation/choix-technos.md`](documentation/choix-technos.md).

## Organisation du dépôt

Le dépôt est un monorepo npm avec trois workspaces : `backend`, `frontend` et `shared/contracts`.

```
.
├── backend/              API Express en TypeScript (src/, tests/)
├── frontend/             Application React (src/features/ : auth, time, teams, users, kpi)
├── shared/contracts/     Schémas Zod partagés entre backend et frontend
├── database/             init.sql (schéma) et populate.sql (données de démo)
├── nginx/                Configuration du reverse proxy de production
├── documentation/        Architecture, schéma de BDD, routes, choix techniques
├── .github/              Workflows CI/CD et modèle de pull request
├── docker-compose.yml        Environnement de développement
└── docker-compose.prod.yml   Environnement de production
```

Documentation utile :

- Schéma de la base : [`documentation/schema.dbml`](documentation/schema.dbml) et [`database/README.md`](database/README.md)
- Contrats partagés : [`shared/contracts/README.md`](shared/contracts/README.md)
- Routes de l'API : [`documentation/routes-backend.md`](documentation/routes-backend.md)
- Routes du frontend : [`documentation/routes-frontend.md`](documentation/routes-frontend.md)
- Workflows GitHub Actions : [`.github/workflows/README.md`](.github/workflows/README.md)

## Commandes utiles

Depuis la racine, après `npm install` (Node.js 22) :

| Commande | Rôle |
| --- | --- |
| `npm run build` | Compile les contrats, le backend et le frontend |
| `npm test` | Lance les tests du backend |
| `npm run dev --workspace time-manager-backend` | Démarre le backend en mode développement |
| `npm run dev --workspace time-manager-frontend` | Démarre le frontend en mode développement |
| `npm run lint --workspace <workspace>` | Vérifie le code avec Biome |
| `npm run test:a11y --workspace time-manager-frontend` | Lance le contrôle d'accessibilité pa11y |

## Contribuer

- `main` correspond à la production et `dev` à la préproduction.
- Chaque ticket Jira a sa branche, créée depuis `dev` : `feat/KAN-xx-description` (ou `fix/…`).
- Les messages de commit suivent la forme `feat: …`, `fix: …`, `refactor: …`.
- Chaque pull request part vers `dev`, utilise le modèle fourni et doit être relue par un autre membre de l'équipe : personne ne valide sa propre PR.
- Seule `dev` peut être fusionnée dans `main` (vérifié automatiquement par la CI).
- La CI (typecheck, Biome, tests, build, accessibilité, audit des dépendances, build Docker) doit passer avant la fusion.

## Équipe

| Membre | Rôle |
| --- | --- |
| Nans Mattia | Sécurité et authentification, Docker, déploiement, gestion de projet |
| Nils Derrien | Socle backend (Express, Swagger, Zod), CI/CD GitHub Actions, journal d'audit |
| Samir Houssaini | Frontend React, tableaux de bord et KPI, tokens JWT |
| Louis Pais | Pointage et congés, OAuth2 Microsoft, MFA, tests |
| Evan Bertin | Base de données, gestion des utilisateurs et des équipes |
