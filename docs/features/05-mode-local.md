# 05 · Mode local (style Jackbox)

Statut : En cours (jouable de bout en bout, validé sur de vrais appareils ; reste la refonte du salon de l'écran hôte)

Fonctionnement calqué sur les jeux Jackbox : un PC ou une télé **héberge** la partie, l'hôte **n'est pas un joueur**. Seules les personnes qui rejoignent jouent, depuis leur téléphone ou leur navigateur de PC, avec le code affiché sur l'écran. Le son sort de l'écran hôte.

Client : Vite, Vue 3, Vuetify 4, TypeScript (`client/`). Écran hôte : `client/src/views/HostView.vue`. Manette : `PlayView.vue`, `components/PlayJoin.vue`, `components/PlayTurn.vue`.

## Écran hôte (PC ou télé)

- [x] Création de la partie et affichage du code de salle (6 caractères) et de l'adresse à taper sur le téléphone
- [x] Sélection des catégories avant le lancement (voir [02-categories.md](02-categories.md))
- [x] Choix du nombre de cartes pour gagner (de 3 à 10, 10 par défaut), dans la ligne du bouton de lancement pour qu'il reste visible en 1280x720
- [x] Salle d'attente : joueurs connectés avec leur nom et leur avatar, exclusion d'un joueur, bouton de lancement
- [x] Lecture de l'extrait sur l'écran hôte (le clic de création débloque l'audio ; bandeau « Touche l'écran » si le navigateur bloque quand même)
- [x] Plateau : joueur actif, frise du joueur actif, barre des joueurs avec leur nombre de cartes
- [x] Révélation du titre, de l'artiste et de l'année après chaque placement ; « Continuer » reste grisé 3 s (écran hôte, Entrée et Espace compris, et téléphone du chef) pour laisser le temps de voir le résultat (`useRevealDelay`, pas en solo)
- [x] Récapitulatif des frises de tous les joueurs après chaque tour de plateau
- [x] Écran de fin avec le ou les gagnants
- [x] « Rejouer avec les mêmes joueurs » (écran hôte ou chef de partie) : retour au salon de la même salle (même code, même chef, catégories et objectif gardés, frises et points groove remis à zéro) pour choisir de nouveaux réglages ; les joueurs n'ont rien à retaper, ceux qui sont partis entre-temps ne sont pas repris et d'autres peuvent rejoindre (`host:replay`, `Game.reset`). « Retour au menu » ferme la salle comme avant ; sur le téléphone, les autres joueurs voient que le chef peut relancer
- [x] Passer le tour d'un joueur déconnecté
- [x] Reprise de l'écran après un rechargement de la page (code et jeton mémorisés)
- [x] Vérifier la lisibilité sur une vraie télé (tailles de texte, distance)
- [x] Piloter la partie sans toucher à l'écran : le chef de partie (premier joueur arrivé, puis le suivant s'il se déconnecte) choisit les catégories et le nombre de cartes pour gagner, lance la partie, fait avancer et passe un tour depuis son téléphone ; l'écran hôte garde ses propres commandes
- [x] L'écran hôte montre le chef de partie (couronne) et le dit dans le salon
- [x] Suite automatique (activée par défaut) : une fois lancée, la partie tourne seule, comme un Jackbox. 5 s après chaque révélation, et au récapitulatif 6 s plus 2 s par joueur (30 s au plus) ; l'écoute et le placement attendent toujours le joueur, jamais en solo. Minuteur côté serveur (`Room.scheduleAutoAdvance`), décompte sur les boutons (« Continuer · 4 s ») et chez les autres joueurs (« Suite dans 4 s… »). Interrupteur « Suite auto » dans le salon (écran hôte et chef) et sur l'écran hôte pendant la révélation et le récapitulatif, qui sert aussi de pause ; réglage gardé quand on rejoue
- [x] Code QR pour rejoindre sans taper l'adresse : il mène à `/join/CODE` (code pré-rempli) et utilise l'adresse du réseau local, jamais `localhost`
- [x] Bouton « Copier le lien » sous l'adresse : copie le lien direct `/join/CODE` (le même que le QR code) pour l'envoyer dans une conversation ; copie à l'ancienne quand la page est en http (réseau local), sinon le lien s'affiche pour une copie à la main (`CopyLinkButton`, `src/clipboard.ts`)
- [x] Empêcher la mise en veille de l'écran (Wake Lock, `src/wakeLock.ts`, `useWakeLock`) : écran hôte dès qu'une salle est ouverte, manette du salon à la fin de partie, solo jusqu'à la fin ; verrou redemandé quand la page redevient visible. Le navigateur ne le propose qu'en HTTPS (ou `localhost`) : une manette arrivée en http sur l'adresse du réseau local peut encore se mettre en veille
- [x] Quitter l'écran met fin à la partie pour tout le monde (`host:close`, confirmation s'il y a des joueurs) : la salle est supprimée et les téléphones reviennent à l'accueil avec « L'hôte a mis fin à la partie »
- [x] L'extrait s'éteint en fondu d'une seconde dès qu'on quitte son tour (joueur suivant, récapitulatif, fin de partie, départ du joueur actif)

## Manette joueur (téléphone ou PC)

