import { createHash, randomBytes } from "node:crypto";
import { compare, hash } from "bcryptjs";
import { MAX_NAME_LENGTH } from "../game/types.js";
import type { Database } from "../db/database.js";
import { isOffensive, isReserved } from "./moderation.js";

/** Erreur lisible par un joueur, avec le code HTTP à renvoyer. */
export class AccountError extends Error {
  constructor(
    message: string,
    readonly status: number = 400,
  ) {
    super(message);
  }
}

export interface User {
  id: number;
  pseudo: string;
}

export const MIN_PSEUDO_LENGTH = 3;
export const MIN_PASSWORD_LENGTH = 8;
/** bcrypt ne lit que les 72 premiers octets : au-delà, deux mots de passe différents seraient confondus. */
export const MAX_PASSWORD_BYTES = 72;
const SESSION_DAYS = 90;

/** Clé d'unicité : sans accents ni casse, lettres et chiffres seulement (« Jean-Luc » = « jeanluc »). */
export function pseudoKey(pseudo: string): string {
  return pseudo
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/** Pseudo nettoyé, ou AccountError s'il est refusé. */
export function validatePseudo(raw: string): string {
  const pseudo = raw.trim().replace(/\s+/g, " ");
  if (pseudo.length < MIN_PSEUDO_LENGTH || pseudo.length > MAX_NAME_LENGTH) {
    throw new AccountError(`Le pseudo fait entre ${MIN_PSEUDO_LENGTH} et ${MAX_NAME_LENGTH} caractères.`);
  }
  if (!/^[\p{L}\p{N} _.-]+$/u.test(pseudo)) throw new AccountError("Le pseudo ne peut contenir que des lettres, des chiffres, des espaces, « _ », « - » et « . ».");
  if (!/\p{L}/u.test(pseudo)) throw new AccountError("Le pseudo doit contenir au moins une lettre.");
  if (isReserved(pseudoKey(pseudo))) throw new AccountError("Ce pseudo est réservé.");
  if (isOffensive(pseudo)) throw new AccountError("Ce pseudo n'est pas accepté. Choisis-en un autre.");
  return pseudo;
}

export function validatePassword(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) throw new AccountError(`Le mot de passe fait au moins ${MIN_PASSWORD_LENGTH} caractères.`);
  if (Buffer.byteLength(password) > MAX_PASSWORD_BYTES) throw new AccountError(`Le mot de passe est trop long (${MAX_PASSWORD_BYTES} octets au plus).`);
}

/** Limite les essais : `max` échecs par fenêtre de `windowMs` et par clé (adresse IP, pseudo). */
export class AttemptLimiter {
  private readonly hits = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  private recent(key: string): number[] {
    const since = this.now() - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > since);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }

  blocked(key: string): boolean {
    return this.recent(key).length >= this.max;
  }

  fail(key: string): void {
    this.hits.set(key, [...this.recent(key), this.now()]);
  }

  reset(key: string): void {
    this.hits.delete(key);
  }
}

export interface AccountStoreOptions {
  /** Coût de bcrypt (12 par défaut ; 4 dans les tests pour aller vite). */
  cost?: number;
  now?: () => number;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Comptes : pseudo et mot de passe (haché avec bcrypt, jamais conservé), pas d'adresse e-mail. La
 * session est un jeton aléatoire que le navigateur garde ; seule son empreinte SHA-256 est en base,
 * donc une copie de la base ne permet pas de se connecter.
 */
export class AccountStore {
  private readonly cost: number;
  private readonly now: () => number;
  /** Hachage d'un mot de passe inexistant : on le compare quand le pseudo est inconnu, pour que la durée ne révèle pas si le compte existe. */
  private readonly dummyHash: Promise<string>;

  constructor(
    private readonly db: Database,
    options: AccountStoreOptions = {},
  ) {
    this.cost = options.cost ?? 12;
    this.now = options.now ?? Date.now;
    this.dummyHash = hash("pas-un-vrai-mot-de-passe", this.cost);
  }

