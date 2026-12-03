# Déploiement sur le VPS

Même chaîne que SDPC : GitHub Actions construit deux images et les pousse dans le registre privé, Keel les voit changer et relance les pods K3s, Traefik sert le tout en HTTPS.

Domaine : **flashback.moonfeather.fr** (`<DOMAINE>` dans les modèles et les commandes ci-dessous).

```
git push main
   └─ GitHub Actions : type-check, tests, docker build, docker push (:latest)
         └─ Keel (VPS) relance le pod
               └─ K3s : Deployment → Service → IngressRoute (Traefik, Let's Encrypt)
```

## Images

| Image | Contenu | Workflow, déclenché par |
| --- | --- | --- |
| `<registre>/flashback-client:latest` | nginx + build Vite | `deploy-client.yml` : `client/**` ou `server/src/**` |
| `<registre>/flashback-server:latest` | Node, Fastify, WebSocket, `data/catalog.json` | `deploy-server.yml` : `server/**` |

Secrets du dépôt GitHub : `REGISTRY_URL`, `REGISTRY_USERNAME`, `REGISTRY_PASSWORD` (les mêmes que SDPC).

Différences avec SDPC :

- **L'image client se construit depuis la racine du dépôt** (`docker build -f client/docker/Dockerfile .`) : le client importe les types du protocole depuis `server/src` (alias `@server`). Les exclusions sont dans `client/docker/Dockerfile.dockerignore`.
- **Deux chemins vont au serveur** : `/api` et `/ws` (WebSocket). Traefik relaie le WebSocket sans réglage ; le client passe en `wss://` de lui-même en HTTPS. nginx répond 502 sur ces chemins si la route manque.
- **Une base SQLite, pas de médias** : le catalogue (`catalog.json`) est dans l'image, mais les comptes, statistiques et scores sont dans un fichier `flashback.db` sur un volume (voir « Base de données » ci-dessous). Extraits et pochettes sont lus par les navigateurs directement chez Apple ; le serveur doit pouvoir joindre `itunes.apple.com` et le CDN d'Apple pour vérifier les liens.
- **Pas de sous-domaine d'API** : seule l'`IngressRoute` du client existe.

## Sur le VPS

Modèles dans [`docs/deploy/`](docs/deploy/), à copier en remplaçant `<REGISTRE>` et `<DOMAINE>` :

```
/home/deploy/apps-k3s/
├── flashback-client/
│   ├── deployment.yaml
│   ├── service.yaml
│   └── ingressroute.yaml      ← /api et /ws vers le serveur ; le reste vers nginx
└── flashback-server/
    ├── deployment.yaml
    └── service.yaml
```

Le middleware `https-redirect` du namespace `dev` existe déjà (créé pour SDPC) : ne pas le recréer.

```bash
cd /home/deploy/apps-k3s/flashback-server && kubectl apply -f .
cd /home/deploy/apps-k3s/flashback-client && kubectl apply -f .
```

## Base de données (comptes, statistiques, classement)

Un fichier SQLite `/app/db/flashback.db`, créé au premier démarrage (les tables aussi, par migrations), sur un volume K3s (`docs/deploy/flashback-server/pvc.yaml`, 1 Gi, classe `local-path` par défaut). Sans ce volume, la base serait perdue à chaque nouvelle image.

**Première mise en place (avant de pousser la version avec les comptes)** :

```bash
cd /home/deploy/apps-k3s/flashback-server
# copier pvc.yaml et le nouveau deployment.yaml (volume + fsGroup 1000), puis :
kubectl apply -f pvc.yaml
kubectl apply -f deployment.yaml
kubectl -n dev get pvc flashback-db      # Bound (ou Pending jusqu'au premier pod : normal avec local-path)
kubectl -n dev logs deploy/flashback-server | grep "Base de données"
```

`fsGroup: 1000` donne à l'utilisateur `node` de l'image le droit d'écrire dans le volume ; sans lui, le serveur s'arrête au démarrage (`unable to open database file`).

