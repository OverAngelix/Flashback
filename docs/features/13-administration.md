# 13 · Administration (lecture seule)

Statut : Fait, à valider sur le VPS (Secret `flashback-admin` à créer)

Page privée `/administration-flashback` pour voir ce qui se passe dans le jeu : qui joue, combien, quand. **Aucune action** : rien ne se modifie ni ne se supprime depuis la page (un test vérifie qu'aucune route d'écriture n'existe hors connexion et déconnexion).

Décisions : l'administrateur n'est **pas un compte de joueur** : identifiant et mot de passe lus dans l'environnement du serveur (`FLASHBACK_ADMIN_USER`, `FLASHBACK_ADMIN_PASSWORD`, 12 caractères au moins), donc aucune ligne en base, rien à deviner par l'inscription, et le compte d'un joueur n'ouvre rien. Sans ces variables, la page n'existe pas (404). Sessions de 8 h, en mémoire. Aucun lien dans le jeu n'y mène ; la page demande aux moteurs de recherche de ne pas l'indexer.

## Ce que la page montre

- Chiffres clés : comptes (aujourd'hui, 7 jours), parties lancées (aujourd'hui, 7 jours, total), salles ouvertes en direct et joueurs, connexions actives
- Parties par jour sur 30 jours, par mode (solo, campagne, multijoueur), heure de Paris, avec le détail au survol et un tableau
- Inscriptions par jour ; parties par heure et par jour de la semaine
- Catégories les plus choisies ; taille des salons à plusieurs
- Campagne : parties lancées par niveau, part des comptes qui l'ont réussi, répartition des étoiles (repère les niveaux trop durs)
- **Comptes** : pseudo, date de création, session ouverte, étoiles, niveaux, meilleure frise, classements ; recherche par pseudo
- **Dernières parties** (50) : date, mode, niveau, **pseudos des joueurs tels qu'affichés en partie**, catégories
- Serveur : durée de fonctionnement, titres jouables et indisponibles, dernière vérification des liens Apple, taille de la base, mémoire

Jamais lus ni affichés : mots de passe, hachages, jetons, codes de salle, titres, artistes et années des parties en cours.

## Serveur

- [x] `admin/auth.ts` : `adminCredentialsFromEnv`, `AdminAuth` (comparaison en temps constant, sessions 8 h en mémoire, 5 échecs / 15 min par adresse et 40 au total)
- [x] `admin/overview.ts` : `buildOverview` (jours civils de Paris, colonnes de `users` choisies une à une) ; `RoomManager.liveSummary` (nombres de salles seulement)
- [x] `http/admin.ts` : `POST /api/admin/login|logout`, `GET /api/admin/overview` (`Cache-Control: no-store`)
- [x] `admin/types.ts` : types de la réponse, partagés avec le client (ajouté à `shared-purity.test.ts`)
- [x] Tests (`admin/admin.test.ts`) : identifiants, limite d'essais, fuseau de Paris, refus sans jeton ou avec le jeton d'un joueur, 404 sans configuration, aucune route d'écriture, chiffres, absence de secrets dans la réponse

## Client

- [x] `admin.ts` : connexion, jeton gardé dans `sessionStorage` (jamais `localStorage`), session morte, panne réseau sans déconnexion ; tests
- [x] `AdminView` (`/administration-flashback`) et `AdminBars` (barres empilées, survol, légende, tableau) ; actualisation automatique chaque minute
- [x] Test de bout en bout : refus d'un compte de joueur, tableau de bord pour l'administrateur, pas de débordement (bureau et téléphone)

## Idées pas encore faites

Demandent d'enregistrer plus de choses au lancement ou à la fin d'une partie (donc une migration) :

- [ ] Parties terminées ou abandonnées, durée d'une partie, vainqueur et nombre de tours
- [ ] Historique par joueur : en multi, rattacher les joueurs connectés aux parties (voir `12-comptes.md`)
- [ ] Erreurs ou titres qui posent problème (années contestées, extraits morts)
