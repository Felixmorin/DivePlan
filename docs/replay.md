# DivePlan Replay

## Architecture

Replay réutilise l’authentification serveur, les groupes du coach, le client PostgreSQL transactionnel, le fuseau America/Toronto et la vue `AthleteDiveRepetition`. Aucun volume prévu n’est compté comme réalisé.

- `src/lib/replay/model.ts` : schéma versionné, configurations typées et migration implicite des anciens JSON par valeurs par défaut.
- `src/lib/replay/calculations.ts` : calculs purs de durée observée et de progression.
- `src/lib/replay/statistics.ts` : lecture des données historiques et agrégation par période.
- `src/components/replay/registry.tsx` : registre des 17 types, schémas, validation, édition, rendu, variantes et clé de calcul.
- `src/app/coach/replay/actions.ts` : campagnes, sauvegardes optimistes, modèles, mutations groupées, duplication, publication et suivi.
- `src/app/api/replay/media/[id]/route.ts` : médias authentifiés, contrôle d’origine, taille et signature des fichiers, réponses privées sans cache partagé.

Les stories sont conservées dans le JSON versionné de chaque brouillon, plutôt que dans une table par story. Une publication possède une copie JSON indépendante. Modifier un brouillon n’altère donc jamais la version publiée.

## Parcours coach

Le studio propose les campagnes, les filtres par nom/groupe/statut, les compteurs, une bibliothèque de stories avec miniatures et un assistant en quatre étapes : informations, sélection, modèle ordonné et génération. La disponibilité est vérifiée sur la période choisie. Une date de publication prévue reste une proposition et ne déclenche jamais une publication pendant la génération.

L’éditeur affiche les miniatures, le rendu 9:16 et les paramètres. Sur téléphone, des onglets donnent accès aux stories horizontales, à l’aperçu et au panneau de configuration. Réordonnancement tactile via boutons et glisser-déposer sur ordinateur, ajout/suppression/masquage, configuration des textes, sources, périodes, plongeons, hauteurs, classements, couleurs, variantes, animations, médias et valeurs manuelles sont disponibles.

Les acquisitions distinguent essai, apprentissage et maîtrise avec validation explicite du coach. Les profils sont symboliques. Les objectifs comprennent un objectif principal libre et trois objectifs secondaires au maximum. Le coach peut choisir les dimensions du graphique physique et les statistiques de la carte finale.

La sauvegarde automatique utilise un numéro de révision : un conflit refuse l’écrasement d’un autre onglet. Les erreurs restent affichées et la sauvegarde peut être relancée. Les sorties avec modifications en attente sont protégées.

Les modèles retirent les valeurs et les médias personnels. Leur application conserve les contenus individuels tout en appliquant l’ordre et les paramètres visuels. Les changements groupés de thème et l’ajout d’une story commune présentent les athlètes et les modifications avant confirmation. La régénération préserve les valeurs manuelles. Une duplication copie les brouillons et les médias privés vers de nouvelles identités, sans publier ni conserver une autorisation d’export.

## Publication et expérience athlète

La confirmation présente les athlètes, les stories, les données manquantes, les valeurs manuelles et les messages du coach. La publication individuelle ou groupée est transactionnelle. La planification utilise une date de disponibilité filtrée côté serveur, sans dépendance à un cron. Une nouvelle version remplace la version active ; un retrait coupe également l’accès à ses médias.

Le rendu de prévisualisation et celui de l’athlète utilisent les mêmes composants. Le lecteur comporte progression, navigation clavier, tap et swipe, pause par appui prolongé, lecture automatique facultative, plein écran, reprise et relecture. Les compteurs, trajectoires, classements, graphiques et particules dorées respectent reduced-motion ; un mode sans animation est disponible.

Une bannière apparaît sur l’accueil lorsqu’une publication est disponible. L’historique présente les campagnes publiées du compte connecté. Seule l’ouverture effective d’un Replay enregistre une consultation.

L’export PNG de la carte finale est volontaire et désactivé par défaut. Le coach choisit le nom visible et les statistiques. Pour les mineurs, la publication force l’export à rester désactivé sans attestation de consentement du représentant légal. Aucun lien public ni publication sur un réseau social n’est créé.