**Page d'administration** (`/administration-flashback`, lecture seule : comptes, parties par jour, heures de jeu, catégories, campagne, dernières parties avec les pseudos, état du serveur). Barrée par un identifiant et un mot de passe propres à l'administrateur, lus dans l'environnement du serveur ; sans eux la page n'existe pas (le serveur répond 404). Le mot de passe fait 12 caractères au moins, sinon la page reste désactivée (un avertissement est écrit dans les journaux) :

```bash
kubectl -n dev create secret generic flashback-admin \
  --from-literal=user='<identifiant>' --from-literal=password='<mot de passe long>'
kubectl -n dev rollout restart deploy/flashback-server   # à refaire si le Secret change
kubectl -n dev logs deploy/flashback-server | grep Administration   # « Administration activée… »
```

Les sessions administrateur durent 8 h et sont en mémoire : un redémarrage du serveur déconnecte. Cinq échecs de connexion bloquent une adresse 15 minutes.

**Consulter les statistiques** (lecture seule, le jeu peut tourner pendant ce temps). Une ligne de `stats` par partie lancée, à partir de la mise en ligne de la version avec les comptes : avant, rien n'était enregistré. Les dates sont en UTC.

Parties par jour et par mode, et nombre de comptes :

```bash
kubectl -n dev exec deploy/flashback-server -- node --disable-warning=ExperimentalWarning -e "
const db = new (require('node:sqlite').DatabaseSync)('/app/db/flashback.db', { readOnly: true });
console.table(db.prepare('SELECT substr(played_at,1,10) AS jour, mode, COUNT(*) AS parties FROM stats GROUP BY jour, mode ORDER BY jour DESC, mode LIMIT 42').all());
console.log(db.prepare('SELECT COUNT(*) AS comptes FROM users').get());
"
```

Les 10 dernières parties (`players` est une liste JSON de pseudos, `categories` vide = tout le catalogue) :

```bash
kubectl -n dev exec deploy/flashback-server -- node --disable-warning=ExperimentalWarning -e "
const db = new (require('node:sqlite').DatabaseSync)('/app/db/flashback.db', { readOnly: true });
console.table(db.prepare('SELECT id, mode, players, categories, level, played_at FROM stats ORDER BY id DESC LIMIT 10').all());
"
```

Toutes les parties, de la plus récente à la plus ancienne, avec le total (la liste peut devenir longue : pour la lire à tête reposée, ajouter `| less` ou voir la copie de la base plus bas) :

```bash
kubectl -n dev exec deploy/flashback-server -- node --disable-warning=ExperimentalWarning -e "
const db = new (require('node:sqlite').DatabaseSync)('/app/db/flashback.db', { readOnly: true });
console.table(db.prepare('SELECT id, mode, players, categories, level, played_at FROM stats ORDER BY id DESC').all());
console.log(db.prepare('SELECT COUNT(*) AS parties_au_total FROM stats').get());
"
```

Comptes et classement (ne jamais sélectionner `password_hash`) :

```bash
kubectl -n dev exec deploy/flashback-server -- node --disable-warning=ExperimentalWarning -e "
const db = new (require('node:sqlite').DatabaseSync)('/app/db/flashback.db', { readOnly: true });
console.table(db.prepare('SELECT id, pseudo, created_at FROM users ORDER BY id').all());
console.table(db.prepare('SELECT u.pseudo, s.selection, s.score FROM score_solo_users s JOIN users u ON u.id = s.user_id ORDER BY s.score DESC LIMIT 10').all());
"
```

**Le volume survit aux déploiements.** Un `PersistentVolumeClaim` existe indépendamment des pods : quand Keel remplace le pod par une nouvelle image, le même volume est remonté et la base est intacte. Elle n'est perdue que si le volume est supprimé : `kubectl delete pvc flashback-db`, `kubectl delete -f .` dans le dossier (qui contient `pvc.yaml`) ou la suppression du namespace. Avec `local-path`, supprimer le volume efface aussi les données du disque. Pour appliquer, toujours `kubectl apply`, jamais `kubectl delete -f`.

