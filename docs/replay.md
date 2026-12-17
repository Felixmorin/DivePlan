# DivePlan Replay 2026

## Parcours coach et athlète

Depuis la page Replay, le coach choisit une période en 2026 et génère un brouillon pour un athlète de son groupe. Le numéro de révision protège la sauvegarde contre les conflits entre onglets. Le coach peut actualiser les données, prévisualiser le résultat, ajuster le profil ADN, la direction, la blague `{nombre}` et les résultats officiels, puis programmer la publication. L’aperçu et la version athlète utilisent le même lecteur Canvas et la même carte PNG de 1080 × 1920 pixels. L’export est désactivé par défaut et exige l’accord du représentant légal pour les mineurs.

Le studio des campagnes personnalisées a été retiré. Ses anciennes données restent en base pour l’archivage. La page coach, les accès athlète et le suivi de lecture utilisent l’édition Canvas 2026.

Sur téléphone, « Découvrir mon Replay » ouvre directement la première scène du dernier Replay publié dans un lecteur immersif occupant tout l’écran disponible. Le lecteur conserve les proportions du Canvas et les animations de l’aperçu coach, en respectant la préférence de réduction des animations de l’appareil. Le clic demande aussi le plein écran natif lorsque le navigateur l’autorise ; sinon, le lecteur reste étendu à la fenêtre du navigateur. « Mes Replay » ouvre l’historique, la croix revient à l’accueil athlète et quitter le lecteur rétablit le défilement et sort du plein écran natif.

## Sources des stories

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
| Évolution des scores en compétition | Page présente pour tous les athlètes, avant les moments de gloire. Courbes chronologiques des scores officiels saisis par le coach, séparées par hauteur, dans la période du Replay. Chaque hauteur défile dans la même page. Variation du premier au dernier score si les dates diffèrent et que le premier score est positif. Sans score, un message remplace le graphique ; sans comparaison possible, la variation affiche « — ». |
| 13. Moments de gloire et transition ADN | Résultats officiels datés saisis par le coach. Les simulations, listes et événements du calendrier ne constituent pas des résultats officiels. |
| 14. Profil ADN | Profil choisi par le coach pour l’athlète et la période. Le lecteur affiche automatiquement la phrase associée. |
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
