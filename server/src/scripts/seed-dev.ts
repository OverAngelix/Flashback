import { AccountError, AccountStore } from "../accounts/accounts.js";
import { StatsStore } from "../accounts/stats.js";
import { CAMPAIGN } from "../game/campaign.js";
import { DEFAULT_DB_PATH, openDatabase } from "../db/database.js";

/**
 * Remplit la base LOCALE de données de test : comptes (mot de passe « motdepasse »), étoiles de
 * campagne, records de partie libre pour le classement et une quinzaine de jours de parties.
 *   npm run db:seed            ajoute ce qui manque
 *   npm run db:seed -- --reset vide d'abord les tables
 * À ne jamais lancer sur la base du VPS.
 */
const PASSWORD = "motdepasse";
const NAMES = ["Ana", "Ben", "Cléo", "Dark", "Emma", "Farid", "Gaëlle", "Hugo", "Inès", "Jules"];
const SELECTIONS: { key: string; categories: string[] }[] = [
  { key: "all", categories: [] },
  { key: "fr", categories: ["fr"] },
  { key: "metal+rock", categories: ["metal", "rock"] },
  { key: "era-1980+era-1990", categories: ["era-1980", "era-1990"] },
];

// Générateur reproductible : deux lancements donnent les mêmes données.
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
const between = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;

const db = openDatabase();
console.log(`Base : ${DEFAULT_DB_PATH}`);
if (process.argv.includes("--reset")) {
  for (const table of ["sessions", "score_solo_users", "campagne_user", "stats", "users"]) db.exec(`DELETE FROM ${table}`);
  console.log("Tables vidées.");
}

const accounts = new AccountStore(db, { cost: 8 }); // un coût bas suffit pour des comptes de test
const stats = new StatsStore(db);

for (const [i, name] of NAMES.entries()) {
  let id: number;
  try {
    id = (await accounts.register(name, PASSWORD)).user.id;
  } catch (error) {
    if (error instanceof AccountError && error.status === 409) continue; // déjà là
    throw error;
  }
  // Les premiers comptes sont plus avancés : de plus en plus de niveaux réussis.
  const done = Math.max(0, CAMPAIGN.length - i * 2 - between(0, 2));
  for (const level of CAMPAIGN.slice(0, done)) stats.saveStars(id, level.id, between(1, 3));
  for (const s of SELECTIONS) if (rand() < (s.key === "all" ? 0.9 : 0.6)) stats.saveScore(id, s.key, between(3, 16 - i));
}
db.exec("DELETE FROM sessions"); // les jetons d'inscription ne servent à rien

const games = (db.prepare("SELECT COUNT(*) AS n FROM stats").get() as { n: number }).n;
if (games === 0) {
  const insert = db.prepare("INSERT INTO stats (mode, players, categories, level, played_at) VALUES (?, ?, ?, ?, ?)");
  const now = Date.now();
  for (let day = 14; day >= 0; day--) {
    for (let n = between(2, 9); n > 0; n--) {
      const at = new Date(now - day * 86_400_000 - between(0, 86_000) * 1000).toISOString();
      const kind = rand();
      const categories = pick(SELECTIONS).categories;
      if (kind < 0.35) insert.run("solo", JSON.stringify([pick(NAMES)]), JSON.stringify(categories), null, at);
      else if (kind < 0.6) insert.run("campaign", JSON.stringify([pick(NAMES)]), JSON.stringify(CAMPAIGN[0]!.categories), pick(CAMPAIGN).id, at);
      else insert.run("multi", JSON.stringify(NAMES.filter(() => rand() < 0.4).concat("Toi")), JSON.stringify(categories), null, at);
    }
  }
}

const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
console.log(`Comptes : ${count("users")} (mot de passe « ${PASSWORD} »), parties : ${count("stats")}, scores : ${count("score_solo_users")}`);
console.table(stats.leaderboard("all", 5));
