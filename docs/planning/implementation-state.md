# Plan annuel — État de l’implémentation

## Règle de travail à appliquer à chaque tâche

Pour Plan annuel, respecte docs/planning/annual-plan-spec.md, lis uniquement A et les sections visées, puis docs/planning/implementation-state.md. Inspecte les fichiers pertinents avec recherches ciblées. Réutilise architecture, auth, migrations, composants et conventions existantes. Ne modifie pas un autre module sauf intégration explicitement nécessaire. Pas de dépendance, doublon de tables, données fictives en prod, refactor global, déploiement ou migration prod non autorisés. Préserve les données et vérifie droits club/coach/athlète, cohérence et performances. Implémente la tâche dans le dépôt (pas seulement une proposition), tests ciblés, puis mets à jour l'état avec fichiers/contrats modifiés, tests, étape et blocages. Pour un véritable choix métier bloquant, pose une question précise avant d'inventer. Réponse finale ≤ 8 puces : changements, tests réellement exécutés, résultats, risques/blocages et prochain numéro. Ne colle pas tout le code.

## Étape 2 — Contexte local

- Création de `docs/planning/implementation-state.md` pour conserver la règle du module.
- Vérification du texte intégral et de son unicité dans le dossier local.
- Le dépôt et la spécification `docs/planning/annual-plan-spec.md` sont absents du dossier de travail. Le numéro de la prochaine tâche reste à confirmer.

## Étape 3 — Socle serveur A1–A4, A7 et K · 27 décembre 2026

Le dépôt de référence est `D:\GitHub\DivePlan`. Branche locale `codex/annual-plan-foundation`, base `5f65505`, spec v1.0. Le numéro 3 suit l’étape locale 2. Aucun changement d’interface, de dépendance, de données de production ou de workflow de séance.

### Stockage et décisions

- `db/migrations/0036_annual_plan.sql` et référence `prisma/schema.prisma`. Deux tables. `AnnualPlan` porte le club, le groupe, l’athlète (nul pour un modèle), le modèle actif éventuel et le numéro courant. Les clés étrangères protègent les propriétaires. La suppression physique d’un groupe, athlète ou coach référencé est donc bloquée. Un changement d’adhésion suspend l’accès via l’ancien groupe et sa propagation. Aucun transfert automatique.
- `AnnualPlanRevision` conserve auteur, date, demande, date d’effet et sections locales JSONB. Les objectifs personnels sont distincts des objectifs communs. La clé composite du modèle fige la version effective. La copie garde sa provenance sur la première révision. Un déclencheur interdit UPDATE et DELETE. La clé différée garantit l’existence de la révision courante au commit.
- Les index des clés suffisent aux lectures par ID, aux versions, à la recherche des plans liés et au rejeu. Unicité par modèle actif et athlète, par plan et révision, par plan et demande. Aucune indexation du JSON. RLS sans politique navigateur comme dans 0027. La connexion serveur doit être propriétaire ou disposer du droit de contourner la RLS.
- `src/lib/annual-plan/contracts.ts` définit les schémas Zod stricts. Saison et périodes inclusives, blocs et phases nommés sans chevauchement, semaines civiles dérivées avec premier et dernier segments partiels. La clé de semaine est la date de début du segment. Les dates locales suivent `America/Toronto`. Les semaines du plan ne créent pas de `TrainingWeek`. Les bornes de taille sont techniques, dont 512 Kio par commande, 250 ajouts par publication et 2 000 créneaux par section.
- Les objectifs ont une catégorie, une base éventuellement inconnue, une cible, une unité, une échéance, un statut et une preuve si atteints. Bloc, semaine et évaluation existante facultatifs. Les tests de fondamentaux et les autres entités futures de K restent hors périmètre.

### Contrats serveur

`src/lib/annual-plan/service.ts` expose trois fonctions internes. Toutes passent par `requireFullAccessCoach` comme la route de planification, puis revérifient dans la transaction le compte actif, le coach du groupe, le club et les membres actifs. Aucun accès direct athlète ou administrateur. Un plan individuel requiert un groupe autorisé. Pas de route publique.

