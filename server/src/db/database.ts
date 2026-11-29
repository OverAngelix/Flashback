import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_DATA_DIR } from "../catalog/store.js";

export type Database = DatabaseSync;

/** Fichier de la base : FLASHBACK_DB, sinon server/data/flashback.db (hors de l'image, donc à monter en volume). */
export const DEFAULT_DB_PATH = process.env.FLASHBACK_DB ?? resolve(DEFAULT_DATA_DIR, "flashback.db");

/**
 * Migrations, dans l'ordre : la version de la base (`PRAGMA user_version`) est l'indice de la dernière
 * appliquée. Ne jamais modifier une migration déjà publiée, en ajouter une.
 *
 * `campagne_user` : une ligne par compte, une colonne par niveau de campagne (`cmp1` = premier niveau
 * de CAMPAIGN…), valeur = meilleur nombre d'étoiles (0 = pas réussi). Un nouveau niveau ajouté à la
 * fin de CAMPAIGN demande une migration `ALTER TABLE campagne_user ADD COLUMN cmpN …` ; l'ordre des
 * niveaux existants ne doit jamais changer (campaign.test.ts le vérifie).
 */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    pseudo        TEXT NOT NULL,
    pseudo_key    TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  -- Une ligne par partie lancée (rien d'autre : on veut savoir quelles parties ont commencé). players et categories : listes JSON (pseudos tels qu'affichés en
  -- partie ; catégories vides = tout le catalogue). mode : solo, campaign ou multi.
  CREATE TABLE stats (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    mode       TEXT NOT NULL CHECK (mode IN ('solo', 'campaign', 'multi')),
    players    TEXT NOT NULL,
    categories TEXT NOT NULL,
    level      TEXT,
    played_at  TEXT NOT NULL
  );
  CREATE INDEX stats_played_at ON stats(played_at);

  CREATE TABLE campagne_user (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    cmp1  INTEGER NOT NULL DEFAULT 0, cmp2  INTEGER NOT NULL DEFAULT 0, cmp3  INTEGER NOT NULL DEFAULT 0,
    cmp4  INTEGER NOT NULL DEFAULT 0, cmp5  INTEGER NOT NULL DEFAULT 0, cmp6  INTEGER NOT NULL DEFAULT 0,
    cmp7  INTEGER NOT NULL DEFAULT 0, cmp8  INTEGER NOT NULL DEFAULT 0, cmp9  INTEGER NOT NULL DEFAULT 0,
    cmp10 INTEGER NOT NULL DEFAULT 0, cmp11 INTEGER NOT NULL DEFAULT 0, cmp12 INTEGER NOT NULL DEFAULT 0
  );

  -- Meilleure frise d'un compte en partie libre, par sélection de catégories (clé : selectionKey).
  CREATE TABLE score_solo_users (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    selection  TEXT NOT NULL,
    score      INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, selection)
  );
  CREATE INDEX score_solo_selection ON score_solo_users(selection, score DESC);
  `,
];

/** Ouvre (et crée au besoin) la base, puis applique les migrations manquantes. `:memory:` pour les tests. */
export function openDatabase(path: string = DEFAULT_DB_PATH): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return db;
}
