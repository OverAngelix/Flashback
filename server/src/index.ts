import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { AdminAuth, adminCredentialsFromEnv } from "./admin/auth.js";
import { AccountStore } from "./accounts/accounts.js";
import { StatsStore } from "./accounts/stats.js";
import { openDatabase, DEFAULT_DB_PATH } from "./db/database.js";
import { watchLinks } from "./catalog/links.js";
import { DEFAULT_DATA_DIR, loadCatalog } from "./catalog/store.js";
import { buildApp } from "./http/app.js";
import { RoomManager } from "./rooms/manager.js";

const port = Number(process.env.PORT ?? 3000);

const { catalog, skipped } = await loadCatalog();
if (skipped.length > 0) {
  console.warn(`${skipped.length} titre(s) ignoré(s), sans adresse d'extrait ou de pochette (relancer npm run catalog:build) :`);
  for (const q of skipped) console.warn(`  - ${q}`);
}

const db = openDatabase();
console.log(`Base de données : ${DEFAULT_DB_PATH}`);
const accounts = new AccountStore(db);
const stats = new StatsStore(db);

const rooms = new RoomManager({
  catalog,
  accounts,
  onGameEnd: (room) => stats.recordResult(room),
  onGameStart: (room) => {
    stats.recordStart(room);
    const names = room.game.players.map((p) => p.name).join(", ");
    const where = room.solo ? `solo${room.level ? `, niveau ${room.level.id}` : ""}` : `salle ${room.code}`;
    console.log(`[INFO] PARTIE COMMENCE avec les utilisateurs : ${names} (${where})`);
  },
});
const clientDir = resolve(DEFAULT_DATA_DIR, "../../client/dist");
if (!existsSync(clientDir)) console.warn("client/dist absent : lancer npm run build dans client/ (ou utiliser le serveur de dev Vite).");
// Extraits et pochettes sont lus chez Apple : leurs adresses sont vérifiées au démarrage puis chaque jour.
const links = watchLinks(catalog);
const { credentials: adminCredentials, warning: adminWarning } = adminCredentialsFromEnv();
if (adminWarning) console.warn(adminWarning);
const admin = adminCredentials ? { auth: new AdminAuth(adminCredentials), db, dbPath: DEFAULT_DB_PATH } : undefined;
if (admin) console.log("Administration activée sur /administration-flashback (lecture seule).");
const app = buildApp({ catalog, rooms, accounts, stats, admin, links: links.state, clientDir, logger: true });
setInterval(() => rooms.sweep(), 60_000).unref();
setInterval(() => accounts.purgeSessions(), 6 * 3_600_000).unref();
// 0.0.0.0 : les téléphones du réseau local doivent pouvoir joindre le serveur.
await app.listen({ port, host: "0.0.0.0" });

const lan = Object.values(networkInterfaces())
  .flat()
  .filter((i) => i && i.family === "IPv4" && !i.internal)
  .map((i) => `http://${i!.address}:${port}`);
console.log(`${catalog.tracks.length} titres chargés. Joignable sur ${["http://localhost:" + port, ...lan].join(" ou ")}`);