## Fiabilité et données historiques

Les données automatiquement calculées comprennent les répétitions effectuées, leur moyenne par séance complétée, le top 3/5 par code et hauteur, le plongeon dominant, les Golden Reps et leur code dominant, les séances complétées, leur série dans les traces disponibles et le mois le plus actif.

Les heures présentées sont des durées observées entre démarrage et fin, avec indication du nombre de séances chronométrées. Elles ne représentent pas une ventilation piscine/préparation physique/à sec : les durées effectives par activité ne sont pas enregistrées historiquement.

La progression utilise uniquement des notes de simulation, agrégées par passage pour éviter de compter chaque juge comme un plongeon. Les codes et hauteurs restent séparés. Au moins trois observations par fenêtre non superposée sont requises ; le coach peut choisir les deux moitiés ou les trois premières/dernières observations.

Les résultats officiels de compétition, médailles, records comparables, dates d’acquisition et mesures physiques ne disposent pas de sources historiques structurées suffisantes pour un calcul automatique fiable. Leurs stories offrent une configuration manuelle explicite, des graphiques et une justification. Les événements de calendrier ne sont jamais assimilés à des compétitions réellement disputées. Les compétences actuelles ne sont jamais présentées comme des acquisitions datées. Un taux de présence historique exhaustif n’est pas inventé à partir de l’appartenance actuelle à un groupe.

Une statistique sans données reste `null`, affichée comme indisponible ou masquée. Un zéro réellement enregistré reste zéro. Les textes et valeurs Replay ne modifient aucune donnée historique.

## Démonstration

`/coach/replay/demo`, activé par `NEXT_PUBLIC_ENABLE_DEMO_ROUTES=true`, utilise les fixtures fictives d’Émile. L’éditeur, les paramètres et la prévisualisation sont utilisables ; les sauvegardes restent locales au composant et les téléversements sont désactivés. Aucune donnée de démonstration n’est insérée en production.

## Déploiement

Appliquer explicitement les migrations SQL **0033 puis 0034**, en contrôlant le journal de l’environnement. Ne pas rejouer les anciennes migrations. Aucun changement de schéma n’a été exécuté sur une base distante pendant le développement.

Les médias sont conservés en PostgreSQL (maximum applicatif 20 Mo par fichier). La limite de requête de l’hébergement peut être inférieure ; les erreurs de téléversement sont affichées. Un stockage objet privé pourra remplacer ce stockage sans changer les références des stories.

## Validation

La suite inclut les calculs purs, les limites de période Toronto, les migrations sur PostgreSQL embarqué, les actions réelles de génération/sauvegarde/publication, les conflits, les modèles, la duplication, les mutations groupées, le consentement des mineurs et les routes de médias avec refus d’origine et d’accès entre athlètes.

Les journaux de la dernière vérification sont dans `logs/replay-validated-tests.log`, `logs/replay-validated-build.log` et `logs/replay-validated-lint.log`. Les tests historiques ont été réparés en complétant leurs fixtures d’absences et leurs mocks `next/cache`, sans changer les fonctionnalités correspondantes. Le lint exclut les outils tiers de `.agents`, `.codex` et `.taste-skill`.

Les tests automatisés ne remplacent pas une recette visuelle dans un navigateur connecté ; aucune recette navigateur authentifiée n’a été exécutée ici. La publication réelle nécessite l’application préalable des migrations.

## Édition Canvas 2026

Le studio Replay présente l’édition Canvas au-dessus des campagnes personnalisées. Le coach choisit une période en 2026 et génère un brouillon par athlète. Les réglages du brouillon comprennent les six profils ADN du prototype, leurs descriptions et qualités, la direction, la blague `{nombre}`, les résultats officiels et le consentement à l’export. Les deux parcours chargent le même lecteur Canvas et produisent la carte PNG de 1080 × 1920 pixels.

