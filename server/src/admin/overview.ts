import { statSync } from "node:fs";
import type { Catalog } from "../catalog/store.js";
import type { LinkWatchState } from "../catalog/links.js";
import { campaignColumn } from "../accounts/stats.js";
import type { Database } from "../db/database.js";
import { CAMPAIGN, campaignLevel } from "../game/campaign.js";
import type { RoomManager } from "../rooms/manager.js";
import type { AdminAccount, AdminDay, AdminGame, AdminLevel, AdminMode, AdminOverview } from "./types.js";

export const ADMIN_TIME_ZONE = "Europe/Paris";
const DAYS = 30;
const MAX_ACCOUNTS = 500;
const RECENT_GAMES = 50;

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: ADMIN_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const hourFormat = new Intl.DateTimeFormat("en-US", { timeZone: ADMIN_TIME_ZONE, hour: "2-digit", hourCycle: "h23" });
const weekdayFormat = new Intl.DateTimeFormat("en-US", { timeZone: ADMIN_TIME_ZONE, weekday: "short" });
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Jour civil à Paris (AAAA-MM-JJ) d'une date ISO. */
export const parisDay = (iso: string | number): string => dayFormat.format(new Date(iso));

/** Les `count` derniers jours civils à Paris, du plus ancien à aujourd'hui. Part de midi UTC pour que les changements d'heure ne sautent ni ne doublent un jour. */
export function lastDays(now: number, count: number): string[] {
  const noon = Date.parse(`${parisDay(now)}T12:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(noon - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10));
}

const parseList = (json: string): string[] => {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
};

type Row = Record<string, string | number | null>;
const all = (db: Database, sql: string, ...params: (string | number)[]): Row[] => db.prepare(sql).all(...params).map((r) => ({ ...r })) as Row[];

export interface AdminOverviewDeps {
  db: Database;
  catalog: Catalog;
  rooms: RoomManager;
  links?: LinkWatchState;
  /** Chemin du fichier de la base, pour sa taille (absent en mémoire). */
  dbPath?: string;
  now?: () => number;
  startedAt?: number;
}

/**
 * Tout ce que la page d'administration affiche, en lecture seule : comptes (jamais le hachage du mot
 * de passe ni les jetons), parties lancées par jour, heures, catégories, campagne, salles ouvertes
 * et état du serveur. Aucun titre, artiste ni année de partie en cours.
 */
export function buildOverview({ db, catalog, rooms, links, dbPath, now = Date.now, startedAt = Date.now() }: AdminOverviewDeps): AdminOverview {
  const nowMs = now();
  const keys = lastDays(nowMs, DAYS);
  const dayIndex = new Map(keys.map((k, i) => [k, i]));
  const days: AdminDay[] = keys.map((day) => ({ day, solo: 0, campaign: 0, multi: 0, signups: 0 }));
  const since = new Date(nowMs - (DAYS + 1) * 86_400_000).toISOString();

  // --- Parties des 30 derniers jours : jour, heure, jour de la semaine, taille des salons, catégories.
  const byHour = Array<number>(24).fill(0);
  const byWeekday = Array<number>(7).fill(0);
  const sizes = new Map<number, number>();
  const categoryGames = new Map<string, number>();
  const labels = new Map(catalog.categories().map((c) => [c.id as string, c.label]));
  for (const row of all(db, "SELECT mode, players, categories, played_at FROM stats WHERE played_at >= ?", since)) {
    const i = dayIndex.get(parisDay(row.played_at as string));
    if (i === undefined) continue;
    const mode = row.mode as AdminMode;
    days[i]![mode]++;
    byHour[Number(hourFormat.format(new Date(row.played_at as string)))]!++;
    const weekday = WEEKDAYS.indexOf(weekdayFormat.format(new Date(row.played_at as string)));
    if (weekday >= 0) byWeekday[weekday]!++;
    if (mode === "multi") {
      const n = parseList(row.players as string).length;
      sizes.set(n, (sizes.get(n) ?? 0) + 1);
    }
    const chosen = parseList(row.categories as string);
    for (const id of chosen.length ? chosen : ["all"]) {
      const label = id === "all" ? "Tout le catalogue" : (labels.get(id) ?? id);
      categoryGames.set(label, (categoryGames.get(label) ?? 0) + 1);
    }
  }
  for (const row of all(db, "SELECT created_at FROM users WHERE created_at >= ?", since)) {
    const i = dayIndex.get(parisDay(row.created_at as string));
    if (i !== undefined) days[i]!.signups++;
  }

  // --- Totaux depuis toujours.
  const one = (sql: string, ...params: (string | number)[]) => all(db, sql, ...params)[0] ?? {};
  const byMode: Record<AdminMode, number> = { solo: 0, campaign: 0, multi: 0 };
  for (const row of all(db, "SELECT mode, COUNT(*) AS n FROM stats GROUP BY mode")) byMode[row.mode as AdminMode] = Number(row.n);
  const users = Number(one("SELECT COUNT(*) AS n FROM users").n);
  const sum = (list: AdminDay[], pick: (d: AdminDay) => number) => list.reduce((total, d) => total + pick(d), 0);
  const week = days.slice(-7);
  const today = days[days.length - 1]!;

  // --- Campagne : parties lancées et résultats par niveau, étoiles par compte.
  const campaignRows = all(db, "SELECT * FROM campagne_user");
  const startedByLevel = new Map(all(db, "SELECT level, COUNT(*) AS n FROM stats WHERE level IS NOT NULL GROUP BY level").map((r) => [r.level as string, Number(r.n)]));
  const levels: AdminLevel[] = CAMPAIGN.map((level) => {
    const column = campaignColumn(level.id)!;
    const stars: AdminLevel["stars"] = [0, 0, 0, 0];
    for (const row of campaignRows) {
      const n = Number(row[column] ?? 0);
      if (n >= 1 && n <= 3) stars[n]!++;
    }
    stars[0] = Math.max(0, users - stars[1] - stars[2] - stars[3]);
    return { id: level.id, title: level.title, goal: level.goal, games: startedByLevel.get(level.id) ?? 0, stars };
  });
  const progressByUser = new Map<number, { stars: number; levelsDone: number }>();
  for (const row of campaignRows) {
    let stars = 0;
    let levelsDone = 0;
    for (const level of CAMPAIGN) {
      const n = Number(row[campaignColumn(level.id)!] ?? 0);
      stars += n;
      if (n > 0) levelsDone++;
    }
    progressByUser.set(Number(row.user_id), { stars, levelsDone });
  }

  // --- Comptes (colonnes choisies une à une : jamais password_hash).
  const scores = new Map(all(db, "SELECT user_id, MAX(score) AS best, COUNT(*) AS n FROM score_solo_users GROUP BY user_id").map((r) => [Number(r.user_id), r]));
  const nowIso = new Date(nowMs).toISOString();
  const accounts: AdminAccount[] = all(
    db,
    `SELECT u.id, u.pseudo, u.created_at,
            (SELECT MAX(s.created_at) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS last_session
     FROM users u ORDER BY u.created_at DESC, u.id DESC LIMIT ?`,
    nowIso,
    MAX_ACCOUNTS,
  ).map((r) => ({
    id: Number(r.id),
    pseudo: r.pseudo as string,
    createdAt: r.created_at as string,
    lastSessionAt: (r.last_session as string | null) ?? null,
    stars: progressByUser.get(Number(r.id))?.stars ?? 0,
    levelsDone: progressByUser.get(Number(r.id))?.levelsDone ?? 0,
    bestFrieze: Number(scores.get(Number(r.id))?.best ?? 0),
    rankedSelections: Number(scores.get(Number(r.id))?.n ?? 0),
  }));

  const recentGames: AdminGame[] = all(db, "SELECT mode, players, categories, level, played_at FROM stats ORDER BY id DESC LIMIT ?", RECENT_GAMES).map((r) => ({
    playedAt: r.played_at as string,
    mode: r.mode as AdminMode,
    level: r.level ? (campaignLevel(r.level as string)?.title ?? (r.level as string)) : null,
    players: parseList(r.players as string),
    categories: parseList(r.categories as string).map((id) => labels.get(id) ?? id),
  }));

  let dbSizeKb = 0;
  if (dbPath && dbPath !== ":memory:") {
    try {
      dbSizeKb = Math.round(statSync(dbPath).size / 1024);
    } catch {
      // Fichier illisible : la taille reste à 0.
    }
  }

  return {
    generatedAt: nowIso,
    timeZone: ADMIN_TIME_ZONE,
    totals: {
      users,
      usersToday: today.signups,
      usersLast7d: sum(week, (d) => d.signups),
      activeSessions: Number(one("SELECT COUNT(*) AS n FROM sessions WHERE expires_at > ?", nowIso).n),
      games: byMode.solo + byMode.campaign + byMode.multi,
      gamesToday: today.solo + today.campaign + today.multi,
      gamesLast7d: sum(week, (d) => d.solo + d.campaign + d.multi),
      byMode,
      firstGameAt: (one("SELECT MIN(played_at) AS t FROM stats").t as string | null) ?? null,
    },
    live: rooms.liveSummary(),
    days,
    byHour,
    byWeekday,
    multiSizes: [...sizes].map(([players, games]) => ({ players, games })).sort((a, b) => a.players - b.players),
    topCategories: [...categoryGames].map(([label, games]) => ({ label, games })).sort((a, b) => b.games - a.games || a.label.localeCompare(b.label)).slice(0, 12),
    levels,
    accounts,
    recentGames,
    server: {
      uptimeSeconds: Math.round((nowMs - startedAt) / 1000),
      node: process.version,
      memoryMb: Math.round(process.memoryUsage().rss / 1_048_576),
      dbSizeKb,
      tracks: catalog.available.length,
      unavailable: catalog.tracks.length - catalog.available.length,
      linksCheckedAt: links?.lastCheckAt ?? null,
    },
  };
}
