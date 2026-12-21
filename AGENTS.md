# Contexte du projet

Time Manager est une application de gestion du temps de travail destinée aux employés, managers et administrateurs. Elle vise à centraliser le pointage, le suivi des heures et la gestion des équipes.

## Carte du dépôt

- `backend/` : API Express, cas d’usage, règles métier et adaptateurs Sequelize.
- `frontend/` : application React et routes/pages de l’interface.
- `shared/contracts/` : schémas Zod et types partagés entre frontend et backend.
- `database/` et `backend/src/infrastructure/sequelize/migrations/` : documentation et migrations de la base.
- `documentation/` : architecture, choix techniques, routes et tests.

## Références selon la tâche

- Choix d’architecture et technologies : [documentation/choix-technos.md](documentation/choix-technos.md).
- Routes backend et leur état : [documentation/routes-backend.md](documentation/routes-backend.md).
- Pages frontend et leur état : [documentation/routes-frontend.md](documentation/routes-frontend.md).
- Contrats partagés : [shared/contracts/README.md](shared/contracts/README.md).
- Base de données et migrations : [database/README.md](database/README.md) et [documentation/schema.dbml](documentation/schema.dbml).
- Tests backend : [documentation/tests.md](documentation/tests.md).
- Architecture générale : [documentation/architechture.md](documentation/architechture.md). Cette vue peut être datée ; consulter le code pour la structure actuelle.

## Parcours de modification classique

### Ajouter ou modifier une route backend

1. Consulter la documentation des routes et repérer une route existante similaire.
2. Suivre la séparation en place : route et validation HTTP, contrôleur, cas d’usage, interface de dépôt et implémentation d’infrastructure. Vérifier également le câblage dans `backend/src/composition-root.ts`.
3. Définir ou réutiliser les contrats dans `shared/contracts/`, puis documenter la route dans OpenAPI et ajouter les tests pertinents.
4. Documenter chaque route avec les annotations OpenAPI dans son fichier de routes et vérifier qu’elle apparaît dans `/api/docs` ; le test `tests/http/api-docs.test.ts` contrôle cette exigence.

### Ajouter ou modifier une page frontend

1. Consulter la documentation des routes et la déclarer dans `frontend/src/routes/router.tsx` avec les protections adaptées.
2. Organiser le code dans `frontend/src/features/<fonctionnalité>/`. Les appels API passent par `frontend/src/lib/api.ts` ; valider les réponses avec les contrats partagés dans le module API de la fonctionnalité.

### Modifier le schéma de données (optionnel)

1. Consulter `database/README.md` et `documentation/schema.dbml`.
2. Créer une nouvelle migration dans `backend/src/infrastructure/sequelize/migrations/`, mettre à jour le modèle Sequelize concerné et les contrats si nécessaire. Les migrations sont la source de vérité du schéma ; ne pas utiliser `sequelize.sync()`.
