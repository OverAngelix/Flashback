# Suivi des fonctionnalités

Un fichier par fonctionnalité, avec ses sous-tâches. Mis à jour au fil du développement :
cocher `[x]` quand c'est fait, `[~]` quand c'est en cours, `[ ]` sinon.

Pour comprendre le jeu dans son ensemble avant d'entrer dans le détail : [vue-d-ensemble.md](vue-d-ensemble.md).

| # | Fonctionnalité | Statut | Fichier |
|---|----------------|--------|---------|
| 00 | Socle du projet | Terminé | [00-socle.md](00-socle.md) |
| 01 | Catalogue musical | En cours | [01-catalogue.md](01-catalogue.md) |
| 02 | Catégories et sélection | En cours | [02-categories.md](02-categories.md) |
| 03 | Moteur de jeu (règles Hitster) | Terminé | [03-moteur-de-jeu.md](03-moteur-de-jeu.md) |
| 04 | Salles et temps réel | Terminé (hors limite de débit) | [04-salles-temps-reel.md](04-salles-temps-reel.md) |
| 05 | Mode local (style Jackbox) | En cours (reste : cartes gagnées en évidence) | [05-mode-local.md](05-mode-local.md) |
| 06 | Mode en ligne | V2 | [06-mode-en-ligne.md](06-mode-en-ligne.md) |
| 07 | Interface et identité visuelle | Terminé (validé sur appareils) | [07-interface.md](07-interface.md) |
| 08 | Déploiement sur le VPS | Terminé | [08-deploiement.md](08-deploiement.md) |
| 09 | Groove (jouer pendant le tour des autres) | Terminé | [09-groove.md](09-groove.md) |
| 10 | Solo (partie libre et campagne) | Terminé (validé sur appareils) | [10-solo.md](10-solo.md) |
| 11 | Commentateur (écran hôte) | Bêta (voix provisoires) | [11-commentateur.md](11-commentateur.md) |
| 12 | Comptes, base de données et classement | Fait (volume à créer sur le VPS) | [12-comptes.md](12-comptes.md) |
| 13 | Administration (lecture seule) | Fait (Secret à créer sur le VPS) | [13-administration.md](13-administration.md) |

Statuts : À faire · En cours · Terminé · V2 (reporté).

## Décisions actées

- TypeScript partout (serveur et client).
- Règles Hitster de base : frise chronologique, on place le titre au bon endroit selon l'année de sortie.
- Usage entre amis pour le moment (pas de contrainte d'hébergement public).
- Extraits audio de 30 s et pochettes via l'API iTunes, lus directement chez Apple (pas de mode hors ligne : le site est en ligne). Le catalogue (titres, années) est figé côté serveur ; seuls les liens sont vérifiés et renouvelés chaque jour.
- Mode local style Jackbox : l'hôte (PC ou télé) affiche le plateau et joue le son, mais n'est pas un joueur. Les joueurs rejoignent avec un code depuis un téléphone ou un navigateur de PC.
- Avant de rejoindre, chaque joueur choisit un nom et un avatar parmi 10.
- Le code de salle fait 6 caractères.
- Après chaque tour de plateau, l'hôte affiche un récapitulatif de la frise de chaque joueur.
- Le mode en ligne est reporté à la V2.
- Chef de partie : le premier joueur à rejoindre (puis le suivant s'il se déconnecte) pilote la partie depuis son téléphone, pour ne pas avoir à toucher le PC ou la télé.
- Une seule écoute de l'extrait par tour.
- Nombre de cartes pour gagner : 10 par défaut, réglable de 3 à 10 dans le salon par l'hôte ou le chef de partie.
- Un joueur peut quitter à tout moment : en cours de partie, il est retiré avec sa frise et les autres continuent. L'hôte qui quitte met fin à la partie pour tous.
- Front : Vite, Vue 3, Vuetify 4 et TypeScript.
- Mentions légales (`/legal`) : éditeur OverAngelix, particulier non professionnel qui ne publie pas ses coordonnées (LCEN), hébergeur OVH SAS, contact par Discord ou X (pas d'adresse e-mail). Jeu gratuit, sans publicité, achats ni dons.
- Sur téléphone, le jeu se joue en paysage (obligatoire pendant la partie) pour faire glisser la frise.
- Le joueur doit toucher l'écran pour lancer la musique (restriction d'autoplay des navigateurs mobiles).
- Version actuelle : 2234 titres jouables (28/11/2026), uniquement des titres connus.
- L'année d'un titre est celle de sa sortie originale, pas celle où il a cartonné ni celle d'une réédition.
- Catégories sur trois axes : origine (Français, International, Europe & Latino), époque (déduite de l'année) et genre (12 genres, sans « Variété française », qui va dans Pop). OU dans un axe, ET entre les axes, rien de coché = tout le catalogue.
- Solo, sur un seul appareil (écran et manette) : partie libre (catégories au choix, 3 vies, record par sélection) et campagne de 12 niveaux à thème (titres tirés au sort, 3 vies, une étoile par vie restante, un niveau réussi ouvre le suivant). Progression gardée dans le navigateur.
- Commentateur : voix enregistrées (pas de synthèse vocale en direct), banque de phrases sans prénoms, sur l'écran hôte seulement, en bêta : coupé par défaut, activable dans le salon.
- Groove : pendant le tour d'un autre, chacun voit sa frise sur son écran et peut y placer le titre, une fois, avant lui ; un placement juste rapporte un point groove (logo : boule disco). Les points groove sont uniquement pour le style : ils ne comptent ni pour la victoire ni pour départager une égalité.
- Comptes (facultatifs) : pseudo + mot de passe (bcrypt), sans e-mail, base SQLite dans un volume. Elle garde les comptes, les parties lancées par jour et par mode (`stats`), les étoiles de campagne (`campagne_user`, une colonne par niveau) et les meilleures frises en partie libre (`score_solo_users`, classement). Les pseudos choquants sont refusés. La progression du navigateur est reprise dans le compte à la connexion. Détail : [12-comptes.md](12-comptes.md).
