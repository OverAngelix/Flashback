import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CAMPAIGN } from "../game/campaign.js";
import { openDatabase, type Database } from "../db/database.js";
import type { Room } from "../rooms/room.js";
import { StatsStore, campaignColumn } from "./stats.js";

let db: Database;
let clock: number;
let stats: StatsStore;
const user = (pseudo: string): number => Number(db.prepare("INSERT INTO users (pseudo, pseudo_key, password_hash, created_at) VALUES (?, ?, 'x', 'x')").run(pseudo, pseudo.toLowerCase()).lastInsertRowid);
beforeEach(() => {
  db = openDatabase(":memory:");
  clock = Date.UTC(2026, 10, 29, 12);
  stats = new StatsStore(db, () => clock);
});

describe("base de données", () => {
  it("applique les migrations une seule fois", () => {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 1);
    const columns = (db.prepare("PRAGMA table_info(campagne_user)").all() as { name: string }[]).map((c) => c.name);
    for (const level of CAMPAIGN) assert.ok(columns.includes(campaignColumn(level.id)!), `${level.id} n'a pas de colonne`);
  });
});

/** Une salle réduite à ce que recordStart lit. */
const room = (mode: "solo" | "campaign" | "multi", players: string[], selection: string[], level?: string) =>
  ({ solo: mode !== "multi", level: mode === "campaign" ? { id: level } : null, selection, game: { players: players.map((name) => ({ name })) } }) as unknown as Room;

describe("parties", () => {
  it("note une ligne par partie lancée, et les compte par jour et par mode", () => {
    stats.recordStart(room("solo", ["Ana"], []));
    stats.recordStart(room("solo", ["Ana"], ["fr"]));
    stats.recordStart(room("campaign", ["Ana"], ["fr"], "premiers-pas"));
    stats.recordStart(room("multi", ["Ana", "Ben"], []));
    clock += 86_400_000;
    stats.recordStart(room("multi", ["Ana", "Ben", "Cléo"], ["pop"]));
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM stats").get() as { n: number }).n, 5, "une ligne par partie");
    assert.deepEqual(stats.dailyCounts(), [
      { day: "2026-11-30", mode: "multi", games: 1 },
      { day: "2026-11-29", mode: "campaign", games: 1 },
      { day: "2026-11-29", mode: "multi", games: 1 },
      { day: "2026-11-29", mode: "solo", games: 2 },
    ]);
    const row = db.prepare("SELECT mode, players, categories, level, played_at FROM stats WHERE id = 5").get() as Record<string, string>;
    assert.deepEqual([row.mode, JSON.parse(row.players!), JSON.parse(row.categories!), row.level], ["multi", ["Ana", "Ben", "Cléo"], ["pop"], null]);
    assert.equal(row.played_at, "2026-11-30T12:00:00.000Z");
  });
});

describe("campagne", () => {
  it("garde le meilleur nombre d'étoiles de chaque niveau dans sa colonne", () => {
    const id = user("Ana");
    db.prepare("INSERT INTO campagne_user (user_id) VALUES (?)").run(id);
    assert.equal(stats.saveStars(id, "premiers-pas", 2), true);
    assert.equal(stats.saveStars(id, "premiers-pas", 1), false);
    assert.equal(stats.saveStars(id, "pop", 3), true);
    assert.equal(stats.saveStars(id, "inconnu", 3), false);
    assert.equal(stats.saveStars(id, "pop", 4), false);
    assert.deepEqual(stats.campaignStars(id), { "premiers-pas": 2, pop: 3 });
    const row = db.prepare("SELECT cmp1, cmp2, cmp3 FROM campagne_user WHERE user_id = ?").get(id);
    assert.deepEqual({ ...row }, { cmp1: 2, cmp2: 0, cmp3: 3 });
  });

  it("crée la ligne du compte si elle manque (compte plus ancien que la table)", () => {
    const id = user("Ana");
    assert.equal(stats.saveStars(id, "pop", 1), true);
    assert.deepEqual(stats.campaignStars(id), { pop: 1 });
  });
});

describe("classement de la partie libre", () => {
  it("ne garde que le record de chaque compte, par sélection", () => {
    const [ana, ben, cleo] = [user("Ana"), user("Ben"), user("Cléo")] as [number, number, number];
    assert.equal(stats.saveScore(ana, "all", 7), true);
    clock += 1000;
    assert.equal(stats.saveScore(ben, "all", 9), true);
    assert.equal(stats.saveScore(cleo, "all", 7), true);
    assert.equal(stats.saveScore(ana, "all", 5), false);
    assert.equal(stats.saveScore(ana, "fr", 4), true);
    assert.equal(stats.saveScore(ana, "all", 0), false);
    assert.deepEqual(stats.leaderboard("all"), [
      { rank: 1, pseudo: "Ben", score: 9 },
      { rank: 2, pseudo: "Ana", score: 7 }, // à égalité, le premier arrivé
      { rank: 3, pseudo: "Cléo", score: 7 },
    ]);
    assert.deepEqual(stats.soloScores(ana), { all: 7, fr: 4 });
    assert.deepEqual(stats.leaderboardSelections(), [{ selection: "all", players: 3 }, { selection: "fr", players: 1 }]);
    assert.deepEqual(stats.leaderboard("inconnue"), []);
  });
});
