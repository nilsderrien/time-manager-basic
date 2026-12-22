# règles de pointage et d’historique des calendriers

> **Périmètre du document.** Ce document prépare KAN-60 : il rassemble les
> règles de calcul des heures, les cas limites à tester et les décisions de
> conception concernant l’historique des calendriers.
> Les astreintes sont hors périmètre : elles seront traitées dans KAN-151,
> dont les spécifications restent à définir.
> Les choix confirmés sont séparés des points à trancher : aucune proposition
> encore ouverte ci-dessous ne doit être considérée comme une règle métier
> validée.

## Contexte du dépôt

- La table `employee_schedules` contient actuellement une ligne par employé et
  jour de semaine, avec une heure de début et de fin. La contrainte unique
  `(user_id, day_of_week)` signifie qu’une modification remplace la valeur
  précédente ; `updated_at` ne suffit pas à reconstruire les versions passées.
- La table `time_entries` conserve les instants d’arrivée et de départ, une date
  métier Europe/Paris et une copie du planning. Les champs de cette copie sont
  actuellement obligatoires, alors qu’un pointage sans planning doit être
  possible selon la décision ci-dessous.
- Un index unique partiel PostgreSQL, `time_entries_one_open_per_user`,
  garantit déjà au plus un pointage ouvert par employé, y compris en cas de
  requêtes concurrentes.
- Le journal `audit_logs` est append-only et permet de conserver l’acteur,
  l’horodatage, la cible et un résumé JSONB avant/après.

Références : [schéma DBML](./schema.dbml),
[migration de pointage et planning](../backend/src/infrastructure/sequelize/migrations/202612140002-create-scheduling-and-time-tracking.ts),
[modèle de pointage](../backend/src/infrastructure/sequelize/models/time-entry.model.ts),
[modèle de journal d’audit](../backend/src/infrastructure/sequelize/models/audit-log.model.ts).

## Décisions confirmées

### Calendriers et historique

- Un calendrier peut être modifié pour des périodes passées ou futures.
- Un calendrier porte une date de publication, un début d’application et une
  fin d’application optionnelle. Ces dates comportent une heure.
- L’heure par défaut proposée pour les dates de calendrier est **01:00,
  Europe/Paris**.
- Deux calendriers d’un même employé ne doivent pas s’appliquer simultanément.
- Les modifications de calendrier doivent être conservées dans les journaux
  en base afin d’identifier leur source et de reconstruire les valeurs
  précédentes.
- La publication et la modification doivent permettre d’identifier l’acteur.
  La date de publication doit être distincte de la date d’effet : la première
  indique quand le changement a été enregistré, la seconde quand il s’applique.
- Pour calculer un retard passé, le système doit retrouver le calendrier
  de référence et la source de cette valeur. Les données nécessaires au calcul
  doivent être consultables directement ; il ne faut pas dépendre uniquement
  d’une relecture de tous les événements d’audit.

### Calendrier de référence d’un pointage

- À l’arrivée, le système sélectionne le calendrier actif à l’instant exact du
  pointage.
- Ce calendrier reste la référence de ce pointage jusqu’au départ, même si sa
  période d’application se termine entre-temps et qu’un autre calendrier
  commence. Le nouveau calendrier est ignoré pour ce pointage.
- Si aucun calendrier n’est actif à l’arrivée, aucun calendrier qui commence
  pendant ce pointage ne devient sa référence.
- Le pointage doit conserver la référence ou l’instantané du calendrier choisi,
  afin que son origine reste identifiable.
- Cette règle concerne le calendrier de référence du pointage. Elle n’empêche
  pas de répartir la durée réellement travaillée entre les jours locaux lors
  des totaux quotidiens.

### Calcul des heures

- La durée est calculée côté serveur dans une fonction utilitaire dédiée.
- La durée représente le temps réel écoulé entre les instants de pointage, et
  non une soustraction naïve d’heures locales.
- Le fuseau métier pour les dates et les jours travaillés est
  **Europe/Paris**.
- Les pointages qui traversent minuit doivent répartir les heures entre les
  jours concernés.
- Les journées de changement d’heure doivent produire une durée réelle exacte.
- Les semaines et années sont regroupées selon le calendrier ISO.
- Un jour sans planning ou couvert par un congé approuvé ne génère pas de
  retard.
- Les heures réellement pointées ces jours-là sont conservées ; leur
  classification comme heures supplémentaires suit la règle à définir dans
  KAN-60.

### Anomalie de départ oublié

- Un pointage encore ouvert **24 heures après l’instant d’arrivée** est signalé
  comme une anomalie dans le résumé. Le seuil est une durée écoulée, pas un
  changement de date locale.
- Le système ne doit ni fabriquer un départ ni plafonner automatiquement la
  durée à 24 heures.
- La correction est effectuée par un manager selon le workflow de KAN-58.
- La durée à inclure dans les totaux tant que le pointage reste ouvert doit
  encore être décidée (voir « Points à trancher »).

### Attribution des actions de pointage

Pour chaque arrivée et chaque départ, il faut distinguer :

- l’employé auquel appartient le pointage ;
- l’acteur qui a enregistré l’arrivée ou le départ.

