import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import { AccountStore } from "../accounts/accounts.js";
import { StatsStore } from "../accounts/stats.js";
import { Catalog, type CatalogEntry } from "../catalog/store.js";
import { openDatabase } from "../db/database.js";
import { RoomManager } from "../rooms/manager.js";
import { buildApp } from "./app.js";

const entry = (id: number): CatalogEntry => ({
  id, title: `Titre ${id}`, artist: "Artiste", year: 1960 + id, previewUrl: "https://a.test/p", artworkUrl: "https://a.test/i",
  origin: id % 2 ? "fr" : "international", genres: ["pop"],
});

let app: FastifyInstance;
before(async () => {
  const catalog = new Catalog(Array.from({ length: 10 }, (_, i) => entry(i + 1)));
  const db = openDatabase(":memory:");
  const accounts = new AccountStore(db, { cost: 4 });
  const stats = new StatsStore(db);
  app = buildApp({ catalog, rooms: new RoomManager({ catalog, accounts }), accounts, stats });
  await app.ready();
});
after(() => app.close());

const post = (url: string, payload: unknown, token?: string, method: "POST" | "DELETE" = "POST", ip = "10.0.0.1") =>
  app.inject({ method, url, payload: payload as object, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "x-forwarded-for": ip } });

describe("comptes (HTTP)", () => {
  let token = "";

  it("inscrit, refuse un pseudo choquant ou pris, et ne renvoie jamais le mot de passe", async () => {
    const bad = await post("/api/auth/register", { pseudo: "Putain", password: "motdepasse" });
    assert.equal(bad.statusCode, 400);
    assert.match(bad.json().error, /pas accepté/);
    const weak = await post("/api/auth/register", { pseudo: "Ana", password: "court" });
    assert.equal(weak.statusCode, 400);

    const ok = await post("/api/auth/register", { pseudo: "Ana", password: "motdepasse" });
    assert.equal(ok.statusCode, 201);
    token = ok.json().token;
    assert.equal(ok.json().pseudo, "Ana");
    assert.deepEqual(ok.json().progress, { stars: {}, records: {} });
    assert.ok(!ok.body.includes("motdepasse") && !ok.body.includes("$2"));

    const dup = await post("/api/auth/register", { pseudo: "ana", password: "motdepasse" }, undefined, "POST", "10.0.0.2");
    assert.equal(dup.statusCode, 409);
  });

  it("connecte, renvoie le profil avec le jeton et refuse sans", async () => {
    const login = await post("/api/auth/login", { pseudo: "ANA", password: "motdepasse" });
    assert.equal(login.statusCode, 200);
    const me = await app.inject({ url: "/api/me", headers: { authorization: `Bearer ${login.json().token}` } });
    assert.equal(me.json().pseudo, "Ana");
    // L'échéance de la session est donnée à la connexion et au profil (la même, la session est fixe).
    assert.match(login.json().expiresAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(me.json().expiresAt, login.json().expiresAt);
    assert.equal((await app.inject({ url: "/api/me" })).statusCode, 401);
    assert.equal((await post("/api/auth/login", { pseudo: "Ana", password: "faux-faux-faux" })).statusCode, 401);
  });

  it("reprend la progression du navigateur en gardant le meilleur de chaque côté", async () => {
    const first = await post("/api/me/progress", {
      stars: { "premiers-pas": 2, pop: 3, inconnu: 3, "tour-du-monde": 9 },
      records: { all: 6, fr: 4, "fr+international": 99, "inconnue": 5, "international+fr": 5, all2: 3 },
    }, token);
    assert.equal(first.statusCode, 200);
    // all=6 ≤ 10 titres : ok ; fr=4 ≤ 5 : ok ; 99 > 10 refusé ; catégorie inconnue, clé non triée refusées.
    assert.deepEqual(first.json(), { stars: { "premiers-pas": 2, pop: 3 }, records: { all: 6, fr: 4 } });
    const second = await post("/api/me/progress", { stars: { "premiers-pas": 1, guitares: 1 }, records: { all: 3 } }, token);
    assert.deepEqual(second.json(), { stars: { "premiers-pas": 2, pop: 3, guitares: 1 }, records: { all: 6, fr: 4 } });
    assert.equal((await post("/api/me/progress", {}, "faux")).statusCode, 401);
  });

  it("publie le classement avec les pseudos et les scores seulement", async () => {
    const board = (await app.inject({ url: "/api/leaderboard?selection=all" })).json();
    assert.deepEqual(board.entries, [{ rank: 1, pseudo: "Ana", score: 6 }]);
    assert.deepEqual(board.selections.map((s: { selection: string }) => s.selection).sort(), ["all", "fr"]);
    assert.deepEqual((await app.inject({ url: "/api/leaderboard?selection=rien" })).json().entries, []);
  });

  it("bloque après trop d'échecs de connexion", async () => {
    await post("/api/auth/register", { pseudo: "Zoé", password: "motdepasse" }, undefined, "POST", "10.0.0.3");
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await post("/api/auth/login", { pseudo: "Zoé", password: "mauvais-mdp" }, undefined, "POST", `10.1.0.${i}`)).statusCode;
    assert.equal(last, 429, "le blocage suit le pseudo, même en changeant d'adresse");
    assert.equal((await post("/api/auth/login", { pseudo: "Zoé", password: "motdepasse" }, undefined, "POST", "10.1.9.9")).statusCode, 429);
  });

  it("déconnecte et supprime le compte sur demande, avec le mot de passe", async () => {
    const login = await post("/api/auth/login", { pseudo: "Ana", password: "motdepasse" });
    const t = login.json().token;
    assert.equal((await post("/api/auth/logout", {}, t)).statusCode, 204);
    assert.equal((await app.inject({ url: "/api/me", headers: { authorization: `Bearer ${t}` } })).statusCode, 401);
    assert.equal((await post("/api/me", { password: "faux-faux-faux" }, token, "DELETE")).statusCode, 401);
    assert.equal((await post("/api/me", { password: "motdepasse" }, token, "DELETE")).statusCode, 204);
    assert.deepEqual((await app.inject({ url: "/api/leaderboard?selection=all" })).json().entries, []);
  });
});
