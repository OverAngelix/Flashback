# 12 · Comptes, base de données et classement

Statut : Fait, à valider sur le VPS (volume de la base à créer)

Premier usage d'une base de données dans le projet : **SQLite** (`node:sqlite`, intégré à Node 24, aucune dépendance native), un fichier unique dans un volume. Elle garde les comptes, les statistiques de parties, la campagne et les meilleures frises des comptes. Le compte est **facultatif** : sans lui, tout marche comme avant (progression dans le navigateur).

Décisions : SQLite plutôt que PostgreSQL (une seule réplique, usage entre amis, pas de pod en plus) ; pseudo + mot de passe seulement, **pas d'adresse e-mail** (donc pas de récupération de mot de passe) ; connexion depuis l'accueil (en haut à droite), car elle servira aussi au multijoueur en ligne (V2) ; en multi à plusieurs, les parties sont comptées dans les statistiques mais ne sont pas rattachées aux comptes.

## Tables (`server/src/db/database.ts`, migrations par `PRAGMA user_version`)

| Table | Contenu |
|-------|---------|
| `users` | `id`, `pseudo`, `pseudo_key` (unique : sans accents ni casse ni ponctuation), `password_hash` (bcrypt), `created_at` |
| `sessions` | empreinte SHA-256 du jeton (jamais le jeton), compte, expiration (90 jours) |
| `stats` | **une ligne par partie lancée**, rien d'autre : `mode` (solo, campaign, multi), `players` (liste JSON de pseudos), `categories` (liste JSON, vide = tout le catalogue), `level`, `played_at`. Les parties par jour sont un simple comptage de ces lignes |
| `campagne_user` | une ligne par compte, une colonne par niveau (`cmp1` à `cmp12`, dans l'ordre de `CAMPAIGN`) : étoiles de 0 à 3 |
| `score_solo_users` | meilleure frise d'un compte par sélection de catégories (clé `selectionKey`) : alimente le classement |

**Durée de la session : 90 jours, fixe** (`SESSION_DAYS` dans `accounts/accounts.ts`). L'échéance est posée à la connexion ou à la création du compte et n'est **pas repoussée** quand le jeton sert : il faut se reconnecter 90 jours après chaque connexion, même en jouant tous les jours. Un jeton expiré est supprimé quand il est présenté ; `purgeSessions` supprime les autres. Pour une session glissante, il faudrait prolonger `expires_at` dans `authenticate`. Le serveur donne l'échéance (`expiresAt`, date ISO) à la connexion, à la création et dans `GET /api/me` (`AccountStore.sessionExpiry`) ; la page Compte l'écrit : « Connexion valide jusqu'au 28 février 2027. » (une date et non « 90 jours », puisque la session est fixe). Un jeton mémorisé avant l'ajout de l'échéance l'apprend à la vérification du démarrage. Si le mot de passe change ou le compte est supprimé, les sessions tombent avec lui.

Ajouter un niveau à la campagne : à la fin de `CAMPAIGN` seulement, avec une nouvelle migration `ALTER TABLE campagne_user ADD COLUMN cmp13 …` (`campaign.test.ts` et `stats.test.ts` échouent sinon). Dans `server/` : `npm run db:seed` remplit la base **locale** de comptes de test (mot de passe `motdepasse`), de parties et de scores (`-- --reset` pour repartir de zéro). Consulter les statistiques et réinitialiser un mot de passe sur le VPS se fait par des commandes `kubectl exec` données dans DEPLOY.md (volontairement pas de commande `npm`).

## Serveur

- [x] `db/database.ts` : ouverture, WAL, migrations ; chemin `FLASHBACK_DB` (sinon `server/data/flashback.db`, ignoré par git)
- [x] `accounts/accounts.ts` : inscription, connexion, jeton de session, suppression de compte (mot de passe redemandé), limite d'essais (10 échecs / 15 min par adresse et par pseudo, 5 inscriptions / h par adresse), bcrypt (`bcryptjs`, coût 12, mot de passe de 8 à 72 octets), temps de réponse identique pseudo inconnu ou mot de passe faux
- [x] `accounts/moderation.ts` : pseudos refusés (sexuel, injurieux, haineux, politique : personnalités et partis ; noms réservés, dont « null » et « unknown », comparés après réduction des lettres doublées, sinon « null » passait) ; deux listes pour ne pas refuser « Constance » ou « Monique » (racines longues cherchées partout, mots courts seulement comme mots entiers), avec accents, chiffres-lettres (4 → a), lettres répétées et séparateurs neutralisés. Première barrière, pas une garantie : la liste se complète au fil des signalements. Ne s'applique qu'aux comptes (les noms de joueurs en salle ne sont pas filtrés)
- [x] `accounts/stats.ts` : `recordStart` (la ligne de `stats` au lancement d'une partie, appelée par `onGameStart`), `recordResult` (à la fin d'une partie solo, inscrit étoiles ou record au compte connecté : c'est ce qui remplit la campagne du compte et le classement, appelée par `onGameEnd`), étoiles, records, classement. **Les scores sont calculés par le serveur d'après la partie**, jamais envoyés par le client
- [x] Routes (`http/accounts.ts`) : `POST /api/auth/register|login|logout`, `GET /api/me`, `POST /api/me/progress` (reprise de la progression du navigateur), `DELETE /api/me`, `GET /api/leaderboard?selection=` (pseudos et scores seulement). Jeton dans `Authorization: Bearer`, pas de cookie
- [x] `solo:create` accepte un `token` : le compte joue sous son pseudo et ses résultats lui sont rattachés
- [x] Reprise de la progression : les étoiles et records du navigateur sont fusionnés dans le compte (le meilleur de chaque), puis renvoyés au navigateur ; les records envoyés qui dépassent le nombre de titres de leur sélection sont refusés (pas vérifiables autrement)
- [x] Tests : modération, comptes, limite d'essais, statistiques, campagne par colonnes, classement, fin de partie solo (libre, campagne gagnée ou perdue, multi), routes HTTP

## Client

- [x] `account.ts` : état du compte (`flashback.account` dans `localStorage`), connexion, création, déconnexion, suppression, reprise de la progression, vérification du jeton au démarrage (une panne réseau ne déconnecte pas)
- [x] Session expirée : `check()` (au démarrage et avant chaque partie solo) et tout appel avec jeton qui renvoie 401 déconnectent et lèvent `state.expired` ; `SessionExpiredDialog` (monté par `App.vue`) ouvre alors une fenêtre « Session expirée » (« Me reconnecter » mène à `/compte`, « Continuer sans compte » ferme). `useSoloStart` ne lance pas la partie tant que la session est morte, pour ne pas jouer sans que rien ne soit inscrit au compte
- [x] `AccountView` (`/compte`) : connexion / création (puis retour direct à l'accueil), messages du serveur ; une fois connecté, trois blocs : profil avec déconnexion, « Ma progression » (étoiles, niveaux réussis, meilleure frise), « Zone sensible » (suppression avec mot de passe). Pas de lien vers le classement (il reste sur le menu solo)
- [x] Menu solo : à gauche la partie libre puis la boîte Campagne (les niveaux ont leur propre page `/solo/campagne`), à droite les scores (`LeaderboardPreview`, cinq meilleures frises sur tout le catalogue, un clic ouvre `/classement`) ; une seule colonne sous 700 px. Les douze niveaux ne sont plus mêlés à la partie libre et au classement, ce qui prêtait à confusion
- [x] `LeaderboardView` (`/classement`) : classement **Général** par défaut (aucune catégorie cochée, pas de pastille dédiée), à la largeur du menu solo. Grand écran : les scores à gauche et, toujours ouverts à droite, les filtres (`BoardFilters` : Origine, Époque, Genre comme en partie libre, cases à cocher, « Effacer les filtres »), pour voir le classement bouger en direct sans défiler. Téléphone (sous 760 px) : le classement seul avec un bouton « Filtres » (pastille du nombre de cases cochées) qui ouvre le même contenu dans un tiroir à droite. Le classement affiché est celui de la sélection **exacte** cochée (Pop + Rock ne montre que les parties jouées en Pop + Rock, pas le général)
- [x] Cases cochables : une case n'est active que si une sélection jouée contient les cases déjà cochées et celle-ci (`boardSelections.ts`, `canCheck`) ; avec Pop cochée, Rock reste cochable si Pop + Rock a été jouée, les autres sont grisées. Quand la sélection cochée n'a pas de classement (ex. Pop seule alors que seule Pop + Rock a été jouée), la page propose les sélections jouées qui la contiennent, avec leur nombre de joueurs (`playedContaining`). `/api/leaderboard` renvoie pour cela toutes les sélections jouées (500 au plus)
- [x] Pastille de rang `RankBadge` (or, argent, bronze, puis verre) dans le classement
- [x] Accueil : bouton compte tout à droite, après la musique ; Paramètres : section Compte
- [x] Réinitialisation d'un mot de passe par l'éditeur (commande dans DEPLOY.md) : sans e-mail, un compte perdu se récupère en le contactant ; l'écran de connexion et les mentions légales le disent
- [x] Nouveautés 1.5 (`news.ts`, version 1.5.0) : le solo avec classement est la seule nouveauté présentée à un nouveau venu, le reste (salon façon Jackbox, suite automatique, écran gardé allumé) est réservé aux anciens joueurs ; la musique muette sur les téléphones, les années vérifiées et l'icône d'application ne sont volontairement pas annoncés
- [x] Mentions légales mises à jour (base de données, pseudos, hachage, jeton, suppression)
- [x] Test de bout en bout : création de compte depuis l'accueil, pseudo refusé, reprise de la campagne et du record, classement, session expirée (fenêtre d'avertissement, partie solo non lancée)

## À faire / idées

À prévoir (décidé de ne pas le faire pour le moment) :

- [ ] Rattacher les joueurs connectés aux parties multi (parties jouées, gagnées) : pour l'instant une partie multi n'est qu'une ligne de `stats`, sans lien avec les comptes
- [ ] Filtrer aussi les noms de joueurs en salle (le filtre de `moderation.ts` ne sert qu'à la création d'un compte)
- [ ] Changer son mot de passe soi-même ; récupération automatique (impossible sans e-mail, à voir en V2)
- [ ] Classement de la campagne (étoiles totales)
- [ ] Sauvegarde automatique du fichier de la base (voir DEPLOY.md)
