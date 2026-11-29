# 01 · Catalogue musical

Statut : En cours

Le catalogue est construit par des scripts (dans `server/`) à partir de `server/src/catalog/source-tracks.ts` :

1. `npm run catalog:build` : cherche chaque titre sur iTunes et écrit `server/data/catalog.json`.
2. `npm run catalog:check` : vérifie que les liens Apple (extrait, pochette) répondent, renouvelle les liens morts via l'API `lookup` et les enregistre dans `catalog.json`.
3. `npm run catalog:verify` : recoupe avec MusicBrainz les années pas encore validées et inscrit le résultat dans le titre (`yearCheck` dans `catalog.json`) ; un titre validé n'est plus redemandé tant que son année ne change pas.

Extraits et pochettes sont lus directement chez Apple par les navigateurs (rien n'est stocké sur le serveur). Le serveur vérifie leurs liens au démarrage puis chaque jour (`server/src/catalog/links.ts`) : un lien mort est renouvelé via `lookup?id=`, et un titre qu'Apple ne fournit plus est mis de côté jusqu'à la vérification suivante.

## Version 100 titres

- [x] Format de données (`CatalogTrack`) et catégories (`server/src/catalog/types.ts`)
- [x] Liste source (94 titres uniques : 45 FR, 49 internationaux)
- [x] Script de récupération iTunes (cache incrémental, limite de débit, reprise après erreur, repli sur plusieurs boutiques)
- [x] Filtrage des versions parasites (live, remix, karaoké, hommage, commentaires…) et choix de la sortie la plus ancienne
- [x] ~~Téléchargement local des extraits et pochettes~~ remplacé par la lecture directe chez Apple (voir Décisions)
- [x] Années corrigeables à la main dans `catalog.json` (`yearSource: "manual"`)
- [~] Vérification des années, titre par titre (13 titres tranchés, 27 non concluants à relire)
- [x] « Formidable » de Stromae retiré (iTunes ne propose que des reprises karaoké)
- [x] Entrées écartées de la liste d'origine :
  - « Le Freak (version française) » de Claude François : « Le Freak » est un titre de Chic, pas de Claude François ;
  - « Love Again » d'Aya Nakamura : ce titre n'existe pas chez elle (c'est un titre de Dua Lipa) ;
  - « Les yeux revolver » corrigé en « Elle a les yeux revolver » (Marc Lavoine).

## Fiabilité des années

La date iTunes est celle de la sortie du fichier trouvé : réédition, compilation ou remaster donnent parfois une date fausse pour le jeu. Chaque titre porte `yearSource` : `itunes` (non vérifié) ou `manual` (corrigé ou confirmé à la main, avec `yearNote`). Pour corriger : éditer `year` dans `catalog.json` et passer `yearSource` à `"manual"` ; les scripts ne la modifient plus, même avec `--refresh`.

- [x] Corrections ou confirmations manuelles (13 titres)
- [x] Recoupement MusicBrainz (seuls les écarts « earlier » sont des signaux ; une année MusicBrainz plus récente désigne en général une autre version)
- [x] Titres signalés par MusicBrainz tranchés : « Quand on n'a que l'amour » (1956), « Shape of You » (2017), « Someone Like You » (2011)
- [x] « Respire » (2002), « C'est la ouate » (1986) et « Sous le vent » (2000) fixés par vos soins
- [x] « La vie en rose » de ZAZ (2013, édition collector de *Recto verso*) et « Si jamais j'oublie » (2015) confirmés le 28/11/2026 ; ce dernier est de ZAZ, pas de Zazie (l'artiste affiché vient de la liste source, corrigé)
- [x] Les 199 titres où MusicBrainz n'était pas concluant (`later` : année MusicBrainz plus récente, en général une autre version) relus par recherche web le 29/11/2026 : 196 passés en `manual` avec une source (181 confirmés, 15 corrigés : « Les feuilles mortes » 1949, « Le téléfon » 1967, « Dès que le vent soufflera » 1983, « Les démons de minuit » 1986, « Résiste » 1981, « Macumba » 1985, « Mon précieux » 2017, « Je suis » 2016, « L'amour en solitaire » 2016, « La chenille » 1977, « Les sardines » 2006, « Hands Up » 1981, « Black Horse and the Cherry Tree » 2005, « Play Hard » 2012, « Dynamite » 2010)
- [ ] 3 années laissées en l'état faute de sources concordantes : « Avec le temps » de Léo Ferré (1970 ; Wikipédia FR 1971, EN 1970), « Maldon » de Zouk Machine (1988 ; 1989 ou 1990 selon la source), « Zorba's Dance » (1965 ; 1964 pour SecondHandSongs)
- [x] « L'amour en solitaire » fixé à 2017 et « Play Hard » à 2013 par vos soins (29/11/2026)
- [ ] Corrections « probables » à contrôler si un doute apparaît : « Les sardines » (2002 → 2006), « Mon précieux » et « Je suis » (inédits de rééditions d'albums)
- [ ] Relire les années restantes en `itunes`

## Version finale (environ 1000 titres)

- [x] Format de la liste source : une ligne `"Titre - Artiste | genre, genre"` par titre, rangée par origine ; la clé de cache reste « Titre - Artiste »
- [x] Compléter `source-tracks.ts` : 1226 tubes connus, avec leurs genres (voir [02-categories.md](02-categories.md))
- [x] `npm run catalog:build` : 1214 titres jouables (441 français, 638 internationaux, 135 Europe & Latino) au 18/11/2026
- [x] ~~Remplacer les 52 titres de `catalog-misses.json`~~ : presque tous rattrapés le 28/11/2026 par la fiche de l'artiste (voir « Version 2 000 titres ») ; les introuvables sont en commentaire dans `source-tracks.ts`
- [x] Filtre des versions renforcé : mots français (instrumentale, a capella, acoustique), réenregistrements, versions accélérées, autres langues, maquettes ; une parenthèse qui parle de version, mix ou edit n'est acceptée que si elle est sans danger (« Single Version », « Radio Edit », « Mono »…) ; 50 résultats par recherche au lieu de 15 ; reprise automatique après une coupure réseau
- [x] 80 années fausses corrigées à la main (116 années vérifiées au total) (compilations datées de 1900 ou 1949, rééditions), repérées en comparant iTunes à une estimation titre par titre
- [x] Écoutés et validés : « One Love » (enregistrement de 1965), « Tom's Diner » (version de 1984) ; « Dragostea din tei » fixé sur la version de l'album *DiscO-Zone* (`| itunes:1573309498`)
- [x] Relus le 28/11/2026 : « It Must Have Been Love » passe sur la version de *Pretty Woman* (`| itunes:976541447`, 1990 au lieu de la version de Noël de 1987), « So Easy (To Fall In Love) » 2025 (2026 chez iTunes, réédition), « Ya Rayah » de Rachid Taha 1997 (single connu ; une première version existe sur l'album de 1993) ; confirmés : « Doudou » 2020, « Popcorn salé » 2022 (premier single de Santa), « Victoire » 2006
- [x] « Sandstorm » : version radio imposée (`| itunes:290340779`), la version longue du single est moins connue
- [ ] Piège : quand la ligne source change d'artiste, `catalog:build` garde l'ancienne entrée à côté de la nouvelle ; la retirer de `catalog.json` à la main
- [x] Une ligne de la liste source peut imposer son titre iTunes (`| itunes:<trackId>`) quand la recherche choisit une mauvaise version ; une variante demandée dans le titre (« (CYRIL Remix) ») doit figurer dans le titre trouvé
- [x] Vérification quotidienne des liens Apple par le serveur, renouvellement via `lookup?id=`, titres injouables écartés (`/api/health`)
- [x] `npm run catalog:check` : même vérification, nouvelles adresses enregistrées dans `catalog.json` (94/94 valides au 17/11/2026)
- [x] Tubes 2023 à 2026 : 41 titres ajoutés depuis votre liste (19 y étaient déjà) ; « Petit génie » et « Kongolese sous BBL » n'existent chez iTunes qu'en remix ; « Boy's a liar Pt. 2 » remplacé par l'original de PinkPantheress (2022)
- [x] Règle confirmée : l'année est celle de la sortie, pas celle où le titre a cartonné (« Makeba » 2015, « Kill Bill » 2022) ; 22 années récentes confirmées à la main
- [ ] Contrôle qualité sur l'ensemble (doublons, versions, années)
- [ ] Surveiller les titres retirés par la vérification quotidienne (journal du serveur, `/api/health`) et les remplacer

## Version 2 000 titres (28/11/2026)

- [x] Cinq lots ajoutés à `source-tracks.ts` (998 lignes après dédoublonnage) : français 2000-2026 (rap, pop, tendances TikTok, Videoclub, Nuit Incolore, Louisette & Amaury, Adèle Castillon), variété française d'avant 2000, classiques internationaux d'avant 2000, international 2000-2026 (dont les titres revenus par TikTok : « Another Love », « Sweater Weather », « Iris », « Pretty Little Baby »…), Europe & Latino
- [x] Règle d'origine : une chanson en anglais d'un artiste européen (eurodance, italo disco) va dans International ; Europe & Latino garde les chansons en italien, espagnol, allemand, portugais…
- [x] Au plus une dizaine de titres par artiste, et pas plusieurs du même artiste sur une même année
- [x] `npm run catalog:build` : 2234 titres jouables (675 français, 1361 internationaux, 198 Europe & Latino), 0 échec
- [x] Titres absents de la recherche iTunes (rap français, Bad Bunny…) retrouvés par la fiche de l'artiste (`search?entity=musicArtist` puis `lookup?id=<artistId>&entity=song&limit=200`) et imposés par `| itunes:<id>` : Booba, PNL, Damso, Ninho, NTM, Bad Bunny, « Bande organisée », « Petit génie », « Kongolese sous BBL » (versions originales), « Killing in the Name »…
- [x] Une trentaine de mauvaises versions corrigées par `| itunes:<id>` (remix, démo, interlude, acoustique, doublage français de « Soda Pop », groupe hommage pour « Get It On », troupe de comédie musicale pour « Amsterdam »…)
- [x] Retirés, faute d'enregistrement original chez iTunes (listés en commentaire dans `source-tracks.ts`) : « Les sucettes », « Laisse tomber les filles », « Sacré Charlemagne », « Toute la musique que j'aime », « Boulevard of Broken Dreams », « Mamma Maria », « Bécassine, c'est ma cousine », « Gaby oh Gaby » (live seulement), « Fuel » (live seulement), « Jenny from the Block » (remix seulement), « Katchi » (l'original de Nick Waterhouse, pas la version d'Ofenbach)…
- [x] Années des nouveaux titres : chaque titre a été rédigé avec une année estimée, comparée à iTunes. 785 concordent ; sur 231 écarts, 145 années corrigées à la main (`yearSource: "manual"`, note datée), les autres gardées après examen (souvent l'estimation qui se trompait : « Belinda » 1972, « Notre Dame » 2023)
- [x] Validation inscrite dans le catalogue (`yearCheck`) : les 1 210 titres d'avant la version 2 000 (relus à la main) validés d'office, les 184 réponses MusicBrainz déjà obtenues reprises (29/11/2026)
- [x] Recoupement des 876 nouveaux titres le 29/11/2026 : 815 par MusicBrainz (742 confirmés au total, 199 non concluants), les 61 que MusicBrainz n'a jamais servis (503 par vagues) et les 7 sans donnée par recherche web (68 titres : 1 année corrigée, « Crush » 2022, 67 confirmées avec une source, `yearSource: "manual"`). `npm run catalog:verify` n'a plus rien à demander. À savoir : le Mac doit rester branché et ouvert (`caffeinate -is` ne retient pas la veille sur batterie), sinon le script reste bloqué sur sa requête et il faut le relancer ; les recherches web par lots d'une douzaine de titres en parallèle sont bien plus rapides (68 titres en moins de 3 minutes, contre des heures)
- [x] Les 51 écarts « earlier » tranchés par recherche web le 29/11/2026 (`yearSource: "manual"`, note avec la sortie retenue) : 19 années corrigées (« Lettre à France » 1977, « Quand la musique est bonne » 1982, « Toute première fois » 1984, « Capitaine abandonné » et « Partenaire particulier » 1985, « Tchoin » 2016, « Un jour je marierai un ange » 2021, « Un monde parfait » 2004 (sortie italienne), « Impala » 2022, « Dis-moi » 2007, « Être à la hauteur » 2004, « Nuit sauvage » 1986, « Tout » 1996 (Québec), « N'importe quoi » 1987, « Les cornichons » 1965, « Mickey » 1981, « Nothing's Gonna Change My Love for You » 1986, « Like Glue » 2001 (45 tours jamaïcain)) ; 32 confirmées (MusicBrainz pointait un enregistrement, une démo, un promo, un homonyme ou une autre version)
- [x] Bilan de `catalog:verify` : un écart déjà tranché à la main n'est plus listé « à vérifier »
- [ ] Piège : un titre qui contient un mot de `ALT_VERSION` (« piano » dans « Piano Man ») désactive le filtre des versions pour cette recherche ; imposer l'identifiant si besoin

## Décisions

- **Lecture directe chez Apple, plus de médias sur le serveur** (17/11/2026) : le site est en ligne, un mode hors ligne n'a pas de sens. Plus de stockage (environ 1 Mo par titre), plus de rsync, et les conditions d'Apple demandent de diffuser les extraits depuis chez eux. Contrepartie : les adresses peuvent changer, d'où la vérification quotidienne.