1. `readAnnualPlan({ groupId, planId, revision? })` lit la version demandée ou la courante. Utiliser 1 pour le plan initial. Retourne provenance, modes, sections résolues, objectifs individuels, semaines, rapprochements et dates de publication et de vérification. Les données réalisées sont lues au moment de la consultation, y compris pour une ancienne révision.
2. `previewAnnualPublication` reçoit `action=publish`, `groupId`, UUID `planId` et `requestId`, `expected` (0 à la création), `sections` complètes et `add[]` avec `athleteId`, nouvel UUID `planId` et `effectiveFrom`. Renvoie les membres concernés, périodes, surcharges, conflits et une empreinte de confirmation. Les nouveaux membres ne reçoivent aucune révision antérieure. Une date avancée ne recrée pas d’historique.
3. `mutateAnnualPlan` accepte la même publication avec `confirmation`, ou une commande individuelle. `create` prend l’athlète, les sections et les objectifs. `copy` prend l’athlète et une révision source autorisée du même groupe, sans objectifs, événements ou liens d’exécution. `edit` prend `expected`, `changes` et éventuellement `goals`. `detach` prend `expected` et matérialise les valeurs résolues. Chaque commande inclut le contexte et les deux UUID, et renvoie `{ planId, revision }`.

Une surcharge remplace une section entière parmi `structure`, `competitions`, `volumes`, `strength`, `slots`. `{ mode: "CUSTOM", value }` conserve aussi zéro ou une liste vide. `{ mode: "INHERITED" }` retire la surcharge. Omettre la section la laisse inchangée. Les objectifs communs suivent le modèle. Une publication confirmée ajoute une révision à chaque plan rattaché actif. Toute confirmation périmée ou incompatibilité annule le lot. `withTransaction`, verrou sur le groupe, vérification des versions et écritures groupées protègent les mutations. Rejouer la même commande avec les mêmes identifiants rend le reçu initial. Un contenu différent avec la même clé est refusé.

`src/lib/annual-plan/sources.ts` vérifie les références en lots. Un créneau P1/P2 possède un ID stable et au plus une source, `TrainingSession` ou `PlanningEvent` de type `TRAINING_SCHEDULE`. Le lien existant `TrainingSession.planningEventId` permet le rapprochement sans création de séance. Deux liens vers la même séance sont refusés. Les références externes des instantanés sont validées par le service, sans FK qui bloquerait la suppression d’une séance ou d’un événement. Les références devenues inaccessibles sont masquées en lecture. Le service distingue notamment absence, non applicable, inconnu et séance terminée à partir des affectations et états réels. Aucune réplication de Monitoring ni calcul des métriques futures.

### Migration et retour arrière

1. Hors production, comparer le registre et le schéma restauré aux migrations attendues jusqu’à 0035. Vérifier les tables métier et le rôle serveur. Sauvegarder et contrôler les comptes de lignes. Ne rejouer ni le marqueur 0000 ni l’historique Prisma.
2. Exécuter uniquement 0036 si absente, dans une transaction explicite selon le registre SQL existant. Valider tables, clés, RLS et conservation des données avant COMMIT. Aucun remplissage rétroactif. Déployer le service seulement après cette vérification et sur autorisation distincte.
3. Avant validation, ROLLBACK annule la migration. Après validation, revenir à la version applicative précédente et conserver les deux tables et le registre pour préserver les publications. Corriger par migration additive si nécessaire. Aucun DROP automatique.

### Vérifications hors production

- `node --import tsx --test src/lib/annual-plan.test.ts src/lib/current-user-access.test.ts src/lib/coach-planning-assignments.test.ts` — 22 tests réussis. `src/lib/annual-plan.test.ts` utilise PGlite en mémoire, des extraits du schéma historique et des données synthétiques antérieures à 0036. Garde de session et adaptateur transactionnel injectés, SQL du service réel.
- Les 9 tests du socle ont aussi réussi sur PostgreSQL 17.6 local isolé, via `node …/pg-test/real.cjs` (adaptateur temporaire du même banc avec pool pg, plusieurs connexions et délai avant commit). Instance arrêtée. Vérifications du rollback DDL puis de l’application, du rejeu concurrent, de deux écritures concurrentes, d’un lot annulé après conflit, des données préexistantes, de l’héritage et de sa restauration, des dates, copies, dissociations, accès et identifiants interclubs.
- `node node_modules/next/dist/bin/next typegen`, `node node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false`, `node node_modules/eslint/bin/eslint.js src/lib/annual-plan src/lib/annual-plan.test.ts` et `git diff --check` réussis.
- Aucun blocage local. Rôle SQL et registre de l’environnement cible non vérifiés. Aucune migration distante ni publication. Prochain numéro proposé selon la séquence locale **4**, contenu à confirmer.

