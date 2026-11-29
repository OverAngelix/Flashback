import { selectionKey } from "../catalog/types.js";
import { CAMPAIGN, starsFor } from "../game/campaign.js";
import type { Room } from "../rooms/room.js";
import type { Database } from "../db/database.js";

export type GameMode = "solo" | "campaign" | "multi";

export interface LeaderboardEntry {
  rank: number;
  pseudo: string;
  score: number;
}

/** Colonne de `campagne_user` d'un niveau : cmp1 pour le premier de CAMPAIGN, etc. */
export const campaignColumn = (levelId: string): string | undefined => {
  const index = CAMPAIGN.findIndex((l) => l.id === levelId);
  return index < 0 ? undefined : `cmp${index + 1}`;
};

/**
 * Statistiques et progression : parties lancées (table `stats`, une ligne par partie), étoiles de
 * campagne par compte (`campagne_user`) et meilleures frises en partie libre (`score_solo_users`,
 * avec le classement).
 */
export class StatsStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {}

  private iso = () => new Date(this.now()).toISOString();

  /** Une partie commence : une ligne (mode, pseudos des joueurs, catégories, date). */
  recordStart(room: Room): void {
    this.db
      .prepare("INSERT INTO stats (mode, players, categories, level, played_at) VALUES (?, ?, ?, ?, ?)")
      .run(
        room.solo ? (room.level ? "campaign" : "solo") : "multi",
        JSON.stringify(room.game.players.map((p) => p.name)),
        JSON.stringify(room.selection),
        room.level?.id ?? null,
        this.iso(),
      );
  }

  /**
   * Une partie solo se termine : si le joueur est connecté à un compte, on lui inscrit son résultat
   * (étoiles du niveau, ou plus longue frise de la sélection en partie libre). C'est ce qui remplit la
   * campagne du compte et le classement. Calculé ici d'après la partie : le client n'envoie jamais de score.
   */
  recordResult(room: Room): void {
    if (!room.solo || !room.game.solo) return;
    const player = room.game.players[0];
    const userId = player ? room.userOf(player.id) : undefined;
    if (!player || userId === undefined) return;
    if (room.level) {
      this.saveStars(userId, room.level.id, starsFor(room.game.winnerIds.includes(player.id), room.game.solo.lives));
    } else if (player.timeline.length > 1) {
      // La carte de départ seule n'est pas un score.
      this.saveScore(userId, selectionKey(room.selection), player.timeline.length);
    }
  }

  /** Parties lancées par jour (UTC) et par mode, les plus récentes d'abord. */
  dailyCounts(days = 30): { day: string; mode: GameMode; games: number }[] {
    const since = new Date(this.now() - days * 86_400_000).toISOString();
    return this.db
      .prepare(
        `SELECT substr(played_at, 1, 10) AS day, mode, COUNT(*) AS games
         FROM stats WHERE played_at >= ? GROUP BY day, mode ORDER BY day DESC, mode`,
      )
      .all(since)
      .map((r) => ({ ...r })) as { day: string; mode: GameMode; games: number }[];
  }

  // --- Campagne -------------------------------------------------------------------------------

  /** Étoiles du compte, niveau -> 1 à 3 (les niveaux pas réussis sont absents). */
  campaignStars(userId: number): Record<string, number> {
    const row = this.db.prepare("SELECT * FROM campagne_user WHERE user_id = ?").get(userId) as Record<string, number> | undefined;
    const stars: Record<string, number> = {};
    if (!row) return stars;
    for (const level of CAMPAIGN) {
      const n = row[campaignColumn(level.id)!] ?? 0;
      if (n > 0) stars[level.id] = n;
    }
    return stars;
  }

  /** Garde le meilleur nombre d'étoiles. Renvoie vrai si le compte s'améliore. */
  saveStars(userId: number, levelId: string, stars: number): boolean {
    const column = campaignColumn(levelId);
    if (!column || !Number.isInteger(stars) || stars < 1 || stars > 3) return false;
    // `column` vient de CAMPAIGN (jamais du client) : pas d'injection possible.
    this.db.prepare("INSERT OR IGNORE INTO campagne_user (user_id) VALUES (?)").run(userId);
    const run = this.db.prepare(`UPDATE campagne_user SET ${column} = ? WHERE user_id = ? AND ${column} < ?`).run(stars, userId, stars);
    return Number(run.changes) > 0;
  }

  // --- Partie libre ---------------------------------------------------------------------------

  /** Meilleures frises du compte, clé de sélection -> longueur. */
  soloScores(userId: number): Record<string, number> {
    const rows = this.db.prepare("SELECT selection, score FROM score_solo_users WHERE user_id = ?").all(userId) as { selection: string; score: number }[];
    return Object.fromEntries(rows.map((r) => [r.selection, r.score]));
  }

  /** Garde la plus longue frise de la sélection. Renvoie vrai si c'est un nouveau record du compte. */
  saveScore(userId: number, selection: string, score: number): boolean {
    if (!Number.isInteger(score) || score < 1) return false;
    const run = this.db
      .prepare(
        `INSERT INTO score_solo_users (user_id, selection, score, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, selection) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at
         WHERE excluded.score > score_solo_users.score`,
      )
      .run(userId, selection, score, this.iso());
    return Number(run.changes) > 0;
  }

  /** Classement d'une sélection : la plus longue frise d'abord, à égalité le premier arrivé. */
  leaderboard(selection: string, limit = 20): LeaderboardEntry[] {
    const rows = this.db
      .prepare(
        `SELECT u.pseudo AS pseudo, s.score AS score FROM score_solo_users s JOIN users u ON u.id = s.user_id
         WHERE s.selection = ? ORDER BY s.score DESC, s.updated_at ASC, s.id ASC LIMIT ?`,
      )
      .all(selection, limit) as { pseudo: string; score: number }[];
    return rows.map((r, i) => ({ rank: i + 1, pseudo: r.pseudo, score: r.score }));
  }

  /** Sélections qui ont un classement, les plus jouées d'abord. */
  leaderboardSelections(limit = 12): { selection: string; players: number }[] {
    return this.db
      .prepare("SELECT selection, COUNT(*) AS players FROM score_solo_users GROUP BY selection ORDER BY players DESC, selection LIMIT ?")
      .all(limit)
      .map((r) => ({ ...r })) as { selection: string; players: number }[];
  }
}