  async register(rawPseudo: string, password: string): Promise<{ user: User; token: string; expiresAt: string }> {
    const pseudo = validatePseudo(rawPseudo);
    validatePassword(password);
    const key = pseudoKey(pseudo);
    if (this.db.prepare("SELECT 1 FROM users WHERE pseudo_key = ?").get(key)) throw new AccountError("Ce pseudo est déjà pris.", 409);
    const passwordHash = await hash(password, this.cost);
    let id: number;
    try {
      const run = this.db
        .prepare("INSERT INTO users (pseudo, pseudo_key, password_hash, created_at) VALUES (?, ?, ?, ?)")
        .run(pseudo, key, passwordHash, new Date(this.now()).toISOString());
      id = Number(run.lastInsertRowid);
    } catch {
      // Deux inscriptions simultanées avec le même pseudo : la contrainte d'unicité tranche.
      throw new AccountError("Ce pseudo est déjà pris.", 409);
    }
    this.db.prepare("INSERT INTO campagne_user (user_id) VALUES (?)").run(id);
    return { user: { id, pseudo }, ...this.openSession(id) };
  }

  async login(rawPseudo: string, password: string): Promise<{ user: User; token: string; expiresAt: string }> {
    const row = this.db.prepare("SELECT id, pseudo, password_hash FROM users WHERE pseudo_key = ?").get(pseudoKey(rawPseudo)) as
      | { id: number; pseudo: string; password_hash: string }
      | undefined;
    const ok = await compare(password.slice(0, 200), row?.password_hash ?? (await this.dummyHash));
    if (!row || !ok) throw new AccountError("Pseudo ou mot de passe incorrect.", 401);
    return { user: { id: row.id, pseudo: row.pseudo }, ...this.openSession(row.id) };
  }

  /** L'utilisateur d'un jeton de session, null s'il est inconnu ou expiré. */
  authenticate(token: string | undefined): User | null {
    if (!token || token.length > 64) return null;
    const row = this.db
      .prepare("SELECT u.id, u.pseudo, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?")
      .get(sha256(token)) as { id: number; pseudo: string; expires_at: string } | undefined;
    if (!row) return null;
    if (Date.parse(row.expires_at) <= this.now()) {
      this.logout(token);
      return null;
    }
    return { id: row.id, pseudo: row.pseudo };
  }

  /** Échéance (date ISO) de la session d'un jeton, null s'il est inconnu ou expiré. Fixe : le jeton ne la repousse pas. */
  sessionExpiry(token: string | undefined): string | null {
    if (!token || token.length > 64) return null;
    const row = this.db.prepare("SELECT expires_at FROM sessions WHERE token_hash = ?").get(sha256(token)) as { expires_at: string } | undefined;
    return row && Date.parse(row.expires_at) > this.now() ? row.expires_at : null;
  }

  logout(token: string): void {
    this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
  }

  /** Supprime le compte et tout ce qui s'y rattache (sessions, campagne, scores) ; les parties des statistiques ne portent que des pseudos de partie. */
  async deleteAccount(userId: number, password: string): Promise<void> {
    const row = this.db.prepare("SELECT password_hash FROM users WHERE id = ?").get(userId) as { password_hash: string } | undefined;
    if (!row || !(await compare(password.slice(0, 200), row.password_hash))) throw new AccountError("Mot de passe incorrect.", 401);
    this.db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  }

  /** Supprime les sessions expirées. */
  purgeSessions(): void {
    this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date(this.now()).toISOString());
  }

  private openSession(userId: number): { token: string; expiresAt: string } {
    const token = randomBytes(32).toString("base64url");
    const now = this.now();
    const expiresAt = new Date(now + SESSION_DAYS * 86_400_000).toISOString();
    this.db
      .prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .run(sha256(token), userId, new Date(now).toISOString(), expiresAt);
    return { token, expiresAt };
  }
}