- [x] Saisie du code de salle, ou lien direct `/join/CODE` (QR code) : dans ce cas le champ code disparaît, il ne reste que le nom et l'avatar (bouton « Changer » pour corriger)
- [x] Salon : bouton « Copier le lien » à côté du nom, pour inviter d'autres joueurs depuis son téléphone
- [x] Choix du nom et d'un avatar parmi 10 avant de rejoindre ; les avatars déjà pris sont grisés en direct
- [x] Salon du chef de partie : catégories, nombre de cartes pour gagner (`GoalPicker`) et bouton de lancement ; les autres joueurs voient « Premier à N cartes » ; « Continuer », « Tour suivant » et « Passer son tour » aux bons moments
- [x] Pendant le tour d'un autre, la manette montre la frise du joueur en cours (et non plus la sienne) ; au récapitulatif, chacun voit sa propre frise
- [x] Groove pendant le tour des autres (placement, points, écrans) : voir [09-groove.md](09-groove.md)
- [x] Révélation sur tous les écrans : frise du joueur avec la carte à l'endroit choisi, en vert si juste, en rouge sinon (carte fausse affichée puis défaussée, et tous les emplacements qui étaient justes marqués d'une pastille verte) ; verdict avec le nom (« Dark a trouvé ! », « Dark n'a pas trouvé… », « Dark passe ce tour » ; « Bien joué ! » ou « Raté… » sur le téléphone de Dark) ; révélation centrée sur la manette (PC compris, la frise ne défile que si la carte jouée est cachée), « En attente de la suite… » ou « Continuer » en bas au centre ; résultat groove : voir [09-groove.md](09-groove.md)
- [x] Au tour du joueur : bouton « Écouter » (l'écran hôte joue le son, une seule écoute par tour), frise défilante avec emplacements entre les cartes, bouton « Placer ici » ; les deux boutons sont dans la colonne de gauche, visibles même sur un écran de 740x300
- [x] L'écran hôte suit l'écoute : attente du lancement, « Chargement de l'extrait… », « Écoute… », puis « place le titre dans sa frise » à la fin de l'extrait
- [x] Durée de l'extrait sur l'écran hôte : anneau autour du disque (qui tourne pendant le chargement, puis se remplit au fil de l'extrait) et temps restant (« 0:27 ») à côté de l'égaliseur ; disque de 240 px
- [x] Même chrono sur les téléphones : anneau autour du bouton « Écouter » avec les secondes restantes au tour du joueur, petit anneau dans la colonne de gauche pendant le tour d'un autre (groove)
- [x] Formulaire d'entrée sans débordement de 320 à 390 px de large
- [x] Paysage obligatoire pendant la partie : écran « Tourne ton téléphone » tant que le téléphone est en portrait (le salon et la saisie du nom restent possibles en portrait ; le formulaire passe sur deux colonnes en paysage)
- [x] Reprise automatique après une coupure ou un rechargement, et dès le réveil du téléphone
- [x] Bouton « Quitter » toujours visible pendant la partie (coin supérieur droit, confirmation) : le joueur est retiré avec sa frise ; si c'était son tour, le titre est défaussé et la main passe au suivant ; sous 2 joueurs, la partie se termine et le meilleur restant gagne
- [x] Verrouillage d'orientation en plein écran (Android seulement, optionnel)
- [x] Essai sur de vrais téléphones iOS et Android (testé jusqu'ici dans Chrome de bureau en émulation tactile)

## Récapitulatif après chaque tour de plateau

Un « tour de plateau » = tous les joueurs ont joué une fois. À la fin, l'écran hôte affiche la frise de chaque joueur (avatar, nom, cartes dans l'ordre chronologique avec l'année) avant de passer au tour suivant.

- [x] Écran de récapitulatif sur l'hôte et sur les manettes ; sur la manette, la frise du joueur est centrée au milieu de l'écran (largeur et hauteur)
- [x] Bouton « Tour suivant » (touche Entrée ou Espace aussi) ; un double clic est ignoré par le serveur
- [x] Écran hôte : le récapitulatif (et l'écran de fin) tient dans la hauteur de l'écran, « Tour suivant » toujours visible en bas ; quand les frises ne tiennent pas (beaucoup de joueurs), elles défilent toutes seules (pause de 3 s en haut, descente à 50 px/s, pause en bas, remontée), sans rien toucher ; un défilement à la main met en pause 6 s (`RecapPanel fill`, `src/autoScroll.ts`, `useAutoScroll`)
- [x] Durée d'affichage automatique : celle de la suite automatique (6 s plus 2 s par joueur)
- [x] Refonte du salon de l'écran hôte façon Jackbox (`HostLobby`, `ChipMarquee`) : la télé ne règle plus rien (catégories, objectif, commentateur et suite auto se règlent depuis le téléphone du chef, et s'affichent en lecture seule) ; cadre du haut sur toute la largeur, infos collées à gauche (en large) : QR code à gauche, et à sa droite les instructions puis le code juste dessous, avec « Copier le lien » à côté (en portrait : QR code, instructions, code centrés l'un sous l'autre) ; deux panneaux de même taille, joueurs en grands avatars (cinq par rangée, emplacements libres en pointillés affichés dès le départ, le tout grandit avec la hauteur de l'écran sur une télé (pas en portrait), bordure d'or pour le chef de partie, croix d'exclusion au survol) et « Ana prépare la partie… » avec les catégories sur deux rangées qui défilent seules quand elles dépassent ; le bouton « Lancer la partie » reste sur l'écran. Tient dans un écran de 900 px de large et 660 px de haut ou plus sans défilement (testé de 1024x768 à 1920x1080), en dessous les panneaux s'empilent et la page défile. Maquette : [salon-hote-jackbox.png](../maquettes/salon-hote-jackbox.png)
- [ ] Mise en évidence des cartes gagnées pendant le tour