Un pointage effectué par l’employé lui-même conserve le même utilisateur comme
employé et comme acteur. Pour une action déléguée, l’acteur provient du token
authentifié et l’employé cible est identifié séparément.

Un manager peut enregistrer l’arrivée et le départ d’un employé de ses équipes.
Le pointage reste attribué à cet employé, et l’action du manager est traçable.
Un admin peut pointer pour lui-même.

## Cas à couvrir par les tests KAN-60

Chaque cas métier ci-dessous doit être couvert par des tests unitaires du
service de calcul et par les tests d’intégration PostgreSQL pertinents.

| Cas | Résultat attendu |
|---|---|
| Pointage traversant minuit | Répartition de la durée entre les deux jours locaux, sans perte ni double comptage |
| Passage à l’heure d’été (mars) | Durée calculée à partir du temps réel écoulé |
| Passage à l’heure d’hiver (octobre) | Durée calculée à partir du temps réel écoulé, y compris l’heure répétée |
| Jour sans planning | Aucun retard ; durée réelle conservée |
| Jour couvert par un congé approuvé | Aucun retard ; durée réelle conservée |
| Pointage encore ouvert pendant 24 heures | Anomalie signalée après 24 heures écoulées ; aucune fermeture ou durée plafonnée artificiellement |
| Changement de semaine ISO | Affectation à la bonne semaine ISO |
| Changement d’année ISO | Utilisation de l’année ISO, qui peut différer de l’année civile |
| Deux arrivées simultanées pour le même employé | Une seule arrivée est créée ; l’autre reçoit un conflit, sans second pointage ouvert |
| Historique des calendriers | La valeur applicable à une période passée et son auteur/source sont retrouvables après une modification |
| Changement de calendrier pendant un pointage ouvert | Le pointage conserve le calendrier actif à l’arrivée ; celui qui débute avant le départ ne le remplace pas |
| Chevauchement de calendriers | Deux calendriers applicables simultanément au même employé sont refusés |

Le ticket API associé doit en plus tester les arrivées et départs nominaux,
les réponses 409 lorsqu’un pointage est déjà ouvert ou lorsqu’aucun pointage
n’est ouvert, ainsi que les périmètres de lecture par rôle.

## Contrat API associé (rappel)

Le ticket de pointage associé prévoit les routes suivantes sous `/api` :

- `POST /time-entries/clock-in` : enregistre l’arrivée à l’heure du serveur ;
  aucun horodatage fourni par le client ne fait autorité.
- `POST /time-entries/clock-out` : ferme le pointage ouvert à l’heure du
  serveur.
- Un second pointage d’arrivée lorsque l’employé en a déjà un ouvert répond
  `409`. Un départ sans pointage ouvert répond également `409`.
- `GET /time-entries` est paginé et respecte le périmètre : employé, ses
  pointages ; manager, ses équipes ; admin, tous. Les filtres prévus sont
  `userId`, `teamId`, `from` et `to`.
- `GET /time-entries/:id` applique le même périmètre ; un pointage hors
  périmètre répond `404`.
- Les actions déléguées doivent vérifier que le manager peut agir sur l’employé
  cible. L’identité de l’acteur ne vient jamais du corps de la requête.

## Points à trancher avant l’implémentation

1. **Pointage encore ouvert dans les totaux** : exclure sa durée jusqu’à la
   correction, ou afficher la durée écoulée à titre provisoire sans la
   considérer comme définitive.
2. **Heures supplémentaires** : définir le calcul pour un jour sans planning et
   un jour de congé approuvé, sans en déduire une règle à partir de la seule
   absence de retard.
3. **Dates d’effet** : préciser si les intervalles sont début inclus/fin exclue
   (`[début, fin)`) ou si la fin est inclusive. L’intervalle semi-ouvert est
   proposé pour enchaîner des calendriers sans chevauchement.
4. **Chevauchement** : préciser si l’absence de chevauchement s’applique par
   employé, et garantir cette règle en base en plus de la validation applicative.
5. **Pointages délégués** : confirmer si un admin peut aussi enregistrer des
   pointages pour d’autres employés, et si un manager peut pointer pour
   lui-même.
6. **Filtres `from` et `to`** : définir s’ils représentent des dates
   Europe/Paris ou des instants ISO-8601, et si le filtrage porte sur le jour
   d’arrivée ou sur le chevauchement avec la période. Cette décision a été
   reportée à KAN-60.
7. **Modification rétroactive d’un calendrier déjà référencé** : confirmer si
   elle change le calendrier de référence des pointages déjà enregistrés et
   entraîne le recalcul des retards, tout en conservant la référence initiale
   dans l’historique.
8. **Données existantes** : définir la date d’effet initiale des lignes
   `employee_schedules` lors de la migration. `updated_at` indique uniquement
   la dernière modification connue et ne permet pas de déduire l’historique
   antérieur.

## Dépendances et hors périmètre

- KAN-151 portera les astreintes ; aucune règle d’astreinte ne doit être
  supposée pour le moment.
- Ce document ne définit pas les règles détaillées des rapports ni leur
  interface ; il fixe les invariants de calcul dont ces rapports dépendront.
