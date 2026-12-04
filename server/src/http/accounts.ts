import type { FastifyInstance, FastifyRequest } from "fastify";
import { AccountError, AttemptLimiter, pseudoKey, type AccountStore, type User } from "../accounts/accounts.js";
import type { StatsStore } from "../accounts/stats.js";
import type { Catalog } from "../catalog/store.js";
import { selectionKey } from "../catalog/types.js";

export interface AccountRoutesOptions {
  accounts: AccountStore;
  stats: StatsStore;
  catalog: Catalog;
  now?: () => number;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

/** Ce que le client garde de son compte : ses étoiles de campagne et ses meilleures frises. */
function progressOf(stats: StatsStore, user: User) {
  return { stars: stats.campaignStars(user.id), records: stats.soloScores(user.id) };
}

/**
 * Routes des comptes. Le jeton de session voyage dans l'en-tête `Authorization: Bearer …` ; il n'y a
 * pas de cookie. Les échecs de connexion et les inscriptions sont limités par adresse et par pseudo.
 */
export function registerAccountRoutes(app: FastifyInstance, { accounts, stats, catalog, now = Date.now }: AccountRoutesOptions): void {
  const failures = new AttemptLimiter(10, 15 * 60_000, now);
  const signups = new AttemptLimiter(5, 60 * 60_000, now);

  const bearer = (request: FastifyRequest): string | undefined => request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  const currentUser = (request: FastifyRequest): User | null => accounts.authenticate(bearer(request));
  const body = (request: FastifyRequest): Record<string, unknown> =>
    typeof request.body === "object" && request.body !== null && !Array.isArray(request.body) ? (request.body as Record<string, unknown>) : {};

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AccountError) return reply.code(error.status).send({ error: error.message });
    return reply.send(error);
  });

  const tooMany = (): never => {
    throw new AccountError("Trop d'essais. Réessaie dans quelques minutes.", 429);
  };

  app.post("/api/auth/register", async (request, reply) => {
    const ip = `ip:${request.ip}`;
    if (signups.blocked(ip)) tooMany();
    signups.fail(ip);
    const { user, token, expiresAt } = await accounts.register(str(body(request).pseudo, 64), str(body(request).password, 200));
    return reply.code(201).send({ token, pseudo: user.pseudo, expiresAt, progress: progressOf(stats, user) });
  });

  app.post("/api/auth/login", async (request) => {
    const { pseudo, password } = { pseudo: str(body(request).pseudo, 64), password: str(body(request).password, 200) };
    const keys = [`ip:${request.ip}`, `pseudo:${pseudoKey(pseudo)}`];
    if (keys.some((k) => failures.blocked(k))) tooMany();
    try {
      const { user, token, expiresAt } = await accounts.login(pseudo, password);
      for (const k of keys) failures.reset(k);
      return { token, pseudo: user.pseudo, expiresAt, progress: progressOf(stats, user) };
    } catch (error) {
      if (error instanceof AccountError) for (const k of keys) failures.fail(k);
      throw error;
    }
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const token = bearer(request);
    if (token) accounts.logout(token);
    return reply.code(204).send();
  });

  app.get("/api/me", async (request, reply) => {
    const user = currentUser(request);
    if (!user) return reply.code(401).send({ error: "Non connecté." });
    return { pseudo: user.pseudo, expiresAt: accounts.sessionExpiry(bearer(request)), progress: progressOf(stats, user) };
  });

  /**
   * Reprise de la progression du navigateur : étoiles de campagne et meilleures frises sont fusionnées
   * dans le compte en gardant le meilleur de chaque. Les records envoyés ne sont pas vérifiables : on
   * refuse ceux qui dépassent le nombre de titres de leur sélection.
   */
  app.post("/api/me/progress", async (request, reply) => {
    const user = currentUser(request);
    if (!user) return reply.code(401).send({ error: "Non connecté." });
    const { stars, records } = body(request);
    const entries = (v: unknown) => (typeof v === "object" && v !== null && !Array.isArray(v) ? Object.entries(v).slice(0, 200) : []);
    for (const [levelId, n] of entries(stars)) if (typeof n === "number") stats.saveStars(user.id, levelId, n);
    const known = new Set(catalog.categories().map((c) => c.id as string));
    for (const [key, n] of entries(records)) {
      if (typeof n !== "number" || !Number.isInteger(n) || n < 2) continue;
      const parts = key === "all" ? [] : key.split("+");
      if (parts.some((p) => !known.has(p)) || selectionKey(parts) !== key) continue;
      if (n > catalog.select(parts).length) continue;
      stats.saveScore(user.id, key, n);
    }
    return progressOf(stats, user);
  });

  app.delete("/api/me", async (request, reply) => {
    const user = currentUser(request);
    if (!user) return reply.code(401).send({ error: "Non connecté." });
    const key = `del:${user.id}`;
    if (failures.blocked(key)) tooMany();
    try {
      await accounts.deleteAccount(user.id, str(body(request).password, 200));
    } catch (error) {
      if (error instanceof AccountError) failures.fail(key);
      throw error;
    }
    return reply.code(204).send();
  });

  /** Classement public d'une sélection (pseudos et scores seulement). */
  app.get<{ Querystring: { selection?: string } }>("/api/leaderboard", async (request) => {
    const selection = str(request.query.selection ?? "all", 200) || "all";
    return {
      selection,
      entries: stats.leaderboard(selection, 20),
      // Toutes les sélections jouées (plafonnées) : le client s'en sert pour ne proposer que des cases qui mènent à un classement.
      selections: stats.leaderboardSelections(500),
    };
  });
}
