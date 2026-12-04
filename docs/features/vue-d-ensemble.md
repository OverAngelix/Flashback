# Vue d'ensemble du jeu

Ce que fait Flashback, du point de vue de ceux qui y jouent, et où en est chaque partie du jeu. Le détail des sous-tâches est dans les fichiers numérotés (voir l'[index](README.md)) ; l'architecture du code est dans [CLAUDE.md](../../CLAUDE.md).

## Le concept

Un jeu musical de type Hitster entre amis. À son tour, un joueur écoute un extrait de 30 s d'un titre inconnu et le place dans sa frise chronologique, entre les cartes qu'il a déjà, d'après l'année de sortie. S'il a vu juste, il garde la carte ; sinon, elle est défaussée. Le premier à construire une frise de 10 cartes gagne (objectif réglable de 3 à 10 cartes dans le salon).

## Les rôles

| Rôle | Appareil | Ce qu'il fait |
|------|----------|---------------|
| **Écran hôte** | PC ou télé | Crée la salle, affiche le code et le QR code, joue le son, montre le plateau, les révélations et les récapitulatifs. **Il ne joue pas.** |
| **Joueur** | Téléphone (en paysage) ou navigateur | Rejoint avec un nom et un avatar, écoute l'extrait et place sa carte à son tour. Pendant le tour des autres, voit la frise du joueur en cours et peut y placer le titre pour un point groove. |
| **Joueur solo** | Un seul appareil (PC ou téléphone) | Écran et manette à la fois : son appareil joue l'extrait et il y place ses cartes. |
| **Chef de partie** | Le téléphone du premier joueur arrivé | Un joueur qui pilote aussi la partie (catégories, nombre de cartes pour gagner, lancement, « Continuer », passer un tour, exclure) pour qu'on n'ait pas à toucher l'écran hôte. Remplacé par le joueur connecté suivant s'il se déconnecte. |

## Déroulement d'une partie

1. **Menu** (`/`) : Héberger, Rejoindre, Solo, Multijoueur (grisé, V2), Paramètres. Musique d'ambiance générée par le navigateur, qui continue dans le salon (sur l'écran hôte, jamais sur les téléphones, même sur le formulaire pour rejoindre : sinon, dix téléphones dans la pièce feraient dix musiques) et s'arrête au lancement de la partie. À la première visite, une modale présente le jeu ; à chaque nouvelle version, elle revient une fois avec les seules nouveautés (version vue gardée dans le navigateur). En bas, deux lignes de mentions (jeu non officiel, extraits fournis par iTunes) et les liens vers la page des mentions légales et de confidentialité (`/legal`), dont le retrait de contenu et le contact.
2. **Création** : « Héberger » crée une salle (code de 6 caractères) et débloque l'audio de l'écran hôte.
3. **Salon** (`lobby`) : les joueurs rejoignent en tapant le code, en scannant le QR code ou en ouvrant le lien copié depuis l'écran hôte ou le téléphone d'un joueur (`/join/CODE`), choisissent un nom (16 caractères, unique) et un avatar parmi 10 (les avatars pris sont grisés). Le chef de partie règle depuis son téléphone les catégories, le nombre de cartes pour gagner (de 3 à 10, 10 par défaut ; les autres joueurs le voient sur leur téléphone), le commentateur (bêta, coupé par défaut) et la suite automatique, puis lance la partie (2 à 10 joueurs). L'écran hôte, façon Jackbox, ne règle rien : il montre le code et le QR code au centre, les joueurs en grands avatars (deux rangées de cinq), « Ana prépare la partie… », les catégories choisies sur deux rangées qui défilent seules, les réglages en lecture seule et un bouton « Lancer la partie » de secours.
4. **Départ** : chaque joueur reçoit une carte de départ, déjà révélée, dans sa frise.
5. **Tour d'un joueur** (`awaiting-placement`) : il appuie sur « Écouter » (une seule écoute par tour), l'écran hôte joue l'extrait (un anneau et un compte à rebours en montrent le chargement et le temps restant, autour du disque sur l'écran hôte et sur chaque téléphone), puis il fait défiler sa frise et choisit l'emplacement (« Placer ici »). Pendant ce temps, les autres voient sa frise sur leur écran et peuvent y placer le titre eux aussi (**groove**), une fois, et avant lui : dès qu'il a placé, c'est trop tard. L'écran montre qui a déjà placé, jamais où.
6. **Révélation** (`reveal`) : titre, artiste, année et pochette apparaissent ; confettis si c'est bon, secousse sinon. Tous les écrans montrent la frise du joueur avec sa carte à l'endroit choisi, en vert si c'est juste, en rouge sinon (avec, dans ce cas, tous les emplacements qui étaient justes en vert), et le verdict porte le nom du joueur (« Dark a trouvé ! », « Dark n'a pas trouvé… ») ; l'écran hôte dit qui a trouvé le groove (« Ben et Cléo ont aussi trouvé », « Personne n'a trouvé ») ; chaque téléphone ne donne que le résultat de son joueur (« Toi non plus… ») et se borde de vert ou de rouge selon ce résultat (son placement, ou son groove s'il a tenté). « Continuer » reste grisé 3 s sur l'écran hôte et chez le chef, le temps que tout le monde voie le résultat ; avec la suite automatique (activée par défaut), la partie continue seule au bout de 5 s, décompte affiché. Détail : [09-groove.md](09-groove.md).
7. **Récapitulatif** (`round-recap`) : quand tous les joueurs ont joué une fois (un « tour de plateau »), l'écran affiche la frise de chacun, avec cartes et points groove (sans avoir à faire défiler : avec beaucoup de joueurs, les frises défilent toutes seules au-dessus de « Tour suivant ») ; chaque manette montre la frise de son joueur, centrée. La suite automatique y laisse 6 s plus 2 s par joueur.
8. **Fin** (`finished`) : trophée et confettis pour le ou les gagnants. L'hôte ou le chef peut **rejouer avec les mêmes joueurs** : tout le monde revient au salon de la même salle (même code, réglages gardés, frises vidées) pour choisir de nouvelles catégories et un nouvel objectif.

**Commentateur** : s'il est activé, l'écran hôte fait réagir un présentateur (phrases enregistrées, sans rien afficher) au lancement, à chaque révélation (juste, raté de peu, raté de loin, trouvé en groove), au récapitulatif, à une égalité et à la victoire ; l'extrait baisse pendant qu'il parle. Détail : [11-commentateur.md](11-commentateur.md).

Les titres, artistes et années du titre en cours ne quittent jamais le serveur avant la révélation.

## Le solo

Depuis la boîte « Solo » (`/solo`), qui sépare la Partie libre, la Campagne (ses niveaux ont leur page) et les scores, sur un seul appareil qui joue lui-même l'extrait. Même déroulement qu'une partie, sans écran hôte, sans groove ni récapitulatif, avec **3 vies** : chaque erreur (ou tour passé) en coûte une.

- **Partie libre** : on choisit ses catégories, puis on va le plus loin possible ; la partie s'arrête après la troisième erreur. Score : la longueur de la frise, avec un record par sélection.
- **Campagne** : 12 niveaux à thème (Premiers pas, Tour du monde, Pop… jusqu'au Grand final), chacun avec ses catégories et une frise à réunir (5 à 10 cartes). Titres tirés au sort à chaque essai. Chaque niveau se présente avant son premier titre (numéro, thème, cartes à réunir), son nom reste affiché pendant le jeu. Niveau réussi si la frise est complète avant la troisième erreur ; une étoile par vie restante (★★★ sans erreur). Réussir un niveau ouvre le suivant.

Étoiles et records sont gardés dans le navigateur, et dans le compte si on est connecté. Détail : [10-solo.md](10-solo.md).

## Le compte (facultatif)

Depuis l'accueil (en haut à droite), on peut créer un compte avec un pseudo et un mot de passe, sans e-mail. Il garde la campagne et les meilleures frises de la partie libre, ce qui donne un **classement** (`/classement`) : « Général » par défaut, ou la sélection exacte de catégories cochée dans les filtres affichés à droite des scores (tiroir sur téléphone) ; seules les cases qui mènent à une sélection jouée sont cochables, accessible depuis le menu solo. Ce que le navigateur avait déjà est repris dans le compte à la première connexion. Les pseudos choquants sont refusés. Sans e-mail, un mot de passe perdu se récupère en contactant l'éditeur. La connexion dure 90 jours (fixe, sans renouvellement à l'usage) ; une fois expirée, une fenêtre prévient le joueur et une partie solo ne démarre pas tant qu'il n'a pas choisi de se reconnecter ou de continuer sans compte. Sans compte, tout marche comme avant. Le serveur compte aussi chaque partie lancée (solo, campagne, multi) par jour. Détail : [12-comptes.md](12-comptes.md). L'éditeur dispose d'une page d'**administration** privée en lecture seule (`/administration-flashback`, identifiant et mot de passe du serveur) : comptes, parties par jour, pseudos des dernières parties, campagne, état du serveur ([13-administration.md](13-administration.md)).

## Règles de victoire

- On finit toujours le tour de plateau : tous les joueurs jouent le même nombre de fois.
- À la fin d'un tour de plateau, un **seul** joueur en tête avec au moins l'objectif (10 cartes par défaut, de 3 à 10 au choix dans le salon) gagne.
- Égalité en tête : on rejoue un tour, l'objectif monte d'une carte à chaque fois (11, puis 12… pour un objectif de 10).
- Deux années égales sont acceptées dans n'importe quel ordre.
- **Points groove** (logo : boule disco) : un titre bien placé dans la frise d'un autre, pendant son tour, rapporte 1 point groove. Ils s'affichent à côté du nombre de cartes (barre des joueurs, récapitulatif, téléphone) et départagent l'ordre d'affichage du récapitulatif, mais sont uniquement pour le style : ils ne comptent pas pour la victoire, qui ne dépend que des frises.
- Paquet épuisé : la partie s'arrête aussitôt, victoire partagée possible.
- Moins de 2 joueurs restants (départs) : la partie s'arrête, le meilleur restant gagne.

## Imprévus gérés

- **Coupure ou rechargement** : le joueur reste dans la partie, marqué absent, et revient automatiquement (jeton mémorisé dans le navigateur, reconnexion au réveil du téléphone). L'écran hôte aussi.
- **Joueur absent à son tour** : le chef ou l'hôte passe son tour.
- **Joueur qui quitte** (bouton « Quitter ») : il est retiré avec sa frise ; si c'était son tour, le titre est défaussé et la main passe.
- **Hôte qui quitte** : la salle est supprimée et les téléphones reviennent à l'accueil.
- **Double clic** sur « Continuer » : ignoré par le serveur.
- **Mise en veille** : l'écran hôte, les manettes en partie et le solo restent allumés (Wake Lock, en HTTPS seulement : pas sur une manette en http sur le réseau local).
- **Salles abandonnées** : supprimées dès que le dernier joueur la quitte sans écran hôte, sinon après 30 min sans connexion (100 salles au plus).

## Le catalogue

2234 titres jouables, de 1939 à 2026 (objectif atteint : plus de 2000 titres connus, au plus une dizaine par artiste). Chaque titre a une origine (Français, International, Europe & Latino), une époque déduite de son année et un à trois genres ; on coche ce qu'on veut sur chaque axe (OU dans un axe, ET entre les axes, rien de coché = tout le catalogue). Extraits et pochettes sont lus directement chez Apple ; le serveur vérifie chaque jour que leurs liens répondent, les renouvelle au besoin et écarte un titre qu'Apple ne fournit plus. L'année d'iTunes est souvent fausse (rééditions, compilations), d'où un travail de vérification titre par titre (voir [01-catalogue.md](01-catalogue.md)).

## Paramètres (par navigateur)

Volume des extraits, musique de menu (activée, volume), animations réduites, écran de démarrage, nom proposé par défaut pour rejoindre, compte, oubli de la partie mémorisée.

## État d'avancement

| Domaine | État | Reste à faire (principal) |
|---------|------|---------------------------|
| Moteur de jeu | Terminé | — |
| Salles et temps réel | Terminé | Limite de débit (non prioritaire) |
| Groove | Terminé | — |
| Commentateur | Bêta, voix provisoires | Enregistrer les 41 phrases |
| Solo (partie libre, campagne) | Terminé | Choix de l'avatar |
| Administration (lecture seule) | Fait, Secret à créer sur le VPS | Parties terminées, durée, historique par joueur |
| Comptes et classement | Fait, volume à créer sur le VPS | Rattacher les parties multi aux comptes, filtrer les noms en salle, classement de la campagne |
| Mode local (hôte + manettes) | Jouable de bout en bout, tourne seul une fois lancé | Mise en évidence des cartes gagnées |
| Interface | Terminé | Sons d'interface |
| Catalogue | 2234 titres en jeu | Relancer le recoupement MusicBrainz sur les nouveaux titres, relire les années restantes |
| Catégories | Origines, époques et genres en place | Remplir chaque genre et chaque époque |
| Déploiement | En ligne, parties réelles sans bug signalé | — |
| Mode en ligne | V2 | Tout (lecture synchronisée chez chaque joueur, parties publiques) |
