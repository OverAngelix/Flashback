import type { CategorySummary } from "../catalog/types.js";
import type { Phase, SoloState } from "../game/types.js";

/**
 * Ce fichier est aussi importé par le client (alias @server) : il ne doit dépendre que de
 * game/types.ts et catalog/types.ts, jamais d'un module Node (voir shared-purity.test.ts).
 */

export const ROOM_CODE_LENGTH = 6;

/** Suite automatique : délai après une révélation. */
export const AUTO_ADVANCE_REVEAL_MS = 5000;
/** Suite automatique : délai du récapitulatif, plus long avec plus de frises à regarder (30 s au plus). */
export function autoAdvanceRecapMs(playerCount: number): number {
  return Math.min(30_000, 6000 + 2000 * playerCount);
}

/** Messages de contrôle de la partie : l'écran hôte ou le chef de partie peuvent les envoyer. */
export const CONTROL_MESSAGE_TYPES = [
  "host:setCategories",
  "host:setCardsToWin",
  "host:setCommentator",
  "host:setAutoAdvance",
  "host:start",
  "host:advance",
  "host:skipTurn",
  "host:kick",
  "host:replay",
] as const;

/** Messages envoyés par un client (écran hôte ou téléphone) au serveur. */
export type ClientMessage =
  | { type: "host:create" }
  | { type: "host:rejoin"; code: string; token: string }
  | { type: "player:join"; code: string; name: string; avatar: number }
  /**
   * Partie solo sur un seul appareil, qui est à la fois écran et manette : une salle à un joueur,
   * sans écran hôte. `level` = identifiant d'un niveau de campagne (partie lancée tout de suite), ou
   * null pour une partie libre (salon pour choisir les catégories). `token` : jeton de session d'un
   * compte connecté, pour inscrire le résultat à son nom (le pseudo du compte remplace alors `name`).
   */
  | { type: "solo:create"; name: string; avatar: number; level: string | null; token?: string }
  | { type: "player:rejoin"; code: string; token: string }
  | { type: "host:setCategories"; categories: string[] }
  /** Nombre de cartes pour gagner (bornes MIN_CARDS_TO_WIN et MAX_CARDS_TO_WIN, vérifiées par le moteur). */
  | { type: "host:setCardsToWin"; cardsToWin: number }
  /** Commentateur de l'écran hôte (voix enregistrées), activé ou non ; uniquement dans le salon. */
  | { type: "host:setCommentator"; enabled: boolean }
  /** Suite automatique après la révélation et le récapitulatif (activée par défaut), à tout moment. */
  | { type: "host:setAutoAdvance"; enabled: boolean }
  | { type: "host:start" }
  /** `from` = phase que l'hôte croit quitter : un message en double (double clic) est ignoré. */
  | { type: "host:advance"; from: Phase }
  | { type: "host:skipTurn" }
  | { type: "host:kick"; playerId: string }
  /** Partie terminée : retour au salon de la même salle avec les mêmes joueurs, pour en refaire une. */
  | { type: "host:replay" }
  /** L'écran hôte met fin à la partie : la salle est supprimée, les joueurs reçoivent `closed`. */
  | { type: "host:close" }
  /**
   * L'écran hôte (lui seul) dit où en est l'extrait du tour, quand la lecture démarre ou s'interrompt
   * (fin, attente du réseau) : position et durée en secondes. Relayé aux téléphones par `GameView.extract`.
   */
  | { type: "host:extract"; position: number; duration: number; playing: boolean }
  | { type: "player:place"; position: number }
  /** Un autre joueur place le titre dans la frise du joueur actif, avant lui, pour un point groove. */
  | { type: "player:groove"; position: number }
  | { type: "player:play" }
  /** Quitter la salle, à tout moment : en cours de partie, le joueur en est retiré avec sa frise. */
  | { type: "player:leave" };

export type ErrorCode =
  | "bad-message" // message illisible ou mal formé
  | "room-not-found" // code de salle inconnu ou jeton invalide
  | "not-allowed" // action interdite pour ce rôle
  | "rule" // règle du jeu : le message est destiné à être affiché au joueur
  | "internal";

/** Messages envoyés par le serveur. */
export type ServerMessage =
  /** Envoyé après host:create, host:rejoin, player:join, player:rejoin. À conserver pour se reconnecter. */
  | { type: "session"; role: "host" | "player"; code: string; token: string; playerId?: string }
  /** État complet de la partie, renvoyé à chaque changement. `you` = identifiant du joueur, null pour l'hôte. */
  | { type: "state"; view: GameView; you: string | null }
  /** À l'hôte uniquement : un joueur demande à jouer l'extrait du titre courant. */
  | { type: "audio:play"; audioUrl: string }
  | { type: "kicked" }
  /** L'hôte a mis fin à la partie : la salle n'existe plus. */
  | { type: "closed" }
  | { type: "error"; code: ErrorCode; message: string };

/** Une carte déjà posée dans une frise : les informations sont publiques. */
export interface PublicCard {
  id: number;
  title: string;
  artist: string;
  year: number;
  imageUrl: string;
}

export interface PlayerView {
  id: string;
  name: string;
  avatar: number;
  connected: boolean;
  timeline: PublicCard[];
  /** Points groove (titres bien placés dans la frise des autres) : ne comptent pas pour la victoire. */
  groove: number;
}

/** Placement groove révélé : `position` dans la frise du joueur actif, avant son propre placement. */
export interface GrooveView {
  playerId: string;
  position: number;
  correct: boolean;
}

