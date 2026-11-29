---
description: Régénère les captures du salon de l'écran hôte (10 joueurs, 20 catégories) dans docs/captures/ et les montre
---

Régénère les captures du salon de l'écran hôte :

1. `npm run build` dans `server/` puis dans `client/` (les captures lisent `dist/`).
2. `npm run captures` dans `e2e/` : écrit dans `docs/captures/` : `salon-peu-de-joueurs-1280x720.png` (3 joueurs, emplacements libres visibles), puis le cas chargé (10 joueurs, 20 catégories) : `salon-16-9-1280x720.png`, `salon-16-9-1920x1080.png`, `salon-tablette-ipad-paysage.png` et `salon-tablette-ipad-portrait.png`. Le script échoue si le salon déborde de l'écran.
3. Lire les cinq images avec Read pour les montrer à l'utilisateur et dire ce qui a changé ou paraît à problème. Donner les chemins complets (`/Users/stevencopinadm/Flashback/docs/captures/…`).
4. Ne pas commiter sans demande.
