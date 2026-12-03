import type { FastifyInstance, FastifyRequest } from "fastify";
import { buildOverview, type AdminOverviewDeps } from "../admin/overview.js";
import type { AdminAuth } from "../admin/auth.js";

export interface AdminRoutesOptions extends Omit<AdminOverviewDeps, "now" | "startedAt"> {
  auth: AdminAuth;
  now?: () => number;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * Routes de l'administration, en lecture seule (aucune ne modifie quoi que ce soit). Le jeton de
 * session de l'administrateur voyage dans `Authorization: Bearer`. Rien n'est mis en cache.
 */
export function registerAdminRoutes(app: FastifyInstance, { auth, now, ...deps }: AdminRoutesOptions): void {
  const startedAt = (now ?? Date.now)();
  const bearer = (request: FastifyRequest): string | undefined => request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];

  app.addHook("onSend", async (request, reply) => {
    if (request.url.startsWith("/api/admin/")) reply.header("Cache-Control", "no-store");
  });

  app.post("/api/admin/login", async (request, reply) => {
    const body = typeof request.body === "object" && request.body !== null ? (request.body as Record<string, unknown>) : {};
    const result = auth.login(request.ip, str(body.user, 128), str(body.password, 256));
    if (result === "blocked") return reply.code(429).send({ error: "Trop d'essais. Réessaie dans quelques minutes." });
    if (!result) return reply.code(401).send({ error: "Identifiant ou mot de passe incorrect." });
    return result;
  });

  app.post("/api/admin/logout", async (request, reply) => {
    const token = bearer(request);
    if (token) auth.logout(token);
    return reply.code(204).send();
  });

  app.get("/api/admin/overview", async (request, reply) => {
    if (!auth.authenticate(bearer(request))) return reply.code(401).send({ error: "Non connecté." });
    return buildOverview({ ...deps, now, startedAt });
  });
}
