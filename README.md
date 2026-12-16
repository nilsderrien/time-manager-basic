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
démarrage sans seed. `DB_PASSWORD` et `JWT_SECRET` sont
obligatoires : la commande échoue s'ils sont absents.

### Connexion Microsoft (optionnelle)

Renseigner `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` et
`MICROSOFT_TENANT_ID` dans `.env` (et, hors local, `MICROSOFT_REDIRECT_URI`
et `FRONTEND_URL`) active `GET /api/auth/microsoft`. Sans ces variables, les
routes Microsoft répondent 503 et le reste de l'application fonctionne.
L'inscription Azure attendue (URI de redirection, revendications `email` et
`xms_edov`) est décrite dans
[`documentation/routes-backend.md`](documentation/routes-backend.md).

### Arrêter

```bash
docker compose down                                  # dev
docker compose -f compose.yaml -f compose.prod.yaml down   # prod
```

Ajouter `-v` supprime aussi le volume de la base de données.