/**
 * Vue de la partie, identique pour tous. Elle ne contient JAMAIS le titre, l'artiste, l'année ni la
 * pochette du titre courant avant la révélation : `current` ne porte que l'URL de l'extrait.
 */
export interface GameView {
  code: string;
  phase: Phase;
  round: number;
  cardsToWin: number;
  /** L'écran hôte fait parler le commentateur (bêta, réglé dans le salon, faux par défaut). */
  commentator: boolean;
  /**
   * La partie avance seule après chaque révélation et chaque récapitulatif (réglé dans le salon,
   * activé par défaut ; jamais en solo).
   */
  autoAdvance: boolean;
  /** Millisecondes avant la suite automatique, à l'instant de l'envoi de la vue ; null s'il n'y en a pas. */
  autoAdvanceIn: number | null;
  /** Catégories choisies par l'hôte (aucune : tout le catalogue). */
  categories: string[];
  /** Toutes les catégories avec leur nombre de titres (pour l'écran de sélection). */
  availableCategories: CategorySummary[];
  /** Nombre de titres du paquet choisi (avant le départ) ou restant (en partie). */
  trackCount: number;
  players: PlayerView[];
  /**
   * Chef de partie : le premier joueur à rejoindre, puis le suivant s'il se déconnecte. Il peut,
   * depuis son téléphone, faire tout ce que fait l'écran hôte (catégories, lancement, suite…).
   */
  leaderId: string | null;
  activePlayerId: string | null;
  current: { audioUrl: string } | null;
  /** Le joueur actif a déjà écouté l'extrait : il ne peut plus le relancer pendant ce tour. */
  listened: boolean;
  /**
   * Où en est l'extrait sur l'écran hôte, au moment de l'envoi de la vue (les téléphones avancent
   * ensuite eux-mêmes si `playing`) ; null tant que l'écran ne l'a pas lancé (chargement, son bloqué).
   */
  extract: ExtractView | null;
  /**
   * Joueurs qui ont déjà fait leur placement groove pendant ce tour. Les positions restent secrètes
   * jusqu'à la révélation (le joueur actif pourrait s'en inspirer).
   */
  grooveGuessIds: string[];
  /** Partie solo (vies, objectif, niveau de campagne éventuel) ; null en partie à plusieurs. */
  solo: SoloView | null;
  /** Résultat du dernier placement, uniquement pendant la phase "reveal". */
  lastResult: { playerId: string; position: number; correct: boolean; track: PublicCard; groove: GrooveView[] } | null;
  winnerIds: string[];
}

export interface ExtractView {
  /** Secondes déjà jouées. */
  position: number;
  /** Durée de l'extrait en secondes (environ 30). */
  duration: number;
  playing: boolean;
}

export interface SoloView extends SoloState {
  /** Identifiant du niveau de campagne, null en partie libre. */
  level: string | null;
}

const PHASES: readonly Phase[] = ["lobby", "awaiting-placement", "reveal", "round-recap", "finished"];

const isString = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;

/** Valide un message brut. Renvoie null s'il est illisible ou mal formé. */
export function parseClientMessage(raw: string): ClientMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const m = data as Record<string, unknown>;

  switch (m.type) {
    case "host:advance":
      return PHASES.includes(m.from as Phase) ? { type: "host:advance", from: m.from as Phase } : null;
    case "host:create":
    case "host:start":
    case "host:skipTurn":
    case "host:close":
    case "host:replay":
    case "player:play":
    case "player:leave":
      return { type: m.type };
    case "host:rejoin":
    case "player:rejoin":
      return isString(m.code, 16) && isString(m.token, 64)
        ? { type: m.type, code: m.code, token: m.token }
        : null;
    case "player:join":
      return isString(m.code, 16) && isString(m.name, 64) && Number.isInteger(m.avatar)
        ? { type: "player:join", code: m.code, name: m.name, avatar: m.avatar as number }
        : null;
    case "solo:create":
      return isString(m.name, 64) && Number.isInteger(m.avatar) && (m.level === null || isString(m.level, 32)) && (m.token === undefined || isString(m.token, 64))
        ? { type: "solo:create", name: m.name, avatar: m.avatar as number, level: m.level as string | null, ...(m.token === undefined ? {} : { token: m.token }) }
        : null;
    case "host:setCategories":
      return Array.isArray(m.categories) && m.categories.length <= 40 && m.categories.every((c) => isString(c, 32))
        ? { type: "host:setCategories", categories: m.categories as string[] }
        : null;
    case "host:setCardsToWin":
      return Number.isInteger(m.cardsToWin) ? { type: "host:setCardsToWin", cardsToWin: m.cardsToWin as number } : null;
    case "host:setCommentator":
    case "host:setAutoAdvance":
      return typeof m.enabled === "boolean" ? { type: m.type, enabled: m.enabled } : null;
    case "host:extract": {
      const ok = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
      return ok(m.position, 600) && ok(m.duration, 600) && typeof m.playing === "boolean"
        ? { type: "host:extract", position: m.position, duration: m.duration, playing: m.playing }
        : null;
    }
    case "host:kick":
      return isString(m.playerId, 16) ? { type: "host:kick", playerId: m.playerId } : null;
    case "player:place":
    case "player:groove":
      return Number.isInteger(m.position) ? { type: m.type, position: m.position as number } : null;
    default:
      return null;
  }
}
