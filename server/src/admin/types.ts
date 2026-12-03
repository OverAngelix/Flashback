/**
 * Ce que la page d'administration lit (lecture seule). Ce fichier est aussi importé par le client
 * (alias @server) : aucune dépendance, rien de Node (voir shared-purity.test.ts).
 */

export type AdminMode = "solo" | "campaign" | "multi";

/** Une journée (heure de Paris) : parties lancées par mode, et comptes créés. */
export interface AdminDay {
  /** AAAA-MM-JJ */
  day: string;
  solo: number;
  campaign: number;
  multi: number;
  signups: number;
}

export interface AdminAccount {
  id: number;
  pseudo: string;
  createdAt: string;
  /** Ouverture de la session la plus récente encore valide (null si le joueur s'est déconnecté ou si elle a expiré). */
  lastSessionAt: string | null;
  stars: number;
  levelsDone: number;
  /** Plus longue frise en partie libre, 0 si aucune. */
  bestFrieze: number;
  /** Nombre de sélections de catégories classées. */
  rankedSelections: number;
}

export interface AdminGame {
  playedAt: string;
  mode: AdminMode;
  /** Titre du niveau (campagne), sinon null. */
  level: string | null;
  players: string[];
  /** Libellés des catégories ; vide = tout le catalogue. */
  categories: string[];
}

export interface AdminLevel {
  id: string;
  title: string;
  goal: number;
  /** Parties lancées sur ce niveau (depuis toujours). */
  games: number;
  /** Comptes par meilleur résultat : [pas réussi, 1 étoile, 2 étoiles, 3 étoiles]. */
  stars: [number, number, number, number];
}

export interface AdminOverview {
  generatedAt: string;
  timeZone: string;
  totals: {
    users: number;
    usersToday: number;
    usersLast7d: number;
    activeSessions: number;
    games: number;
    gamesToday: number;
    gamesLast7d: number;
    byMode: Record<AdminMode, number>;
    /** Plus ancienne partie enregistrée : avant, rien n'était compté. */
    firstGameAt: string | null;
  };
  live: {
    rooms: number;
    maxRooms: number;
    /** Salons à plusieurs / parties solo en cours. */
    multi: number;
    solo: number;
    players: number;
    /** Salles par phase du jeu (lobby, awaiting-placement…). */
    byPhase: Record<string, number>;
  };
  /** 30 derniers jours, du plus ancien au plus récent, les jours vides compris. */
  days: AdminDay[];
  /** Parties lancées par heure (0 à 23) sur les 30 derniers jours. */
  byHour: number[];
  /** Parties lancées par jour de la semaine (lundi = 0) sur les 30 derniers jours. */
  byWeekday: number[];
  /** Parties à plusieurs sur les 30 derniers jours : nombre de joueurs -> parties. */
  multiSizes: { players: number; games: number }[];
  /** Catégories choisies sur les 30 derniers jours (une partie compte pour chaque catégorie cochée). */
  topCategories: { label: string; games: number }[];
  levels: AdminLevel[];
  accounts: AdminAccount[];
  recentGames: AdminGame[];
  server: {
    uptimeSeconds: number;
    node: string;
    memoryMb: number;
    dbSizeKb: number;
    tracks: number;
    unavailable: number;
    linksCheckedAt: string | null;
  };
}