### Complément de l’étape 3 · A1–A4, A7 et K

La branche `codex/annual-plan-foundation` contenait déjà le socle dans `0af5bf9`. Ce complément reste dans la même étape. Il conserve les deux tables, les index et la migration additive 0036. Aucun nouveau DDL, changement Prisma, écran, endpoint, paquet du projet ou traitement de données réalisées.

- `src/lib/annual-plan/contracts.ts` et `service.ts` partagent le filtrage par date d’effet entre lecture, copie et dissociation. Les créneaux, volumes, focus et objectifs communs antérieurs au rattachement ne sont pas matérialisés. Pour un plan issu du groupe, même après dissociation, la date d’effet ne recule jamais. Le service consulte la révision 1 par clé primaire pour distinguer ce cas d’un plan autonome. La structure complète de saison et la numérotation des semaines restent communes. Une semaine entamée reste visible, sans charge de semaine antérieure à l’arrivée.
- Les signatures des trois services restent identiques. La transaction vérifie aussi que l’adresse du compte correspond à celle validée par `requireFullAccessCoach`. La limite de 512 Kio s’applique également à la lecture. Une prévisualisation devient périmée si un plan concerné est modifié entre-temps.
- `src/lib/annual-plan/sources.ts` contrôle les deux côtés du lien séance–événement par lots, y compris pour un ID direct de séance. Un lien vers une séance hors contexte est refusé en écriture et masqué en lecture (`UNAVAILABLE`). La recherche inverse utilise l’unicité existante de `TrainingSession.planningEventId`. Un créneau de groupe sans affectation donne `NOT_APPLICABLE` sans identifiant d’exécution. Après dissociation, ce créneau conserve son ID et son contenu avec l’état `UNLINKED`. Les révisions précédentes restent intactes.
- Une annulation ou une date incohérente empêche de valider le lien. Les annulations du modèle antérieures à l’arrivée ne bloquent plus une modification individuelle ou une dissociation. En lecture, une complétion attestée reste `COMPLETED` même si la séance a été annulée ultérieurement. Le champ `status` reflète l’état actuel de la séance. Aucune mutation de Séances ou Monitoring.

**Vérifications réalisées hors production** dans `src/lib/annual-plan.test.ts` et les suites connexes

- `node --import tsx --test src/lib/annual-plan.test.ts src/lib/current-user-access.test.ts src/lib/coach-planning-assignments.test.ts` — 27 tests réussis, dont 14 pour le socle. PGlite vierge, schéma historique ciblé, données synthétiques chargées avant 0036, garde de session injectée.
- `node …/real.cjs` — les 14 tests du socle réussis sur PostgreSQL portable 17.6, uniquement sur la boucle locale. Adaptateur temporaire hors dépôt avec pool pg et délai avant validation. Trois attentes de verrou observées avec `pg_blocking_pids` pour le rejeu, deux dissociations et la course publication–personnalisation. Instance arrêtée.
- Ces deux passages vérifient aussi le rollback de 0036, son application sur données présentes, le refus d’une révision courante inexistante au commit, les lectures RLS sans politique avec un rôle temporaire doté de SELECT, l’isolation interclubs et les ID de plans, copies, évaluations, séances et événements. Les données de référence de la séance, de sa complétion et de son événement sont comparées avant et après.
- `node node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false`, `node node_modules/eslint/bin/eslint.js src/lib/annual-plan src/lib/annual-plan.test.ts` et `git diff --check` réussis.

**Migration et retour arrière** — procédure 0036 ci-dessus inchangée. Si 0036 figure déjà au registre, ne rien réappliquer. Pour annuler ce complément, rétablir la version précédente des services en conservant toutes les révisions. Aucune base distante consultée. Le rôle SQL, le registre et le schéma de la cible restent à vérifier avant toute application autorisée. Prochain numéro proposé **4**.
