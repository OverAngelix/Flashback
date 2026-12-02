import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { openDatabase, type Database } from "../db/database.js";
import { AccountError, AccountStore, AttemptLimiter, pseudoKey, validatePassword, validatePseudo } from "./accounts.js";

let db: Database;
let clock: number;
let accounts: AccountStore;
beforeEach(() => {
  db = openDatabase(":memory:");
  clock = Date.UTC(2026, 10, 29);
  accounts = new AccountStore(db, { cost: 4, now: () => clock });
});

const rejects = (fn: () => Promise<unknown> | unknown, status?: number) =>
  assert.rejects(async () => fn(), (e: unknown) => e instanceof AccountError && (status === undefined || e.status === status));

describe("pseudo et mot de passe", () => {
  it("nettoie et valide le pseudo", () => {
    assert.equal(validatePseudo("  Jean   Luc "), "Jean Luc");
    for (const bad of ["ab", "x".repeat(17), "Jean<script>", "1234", "Admin", "putain"]) assert.throws(() => validatePseudo(bad), AccountError, bad);
  });

  it("exige 8 à 72 octets de mot de passe", () => {
    validatePassword("12345678");
    assert.throws(() => validatePassword("1234567"), AccountError);
    assert.throws(() => validatePassword("é".repeat(37)), AccountError); // 74 octets
  });

  it("confond les pseudos qui ne diffèrent que par la casse, les accents et la ponctuation", () => {
    assert.equal(pseudoKey("Jean-Luc"), pseudoKey("jean luc"));
    assert.equal(pseudoKey("Zoë"), pseudoKey("ZOE"));
  });
});

describe("comptes", () => {
  it("crée un compte, hache le mot de passe et ne garde que l'empreinte du jeton", async () => {
    const { user, token } = await accounts.register("Ana", "motdepasse");
    assert.equal(user.pseudo, "Ana");
    const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id) as { password_hash: string };
    assert.match(row.password_hash, /^\$2[aby]\$04\$/);
    assert.ok(!row.password_hash.includes("motdepasse"));
    const session = db.prepare("SELECT token_hash FROM sessions").get() as { token_hash: string };
    assert.notEqual(session.token_hash, token);
    assert.deepEqual(accounts.authenticate(token), user);
    assert.ok(db.prepare("SELECT 1 FROM campagne_user WHERE user_id = ?").get(user.id), "ligne de campagne créée");
  });

  it("refuse un pseudo déjà pris, sans tenir compte de la casse", async () => {
    await accounts.register("Ana", "motdepasse");
    await rejects(() => accounts.register("ANA", "autremotdepasse"), 409);
    await rejects(() => accounts.register("An-a", "autremotdepasse"), 409);
  });

  it("connecte avec le bon mot de passe seulement, sans dire lequel des deux est faux", async () => {
    await accounts.register("Ana", "motdepasse");
    const ok = await accounts.login("ana", "motdepasse");
    assert.equal(ok.user.pseudo, "Ana");
    await rejects(() => accounts.login("Ana", "mauvais-mdp"), 401);
    await assert.rejects(() => accounts.login("Inconnu", "motdepasse"), { message: "Pseudo ou mot de passe incorrect." });
  });

  it("ferme la session à la déconnexion et quand elle expire", async () => {
    const { token } = await accounts.register("Ana", "motdepasse");
    assert.ok(accounts.authenticate(token));
    clock += 91 * 86_400_000;
    assert.equal(accounts.authenticate(token), null);
    const again = await accounts.login("Ana", "motdepasse");
    accounts.logout(again.token);
    assert.equal(accounts.authenticate(again.token), null);
    assert.equal(accounts.authenticate(undefined), null);
    assert.equal(accounts.authenticate("n'importe quoi"), null);
  });

  it("donne l'échéance fixe de la session : 90 jours après la connexion, sans être repoussée par l'usage", async () => {
    const { token, expiresAt } = await accounts.register("Ana", "motdepasse");
    assert.equal(expiresAt, new Date(Date.UTC(2026, 10, 29) + 90 * 86_400_000).toISOString());
    assert.equal(accounts.sessionExpiry(token), expiresAt);
    clock += 60 * 86_400_000;
    assert.ok(accounts.authenticate(token));
    assert.equal(accounts.sessionExpiry(token), expiresAt);
    clock += 31 * 86_400_000;
    assert.equal(accounts.sessionExpiry(token), null);
    assert.equal(accounts.sessionExpiry(undefined), null);
    assert.equal(accounts.sessionExpiry("n'importe quoi"), null);
  });

  it("supprime le compte avec ses sessions, sa campagne et ses scores", async () => {
    const { user, token } = await accounts.register("Ana", "motdepasse");
    db.prepare("INSERT INTO score_solo_users (user_id, selection, score, updated_at) VALUES (?, 'all', 5, 'x')").run(user.id);
    await rejects(() => accounts.deleteAccount(user.id, "mauvais-mdp"), 401);
    await accounts.deleteAccount(user.id, "motdepasse");
    assert.equal(accounts.authenticate(token), null);
    for (const table of ["users", "sessions", "campagne_user", "score_solo_users"]) {
      assert.equal((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n, 0, table);
    }
  });
});

describe("limite d'essais", () => {
  it("bloque après le maximum d'échecs, puis libère quand la fenêtre est passée", () => {
    let t = 0;
    const limiter = new AttemptLimiter(3, 1000, () => t);
    for (let i = 0; i < 3; i++) limiter.fail("a");
    assert.equal(limiter.blocked("a"), true);
    assert.equal(limiter.blocked("b"), false);
    t = 1001;
    assert.equal(limiter.blocked("a"), false);
    limiter.fail("a");
    limiter.reset("a");
    assert.equal(limiter.blocked("a"), false);
  });
});
