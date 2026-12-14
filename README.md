# Time Manager

## Lancer le projet avec Docker

Le dev et la prod partagent la même architecture : un proxy nginx unique sur
`http://localhost` (port `HTTP_PORT`) sert le frontend sur `/` et l'API sur
`/api`. Prérequis : Docker avec Docker Compose v2.

```bash
cp .env.example .env   # puis renseigner les valeurs (voir les commentaires)
```

### Dev

```bash
docker compose up --build
```

`compose.yaml` + `compose.override.yaml` (chargé automatiquement) : hot reload
du backend et du frontend (HMR via le proxy), migrations et jeu de données de
développement au démarrage, PostgreSQL publié sur le port `DB_PORT`.
Comptes de démo : voir `backend/src/infrastructure/sequelize/seeders/`.

### Prod

```bash
docker compose -f compose.yaml -f compose.prod.yaml up -d --build
```

Images compilées, conteneurs non-root, redémarrage automatique, migrations au
démarrage sans seed. `DB_PASSWORD`, `JWT_SECRET` et `JWT_REFRESH_SECRET` sont
obligatoires : la commande échoue s'ils sont absents.

### Arrêter

```bash
docker compose down                                  # dev
docker compose -f compose.yaml -f compose.prod.yaml down   # prod
```

Ajouter `-v` supprime aussi le volume de la base de données.
