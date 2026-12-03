import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import { AccountStore } from "../accounts/accounts.js";
import { StatsStore } from "../accounts/stats.js";
import { Catalog, type CatalogEntry } from "../catalog/store.js";
import { openDatabase, type Database } from "../db/database.js";
import { buildApp } from "../http/app.js";
import { RoomManager } from "../rooms/manager.js";
import { AdminAuth, MIN_ADMIN_PASSWORD_LENGTH, adminCredentialsFromEnv } from "./auth.js";
import { buildOverview, lastDays, parisDay } from "./overview.js";

const NOW = Date.parse("2026-12-03T10:00:00Z");
const CREDENTIALS = { user: "patron", password: "un-mot-de-passe-long" };

const entry = (id: number): CatalogEntry => ({
  id, title: `Titre ${id}`, artist: "Artiste", year: 1960 + id, previewUrl: "https://a.test/p", artworkUrl: "https://a.test/i",
  origin: id % 2 ? "fr" : "international", genres: ["pop"],
});

describe("identifiants de l'administrateur", () => {
  it("restent désactivés sans variables, ou avec des variables incomplètes ou trop faibles", () => {
    assert.deepEqual(adminCredentialsFromEnv({}), { credentials: null });
    assert.match(adminCredentialsFromEnv({ FLASHBACK_ADMIN_USER: "a" }).warning ?? "", /vont ensemble/);
    const weak = adminCredentialsFromEnv({ FLASHBACK_ADMIN_USER: "a", FLASHBACK_ADMIN_PASSWORD: "x".repeat(MIN_ADMIN_PASSWORD_LENGTH - 1) });
    assert.equal(weak.credentials, null);
    assert.ok(weak.warning);
    assert.deepEqual(adminCredentialsFromEnv({ FLASHBACK_ADMIN_USER: " patron ", FLASHBACK_ADMIN_PASSWORD: CREDENTIALS.password }).credentials, CREDENTIALS);
  });
});

describe("connexion de l'administrateur", () => {
  it("ouvre une session pour les bons identifiants seulement, et l'expire au bout de 8 h", () => {
    let t = NOW;
    const auth = new AdminAuth(CREDENTIALS, () => t);
    assert.equal(auth.login("1.1.1.1", "patron", "mauvais"), null);
    assert.equal(auth.login("1.1.1.1", "autre", CREDENTIALS.password), null);
    const ok = auth.login("1.1.1.1", "patron", CREDENTIALS.password);
    assert.ok(ok && ok !== "blocked");
    assert.ok(auth.authenticate(ok.token));
    assert.ok(!auth.authenticate("inconnu") && !auth.authenticate(undefined));
    t += 8 * 3_600_000 + 1;
    assert.ok(!auth.authenticate(ok.token));
  });

  it("la déconnexion tue le jeton", () => {
    const auth = new AdminAuth(CREDENTIALS, () => NOW);
    const ok = auth.login("1.1.1.1", "patron", CREDENTIALS.password);
    assert.ok(ok && ok !== "blocked");
    auth.logout(ok.token);
    assert.ok(!auth.authenticate(ok.token));
  });

  it("bloque une adresse après 5 échecs, même avec le bon mot de passe ensuite, mais pas les autres", () => {
    const auth = new AdminAuth(CREDENTIALS, () => NOW);
    for (let i = 0; i < 5; i++) assert.equal(auth.login("2.2.2.2", "patron", "faux"), null);
    assert.equal(auth.login("2.2.2.2", "patron", CREDENTIALS.password), "blocked");
    const other = auth.login("3.3.3.3", "patron", CREDENTIALS.password);
    assert.ok(other && other !== "blocked");
  });
});

describe("jours à Paris", () => {
  it("compte les jours civils de Paris, pas ceux d'UTC", () => {
    assert.equal(parisDay("2026-12-03T23:30:00Z"), "2026-12-04");
    assert.equal(parisDay("2026-07-03T22:30:00Z"), "2026-07-04");
    const days = lastDays(Date.parse("2026-10-26T12:00:00Z"), 5); // changement d'heure le 25 octobre
    assert.deepEqual(days, ["2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25", "2026-10-26"]);
  });
});