| Story du prototype | Source dans DivePlan |
| --- | --- |
| 1. Ouverture | Prénom issu de `User`, club issu de `Club`, dates de `ReplayCampaign`. Le logo Mustang s’affiche pour le club correspondant. |
| 2. « Tu t’es entraîné » | Somme des durées du calendrier (`PlanningEvent.duration`) ou de la séance (`TrainingSession.duration`) pour la même liste de séances que la story Présences. |
| 3. Présences | Séances complétées du groupe actuel sur la portion de la saison couverte par le Replay, selon le périmètre du profil. S’y ajoutent les séances individuelles du calendrier, les assignations et les complétions individuelles sur la période du Replay. Les absences, les séances ignorées et les annulations sont exclues. |
| 4. Calendrier | Dates des séances retenues en heure de Toronto. Une case par date distincte, y compris lorsque deux séances ont eu lieu le même jour. |
| 5. Transition « Faisons le compte » | Total des présences. |
| 6. Groupe | Somme des répétitions de la période pour les membres du groupe actuel dans le même club. |
| 7. Plongeons personnels | `AthleteDiveRepetition` pour l’athlète. La vue réunit le journal de piscine, les passages de simulation terminés et les répétitions manuelles. |
| 8. Hauteur cumulée | Somme du nombre de répétitions multiplié par leur hauteur mesurable. Les hauteurs personnalisées sans mesure explicite sont exclues de la somme. |
| 9. Plongeon préféré | Code ayant le plus de répétitions, toutes hauteurs confondues, avec le détail des hauteurs travaillées. |
| 10. Classement | Jusqu’à cinq codes par total de répétitions, avec les hauteurs travaillées pour chaque code. |
| 11. Direction | Famille enregistrée, ou famille déduite du code. Le brouillon conserve la sélection du coach et la blague. |
| 12. Progression | Moyennes par passage de simulation, comparées sur deux fenêtres d’au moins trois observations pour un même code et une même hauteur. |
| 13. Moments de gloire et transition ADN | Résultats officiels datés saisis par le coach. Les simulations, listes et événements du calendrier ne constituent pas des résultats officiels. |
| 14. Profil ADN | Profil, texte et qualités définis par le coach pour l’athlète et la période. |
| 15. « Quelle année ! » | Prénom, profil et récapitulatif du brouillon figé. |

La story et le segment de progression disparaissent ensemble lorsqu’une source optionnelle manque. Les dates sont interprétées dans le fuseau de DivePlan (`America/Toronto`). Les heures locales ambiguës ou inexistantes lors d’un changement d’heure sont refusées. La publication utilise `ReplayPublication.availableAt` en UTC et emporte une copie du brouillon. Le report conserve cette copie et l’annulation rouvre le brouillon. L’accueil, l’historique et l’URL directe vérifient l’identité du titulaire et l’heure côté serveur. La visibilité se déclenche au premier accès admissible.

Appliquer la migration **0035** après **0033** et **0034** selon le registre de l’environnement.

Actualiser les anciens brouillons Canvas 2026 pour recalculer les présences et leur durée avant de programmer. L’actualisation conserve les réglages. Les copies déjà programmées ou publiées conservent les valeurs et les libellés de leur prévisualisation.

### Recette Chrome sur PostgreSQL local

Deux comptes fictifs ont utilisé la page Replay et les URL directes. Alice obtient 3 h 05 sur deux séances (18 février et 17 avril), 38 plongeons après actualisation et la mascotte du Bâtisseur. Léo obtient 40 minutes le 15 mars, 31 plongeons et la mascotte du Cascadeur. Les quinze scènes ont rendu 711 images échantillonnées en mode animé. Le passage à « Publié » a été vérifié à l’instant UTC prévu, après un refus avant l’échéance. Le report a conservé la version figée et l’annulation a invalidé l’ancienne URL. Les deux athlètes ont reçu une 404 sur l’URL de l’autre. Le PNG de chaque athlète a été exporté depuis les deux parcours en 1080 × 1920. La comparaison des pixels a relevé au plus un niveau sur un canal en 8 bits, sans différence de contenu.

- [Statuts coach](replay-2026/coach-statuts.png)
- [Programmation dans le fuseau de DivePlan](replay-2026/coach-programmation.png)
- [Carte publiée d’Alice](replay-2026/athlete-alice.png)
- [Carte publiée de Léo](replay-2026/athlete-leo.png)
