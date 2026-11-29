import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Catalog, type CatalogEntry } from "../catalog/store.js";
import { openDatabase } from "../db/database.js";
import { correctPositions } from "../game/types.js";
import type { ClientMessage, ServerMessage } from "../net/protocol.js";
import { RoomManager } from "../rooms/manager.js";
import type { Connection } from "../rooms/room.js";
import { AccountStore } from "./accounts.js";
import { StatsStore } from "./stats.js";

class Conn implements Connection {
  sent: ServerMessage[] = [];
  send(m: ServerMessage) {
    this.sent.push(m);
  }
  close() {}
}

const entry = (id: number, year: number): CatalogEntry => ({
  id, title: `T${id}`, artist: "A", year, previewUrl: "https://a.test/p", artworkUrl: "https://a.test/i", origin: "fr", genres: ["pop"],
});
const catalog = new Catalog(Array.from({ length: 30 }, (_, i) => entry(i + 1, 1950 + i)));

let manager: RoomManager;
let accounts: AccountStore;
let stats: StatsStore;
let token: string;
beforeEach(async () => {
  const db = openDatabase(":memory:");
  accounts = new AccountStore(db, { cost: 4 });
  stats = new StatsStore(db);
  manager = new RoomManager({
    catalog, accounts, onError: (e) => { throw e; },
    onGameStart: (room) => stats.recordStart(room),
    onGameEnd: (room) => stats.recordResult(room),
  });
  token = (await accounts.register("Ana", "motdepasse")).token;
});

function open(message: ClientMessage) {
  const conn = new Conn();
  const session = manager.connect(conn);
  const send = (m: ClientMessage) => session.handle(JSON.stringify(m));
  send(message);
  const code = (conn.sent.find((m) => m.type === "session") as Extract<ServerMessage, { type: "session" }>).code;
  return { send, room: manager.get(code)! };
}

/** Joue la partie du joueur seul : il place bien (`good`) ou mal le titre à chaque tour. */
function play(solo: ReturnType<typeof open>, good: (round: number) => boolean) {
  const game = solo.room.game;
  const me = game.players[0]!;
  for (let guard = 0; guard < 60 && game.phase !== "finished"; guard++) {
    if (game.phase === "awaiting-placement") {
      solo.send({ type: "player:play" });
      const positions = correctPositions(me.timeline, game.current!.year);
      const wrong = [...Array(me.timeline.length + 1).keys()].find((i) => !positions.includes(i));
      solo.send({ type: "player:place", position: good(game.round) ? positions[0]! : (wrong ?? positions[0]!) });
    } else {
      solo.send({ type: "host:advance", from: game.phase });
    }
  }
  assert.equal(game.phase, "finished");
}

describe("statistiques et résultats des parties", () => {
  it("note la partie au départ, puis inscrit la plus longue frise au compte connecté", () => {
    const solo = open({ type: "solo:create", name: "Pseudo libre", avatar: 0, level: null, token });
    assert.equal(solo.room.game.players[0]!.name, "Ana", "le compte joue sous son pseudo");
    solo.send({ type: "host:start" });
    assert.deepEqual(stats.dailyCounts().map((d) => [d.mode, d.games]), [["solo", 1]]);
    // Trois tours réussis, puis les trois vies perdues.
    play(solo, (round) => round <= 3);
    assert.deepEqual(stats.dailyCounts().map((d) => [d.mode, d.games]), [["solo", 1]]);
    assert.deepEqual(stats.soloScores(1), { all: 4 }); // carte de départ + 3
  });

  it("n'inscrit rien au compte sans jeton valide, mais compte quand même la partie", () => {
    const solo = open({ type: "solo:create", name: "Anonyme", avatar: 0, level: null, token: "jeton-invalide" });
    assert.equal(solo.room.game.players[0]!.name, "Anonyme");
    solo.send({ type: "host:start" });
    play(solo, (round) => round <= 3);
    assert.deepEqual(stats.soloScores(1), {});
    assert.equal(stats.dailyCounts()[0]!.games, 1, "la partie est comptée même sans compte");
  });

  it("donne des étoiles au niveau de campagne réussi, selon les vies restantes", () => {
    const solo = open({ type: "solo:create", name: "x", avatar: 0, level: "premiers-pas", token });
    play(solo, (round) => round !== 2); // une erreur : 2 vies restantes à l'arrivée
    assert.deepEqual(stats.campaignStars(1), { "premiers-pas": 2 });
    assert.deepEqual(stats.dailyCounts().map((d) => [d.mode, d.games]), [["campaign", 1]]);
  });

  it("ne donne rien pour un niveau perdu, et compte une partie multi sans toucher aux comptes", () => {
    const lost = open({ type: "solo:create", name: "x", avatar: 0, level: "premiers-pas", token });
    play(lost, () => false);
    assert.deepEqual(stats.campaignStars(1), {});

    const host = new Conn();
    const hostSession = manager.connect(host);
    hostSession.handle(JSON.stringify({ type: "host:create" }));
    const code = (host.sent.find((m) => m.type === "session") as Extract<ServerMessage, { type: "session" }>).code;
    for (const name of ["Ben", "Cléo"]) manager.connect(new Conn()).handle(JSON.stringify({ type: "player:join", code, name, avatar: name === "Ben" ? 1 : 2 }));
    hostSession.handle(JSON.stringify({ type: "host:start" }));
    const multi = db().prepare("SELECT mode, players FROM stats WHERE mode = 'multi'").get() as { mode: string; players: string };
    assert.deepEqual(JSON.parse(multi.players), ["Ben", "Cléo"]);
  });
});

// La base de la partie multi est relue directement : on la retrouve depuis le magasin.
function db() {
  return (stats as unknown as { db: ReturnType<typeof openDatabase> }).db;
}