describe("page d'administration (HTTP et chiffres)", () => {
  let app: FastifyInstance;
  let db: Database;
  let appOff: FastifyInstance;

  const insertGame = (mode: string, players: string[], categories: string[], level: string | null, at: string) =>
    db.prepare("INSERT INTO stats (mode, players, categories, level, played_at) VALUES (?, ?, ?, ?, ?)").run(mode, JSON.stringify(players), JSON.stringify(categories), level, at);

  before(async () => {
    const catalog = new Catalog(Array.from({ length: 10 }, (_, i) => entry(i + 1)));
    db = openDatabase(":memory:");
    const accounts = new AccountStore(db, { cost: 4, now: () => NOW });
    const stats = new StatsStore(db, () => NOW);
    const rooms = new RoomManager({ catalog, accounts });
    const ana = await accounts.register("Ana", "motdepasse");
    await accounts.register("Ben", "motdepasse");
    stats.saveStars(ana.user.id, "premiers-pas", 3);
    stats.saveStars(ana.user.id, "pop", 1);
    stats.saveScore(ana.user.id, "all", 12);
    insertGame("multi", ["Ana", "Ben", "Cléo"], ["rock"], null, "2026-12-03T09:00:00Z"); // 10 h à Paris
    insertGame("multi", ["Ana", "Ben"], [], null, "2026-12-02T19:30:00Z");
    insertGame("solo", ["Ana"], ["rock", "pop"], null, "2026-12-02T08:00:00Z");
    insertGame("campaign", ["Ana"], ["fr"], "premiers-pas", "2026-12-01T12:00:00Z");
    insertGame("solo", ["Vieux"], [], null, "2026-09-01T12:00:00Z"); // hors des 30 jours
    const auth = new AdminAuth(CREDENTIALS, () => NOW);
    app = buildApp({ catalog, rooms, accounts, stats, admin: { auth, db } });
    appOff = buildApp({ catalog, rooms, accounts, stats });
    await Promise.all([app.ready(), appOff.ready()]);
  });
  after(async () => {
    await app.close();
    await appOff.close();
  });

  const login = async (password = CREDENTIALS.password, ip = "10.1.1.1") =>
    app.inject({ method: "POST", url: "/api/admin/login", payload: { user: "patron", password }, headers: { "x-forwarded-for": ip } });

  it("refuse tout sans jeton d'administrateur, y compris avec le jeton d'un joueur", async () => {
    assert.equal((await app.inject({ url: "/api/admin/overview" })).statusCode, 401);
    const player = await app.inject({ method: "POST", url: "/api/auth/login", payload: { pseudo: "Ana", password: "motdepasse" }, headers: { "x-forwarded-for": "10.9.9.9" } });
    assert.equal(player.statusCode, 200);
    const res = await app.inject({ url: "/api/admin/overview", headers: { authorization: `Bearer ${player.json().token}` } });
    assert.equal(res.statusCode, 401);
    assert.equal((await login("mauvais-mauvais", "10.1.1.2")).statusCode, 401);
  });

  it("n'existe pas du tout quand l'administration n'est pas configurée", async () => {
    assert.equal((await appOff.inject({ method: "POST", url: "/api/admin/login", payload: { user: "patron", password: CREDENTIALS.password } })).statusCode, 404);
    assert.equal((await appOff.inject({ url: "/api/admin/overview" })).statusCode, 404);
  });

  it("n'accepte que la lecture : aucune route d'écriture hors connexion et déconnexion", async () => {
    const token = (await login()).json().token as string;
    const headers = { authorization: `Bearer ${token}` };
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      assert.equal((await app.inject({ method, url: "/api/admin/overview", headers })).statusCode, 404, method);
    }
    assert.equal((await app.inject({ url: "/api/admin/accounts", headers })).statusCode, 404);
  });

  it("donne les chiffres à l'administrateur, sans mot de passe ni hachage", async () => {
    const res = await login();
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["cache-control"], "no-store");
    const { token } = res.json();
    const overview = await app.inject({ url: "/api/admin/overview", headers: { authorization: `Bearer ${token}` } });
    assert.equal(overview.statusCode, 200);
    assert.equal(overview.headers["cache-control"], "no-store");
    assert.ok(!/password|\$2[aby]\$|token_hash/i.test(overview.body.replace(/"password"/g, "")), "aucun secret dans la réponse");

    const o = overview.json();
    assert.equal(o.totals.users, 2);
    assert.equal(o.totals.activeSessions, 3); // Ana, Ben, et la connexion d'Ana du test précédent
    assert.equal(o.totals.games, 5);
    assert.deepEqual(o.totals.byMode, { solo: 2, campaign: 1, multi: 2 });
    assert.equal(o.totals.gamesToday, 1);
    assert.equal(o.totals.gamesLast7d, 4);
    assert.equal(o.totals.usersToday, 2);
    assert.equal(o.days.length, 30);
    assert.equal(o.days.at(-1).day, "2026-12-03");
    assert.deepEqual(o.days.at(-1), { day: "2026-12-03", solo: 0, campaign: 0, multi: 1, signups: 2 });
    assert.equal(o.days.reduce((n: number, d: { solo: number; campaign: number; multi: number }) => n + d.solo + d.campaign + d.multi, 0), 4);
    assert.equal(o.byHour[10], 1); // 09:00 UTC = 10:00 à Paris
    assert.equal(o.byHour.reduce((a: number, b: number) => a + b, 0), 4);
    assert.equal(o.byWeekday.reduce((a: number, b: number) => a + b, 0), 4);
    assert.deepEqual(o.multiSizes, [{ players: 2, games: 1 }, { players: 3, games: 1 }]);
    assert.equal(o.topCategories[0].label, "Rock"); // 2 parties
    assert.ok(o.topCategories.some((c: { label: string }) => c.label === "Tout le catalogue"));

    const level = o.levels.find((l: { id: string }) => l.id === "premiers-pas");
    assert.equal(level.games, 1);
    assert.deepEqual(level.stars, [1, 0, 0, 1]);
    assert.equal(o.levels.length, 12);

    const ana = o.accounts.find((a: { pseudo: string }) => a.pseudo === "Ana");
    assert.deepEqual({ stars: ana.stars, levelsDone: ana.levelsDone, bestFrieze: ana.bestFrieze, rankedSelections: ana.rankedSelections }, { stars: 4, levelsDone: 2, bestFrieze: 12, rankedSelections: 1 });
    assert.ok(ana.lastSessionAt);
    assert.equal(o.recentGames[0].playedAt, "2026-09-01T12:00:00Z"); // la dernière insérée
    assert.deepEqual(o.recentGames.find((g: { level: string | null }) => g.level)?.level, "Premiers pas");
    assert.equal(o.live.rooms, 0);
    assert.equal(o.server.tracks, 10);
  });

  it("buildOverview compte une salle ouverte sans révéler son code ni ses joueurs", () => {
    const catalog = new Catalog(Array.from({ length: 10 }, (_, i) => entry(i + 1)));
    const rooms = new RoomManager({ catalog });
    const room = rooms.createRoom();
    const o = buildOverview({ db, catalog, rooms, now: () => NOW });
    assert.deepEqual(o.live, { rooms: 1, maxRooms: 100, multi: 1, solo: 0, players: 0, byPhase: { lobby: 1 } });
    assert.ok(!JSON.stringify(o).includes(room.code));
  });

  it("la déconnexion invalide le jeton", async () => {
    const { token } = (await login()).json();
    const headers = { authorization: `Bearer ${token}` };
    assert.equal((await app.inject({ method: "POST", url: "/api/admin/logout", headers })).statusCode, 204);
    assert.equal((await app.inject({ url: "/api/admin/overview", headers })).statusCode, 401);
  });
});