**Mot de passe perdu** (pas d'e-mail : le joueur vous contacte). Le pseudo se donne en minuscules, sans accents ni espaces ni ponctuation (« Jean-Luc » devient `jeanluc`) ; le nouveau mot de passe fait 8 caractères au moins. Ses sessions sont fermées, il devra se reconnecter :

```bash
kubectl -n dev exec deploy/flashback-server -- node --disable-warning=ExperimentalWarning -e "
const { DatabaseSync } = require('node:sqlite'); const bcrypt = require('bcryptjs');
const db = new DatabaseSync('/app/db/flashback.db');
const pseudo = 'ana', motDePasse = 'NouveauMdp123';
const u = db.prepare('SELECT id FROM users WHERE pseudo_key = ?').get(pseudo);
if (!u) throw new Error('Aucun compte à ce pseudo');
db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(motDePasse, 12), u.id);
db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
console.log('Mot de passe réinitialisé');
"
```

Donnez ensuite le mot de passe au joueur, qui peut se connecter avec.

**Sauvegarde** : le fichier est en mode WAL, donc copier aussi `flashback.db-wal`, ou mieux une copie cohérente :

```bash
kubectl -n dev exec deploy/flashback-server -- node --disable-warning=ExperimentalWarning -e \
  "new (require('node:sqlite').DatabaseSync)('/app/db/flashback.db').exec(\"VACUUM INTO '/app/db/backup.db'\")"
kubectl -n dev cp $(kubectl -n dev get pod -l app=flashback-server -o name | cut -d/ -f2):/app/db/backup.db ./flashback-backup-$(date +%F).db
```

À faire de temps en temps : les comptes n'existent que dans ce fichier.

## Catalogue et liens Apple

Le catalogue est lu **au démarrage**, depuis l'image : ajouter des titres, c'est `catalog:build` en local puis push de `catalog.json`.

Apple change parfois les adresses des extraits. Le serveur vérifie tous les liens au démarrage puis toutes les 24 heures : un lien mort est renouvelé via l'API `lookup` (en mémoire), un titre qu'Apple ne fournit plus est écarté jusqu'à la vérification suivante. Le journal le signale (`Liens Apple vérifiés : …`) et `/api/health` en donne l'état :

```bash
curl https://<DOMAINE>/api/health
# {"status":"ok","tracks":94,"unavailable":0,"linksCheckedAt":"2026-11-17T13:30:00.000Z"}
```

Pour enregistrer les liens renouvelés dans le dépôt : `npm run catalog:check` dans `server/`, puis push de `catalog.json`.

### Migration depuis les médias stockés

Si une version précédente a été déployée avec `data/media/` monté : appliquer le nouveau `deployment.yaml` et l'`ingressroute.yaml` (sans `/media`), puis supprimer le dossier.

```bash
cd /home/deploy/apps-k3s/flashback-server && kubectl apply -f deployment.yaml
cd /home/deploy/apps-k3s/flashback-client && kubectl apply -f ingressroute.yaml
rm -rf /home/deploy/apps-k3s/flashback-server/media
```

## Points d'attention

- **Les parties vivent en mémoire** : une seule réplique (`strategy: Recreate`), et chaque nouvelle image serveur coupe les parties en cours. Ne pas pousser sur `server/` pendant une soirée.
- **`keel.sh/match-tag: "true"`** est indispensable avec le seul tag `latest`, sinon Keel ne relance jamais le pod.
- **DNS** : le domaine doit pointer vers le VPS avant la première demande de certificat.
- **Accès public** : n'importe qui connaissant l'adresse peut créer une salle, et il n'y a pas encore de limite de débit.
- Le journal du serveur signale `client/dist absent` au démarrage : normal, c'est nginx qui sert le client.

## Contrôles

```bash
kubectl -n dev get pods | grep flashback
kubectl -n dev logs deployment/flashback-server
kubectl -n dev get svc,endpoints flashback-server flashback-client
curl -i https://<DOMAINE>/api/health
curl -I https://<DOMAINE>/host           # 200 (nginx, repli sur index.html)
curl -I http://<DOMAINE>/                # 301/308 vers https
kubectl -n dev rollout restart deployment/flashback-server   # forcer sans attendre Keel
```
