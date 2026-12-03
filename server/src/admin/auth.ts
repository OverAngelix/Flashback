import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { AttemptLimiter } from "../accounts/accounts.js";

/** Longueur minimale du mot de passe administrateur : la page est publique, seul ce mot de passe la protège. */
export const MIN_ADMIN_PASSWORD_LENGTH = 12;
const SESSION_MS = 8 * 3_600_000;

export interface AdminCredentials {
  user: string;
  password: string;
}

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Compare en temps constant (empreintes de même taille, quelle que soit la longueur saisie). */
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/**
 * Identifiants de l'administrateur lus dans l'environnement (FLASHBACK_ADMIN_USER et
 * FLASHBACK_ADMIN_PASSWORD). Absents ou trop faibles : null, et la page d'administration n'existe pas.
 * Ce n'est volontairement pas un compte de joueur : aucune ligne de `users`, rien à deviner par
 * l'inscription, et un joueur ne devient jamais administrateur.
 */
export function adminCredentialsFromEnv(env: NodeJS.ProcessEnv = process.env): { credentials: AdminCredentials | null; warning?: string } {
  const user = env.FLASHBACK_ADMIN_USER?.trim();
  const password = env.FLASHBACK_ADMIN_PASSWORD;
  if (!user && !password) return { credentials: null };
  if (!user || !password) return { credentials: null, warning: "Administration désactivée : FLASHBACK_ADMIN_USER et FLASHBACK_ADMIN_PASSWORD vont ensemble." };
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    return { credentials: null, warning: `Administration désactivée : FLASHBACK_ADMIN_PASSWORD fait moins de ${MIN_ADMIN_PASSWORD_LENGTH} caractères.` };
  }
  return { credentials: { user, password } };
}

/**
 * Connexion de l'administrateur. Les sessions sont en mémoire (8 h, jamais écrites en base) : un
 * redémarrage du serveur déconnecte, ce qui est sans gravité. Les essais ratés sont limités par
 * adresse, et globalement contre les attaques réparties.
 */
export class AdminAuth {
  private readonly sessions = new Map<string, number>(); // empreinte du jeton -> échéance
  private readonly perIp: AttemptLimiter;
  private readonly overall: AttemptLimiter;

  constructor(
    private readonly credentials: AdminCredentials,
    private readonly now: () => number = Date.now,
  ) {
    this.perIp = new AttemptLimiter(5, 15 * 60_000, now);
    this.overall = new AttemptLimiter(40, 15 * 60_000, now);
  }

  /** Jeton de session si les identifiants sont bons, null sinon ; "blocked" si trop d'échecs. */
  login(ip: string, user: string, password: string): { token: string; expiresAt: string } | null | "blocked" {
    if (this.perIp.blocked(ip) || this.overall.blocked("all")) return "blocked";
    // Les deux comparaisons ont toujours lieu : la durée ne dit pas lequel des deux était faux.
    const userOk = same(user, this.credentials.user);
    const passwordOk = same(password, this.credentials.password);
    if (!userOk || !passwordOk) {
      this.perIp.fail(ip);
      this.overall.fail("all");
      return null;
    }
    this.perIp.reset(ip);
    const token = randomBytes(32).toString("base64url");
    const expires = this.now() + SESSION_MS;
    this.sessions.set(digest(token).toString("hex"), expires);
    this.purge();
    return { token, expiresAt: new Date(expires).toISOString() };
  }

  authenticate(token: string | undefined): boolean {
    if (!token || token.length > 64) return false;
    const key = digest(token).toString("hex");
    const expires = this.sessions.get(key);
    if (expires === undefined) return false;
    if (expires <= this.now()) {
      this.sessions.delete(key);
      return false;
    }
    return true;
  }

  logout(token: string): void {
    this.sessions.delete(digest(token).toString("hex"));
  }

  private purge(): void {
    const now = this.now();
    for (const [key, expires] of this.sessions) if (expires <= now) this.sessions.delete(key);
  }
}
