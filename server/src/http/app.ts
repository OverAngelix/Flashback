import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import type { AccountStore } from "../accounts/accounts.js";
import type { StatsStore } from "../accounts/stats.js";
import type { LinkWatchState } from "../catalog/links.js";
import type { Catalog } from "../catalog/store.js";
import type { AdminAuth } from "../admin/auth.js";
import { registerAccountRoutes } from "./accounts.js";
import { registerAdminRoutes } from "./admin.js";
import type { Database } from "../db/database.js";
import { attachWebSocket } from "../net/ws.js";
import type { RoomManager } from "../rooms/manager.js";

export interface AppOptions {
  catalog: Catalog;
  rooms: RoomManager;
  /** État de la vérification quotidienne des liens Apple, affiché par /api/health. */
  links?: LinkWatchState;
  /** Comptes et statistiques : sans eux, aucune route /api/auth, /api/me ni /api/leaderboard. */
  accounts?: AccountStore;
  stats?: StatsStore;
  /** Administration en lecture seule : sans identifiants configurés, aucune route /api/admin n'existe. */
  admin?: { auth: AdminAuth; db: Database; dbPath?: string };
  logger?: boolean;
  /** Dossier du client compilé (client/dist). S'il existe, il est servi sur / avec repli vers index.html. */
  clientDir?: string;
  /** Intervalle du ping WebSocket (20 s par défaut) ; réduit dans les tests. */
  heartbeatMs?: number;
}

/**
 * Serveur HTTP. N'expose volontairement aucune route qui renvoie les titres, artistes ou années :
 * pendant une partie, ils ne sont révélés qu'après le placement (voir le moteur de jeu).
 */
export function buildApp({ catalog, rooms, links, accounts, stats, admin, clientDir, logger = false, heartbeatMs }: AppOptions): FastifyInstance {
  // Derrière Traefik : l'adresse du client est dans X-Forwarded-For (journaux et limite d'essais).
  const app = Fastify({ logger, trustProxy: true });

  app.get("/api/health", async () => ({
    status: "ok",
    tracks: catalog.available.length,
    unavailable: catalog.tracks.length - catalog.available.length,
    linksCheckedAt: links?.lastCheckAt ?? null,
  }));

  app.get("/api/categories", async () => catalog.categories());

  // Pour le formulaire d'entrée d'un joueur : la salle existe-t-elle, quels avatars sont pris ?
  // Aucun nom de joueur n'est divulgué.
  app.get<{ Params: { code: string } }>("/api/rooms/:code", async (request, reply) => {
    const info = rooms.info(request.params.code);
    if (!info) return reply.code(404).send({ error: "Salle introuvable." });
    return info;
  });

  // Adresses à taper sur un téléphone pour joindre cet écran : l'hôte ouvre souvent localhost,
  // inutilisable depuis un autre appareil.
  app.get("/api/network", async (request) => {
    const port = request.socket.localPort ?? request.headers.host?.split(":")[1] ?? 80;
    const urls = Object.values(networkInterfaces())
      .flat()
      .filter((i) => i && i.family === "IPv4" && !i.internal)
      .map((i) => `http://${i!.address}:${port}`);
    return { urls };
  });

  if (accounts && stats) registerAccountRoutes(app, { accounts, stats, catalog });

  if (admin) registerAdminRoutes(app, { auth: admin.auth, db: admin.db, ...(admin.dbPath ? { dbPath: admin.dbPath } : {}), catalog, rooms, ...(links ? { links } : {}) });

  attachWebSocket(app, rooms, heartbeatMs);

  if (clientDir && existsSync(resolve(clientDir, "index.html"))) {
    app.register(fastifyStatic, { root: clientDir, prefix: "/", maxAge: "1h" });
    // Routes du client (/host, /play, /join/CODE…) : on renvoie la page, le routeur fait le reste.
    app.setNotFoundHandler((request, reply) => {
      const { pathname } = new URL(request.url, "http://localhost");
      const isApi = pathname.startsWith("/api/") || pathname === "/ws";
      if (request.method === "GET" && !isApi && !/\.[a-z0-9]+$/i.test(pathname)) {
        return reply.sendFile("index.html", clientDir);
      }
      return reply.code(404).send({ error: "Introuvable." });
    });
  }

  return app;
}
