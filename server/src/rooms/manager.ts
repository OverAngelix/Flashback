import { randomInt, timingSafeEqual } from "node:crypto";
import type { Catalog } from "../catalog/store.js";
import { AVATAR_COUNT, GameError, MAX_PLAYERS } from "../game/types.js";
import { CONTROL_MESSAGE_TYPES, parseClientMessage, ROOM_CODE_LENGTH, type ErrorCode } from "../net/protocol.js";
import type { AccountStore } from "../accounts/accounts.js";
import { campaignLevel } from "../game/campaign.js";
import { Room, type Connection, type SetTimer, type SoloRoomOptions } from "./room.js";

/** Sans I, O, 0 et 1 : un code lu sur une télé ne doit pas prêter à confusion. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Erreur de protocole (et non de règle de jeu) : renvoyée au client avec son code. */
class ProtocolError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface RoomManagerOptions {
  catalog: Catalog;
  now?: () => number;
  rng?: () => number;
  /** Durée sans aucune connexion avant suppression d'une salle (30 min par défaut). */
  ttlMs?: number;
  maxRooms?: number;
  onError?: (error: unknown) => void;
  /** Appelé à chaque lancement de partie (rejouer compris), pour le journal du serveur. */
  onGameStart?: (room: Room) => void;
  /** Appelé une fois quand une partie se termine (pas si la salle est quittée avant). */
  onGameEnd?: (room: Room) => void;
  /** Comptes : sans eux, le jeton de `solo:create` est ignoré. */
  accounts?: AccountStore;
  /** Minuteur de la suite automatique (setTimeout par défaut ; un faux dans les tests). */
  setTimer?: SetTimer;
}

export interface RoomInfo {
  phase: string;
  playerCount: number;
  takenAvatars: number[];
  joinable: boolean;
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly now: () => number;
  private readonly ttlMs: number;
  private readonly maxRooms: number;

  constructor(private readonly options: RoomManagerOptions) {
    this.now = options.now ?? Date.now;
    this.ttlMs = options.ttlMs ?? 30 * 60_000;
    this.maxRooms = options.maxRooms ?? 100;
  }

  get size(): number {
    return this.rooms.size;
  }

  /** Les salles ouvertes en ce moment, en chiffres (page d'administration) : ni code, ni nom, ni titre. */
  liveSummary(): { rooms: number; maxRooms: number; multi: number; solo: number; players: number; byPhase: Record<string, number> } {
    const summary = { rooms: this.rooms.size, maxRooms: this.maxRooms, multi: 0, solo: 0, players: 0, byPhase: {} as Record<string, number> };
    for (const room of this.rooms.values()) {
      if (room.solo) summary.solo++;
      else summary.multi++;
      summary.players += room.game.players.length;
      summary.byPhase[room.game.phase] = (summary.byPhase[room.game.phase] ?? 0) + 1;
    }
    return summary;
  }

  createRoom(solo?: SoloRoomOptions): Room {
    if (this.rooms.size >= this.maxRooms) throw new GameError("Le serveur est plein, réessayez plus tard.");
    let code: string;
    do {
      code = Array.from({ length: ROOM_CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
    } while (this.rooms.has(code));
    const room = new Room(code, this.options.catalog, this.now, this.options.rng, solo, this.options.onGameStart, this.options.setTimer, this.options.onGameEnd);
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.trim().toUpperCase());
  }

  /** Ce que le formulaire d'entrée a le droit de savoir : pas de noms, juste les avatars pris. */
  info(code: string): RoomInfo | undefined {
    const room = this.get(code);
    if (!room) return undefined;
    const { phase, players } = room.game;
    return {
      phase,
      playerCount: players.length,
      takenAvatars: players.map((p) => p.avatar).sort((a, b) => a - b),
      joinable: !room.solo && phase === "lobby" && players.length < MAX_PLAYERS && players.length < AVATAR_COUNT,
    };
  }

  /** L'hôte met fin à la partie : la salle disparaît et ses joueurs sont prévenus. */
  close(room: Room): void {
    if (this.rooms.get(room.code) === room) this.rooms.delete(room.code);
    room.close();
  }

  /** Supprime les salles abandonnées. À appeler régulièrement. */
  sweep(): number {
    let removed = 0;
    for (const [code, room] of this.rooms) {
      if (room.isIdle(this.ttlMs)) {
        this.rooms.delete(code);
        room.close(); // personne à prévenir, mais une suite programmée est annulée
        removed++;
      }
    }
    return removed;
  }

  /** Le compte d'un jeton de session, undefined si le jeton est absent, inconnu ou périmé. */
  userFor(token: string | undefined) {
    return this.options.accounts?.authenticate(token) ?? undefined;
  }

  connect(conn: Connection): Session {
    return new Session(this, conn, this.options.onError ?? ((e) => console.error(e)));
  }
}

/** Une connexion : d'abord anonyme, puis liée à une salle comme hôte ou comme joueur. */
export class Session {
  private binding?: { room: Room; playerId?: string };

  constructor(
    private readonly manager: RoomManager,
    private readonly conn: Connection,
    private readonly onError: (error: unknown) => void,
  ) {}

  handle(raw: string): void {
    const message = parseClientMessage(raw);
    if (!message) return this.fail("bad-message", "Message invalide.");
    try {
      this.dispatch(message);
    } catch (error) {
      if (error instanceof ProtocolError) this.fail(error.code, error.message);
      else if (error instanceof GameError) this.fail("rule", error.message);
      else {
        this.onError(error);
        this.fail("internal", "Erreur interne du serveur.");
      }
    }
  }

  disconnect(): void {
    const b = this.binding;
    this.binding = undefined;
    if (!b) return;
    if (b.playerId) b.room.detachPlayer(b.playerId, this.conn);
    else b.room.detachHost(this.conn);
    b.room.broadcast();
  }

  private dispatch(message: NonNullable<ReturnType<typeof parseClientMessage>>): void {
    switch (message.type) {
      case "host:create": {
        this.requireUnbound();
        const room = this.manager.createRoom();
        this.bindHost(room);
        return;
      }
      case "host:rejoin": {
        this.requireUnbound();
        const room = this.manager.get(message.code);
        if (!room || !sameSecret(room.hostToken, message.token)) {
          throw new ProtocolError("room-not-found", "Salle introuvable ou jeton invalide.");
        }
        this.bindHost(room);
        return;
      }
      case "player:join": {
        this.requireUnbound();
        const room = this.manager.get(message.code);
        if (!room) throw new ProtocolError("room-not-found", "Salle introuvable.");
        const { playerId, token } = room.join(this.conn, message.name, message.avatar);
        this.binding = { room, playerId };
        this.conn.send({ type: "session", role: "player", code: room.code, token, playerId });
        room.broadcast();
        return;
      }
      case "player:rejoin": {
        this.requireUnbound();
        const room = this.manager.get(message.code);
        const playerId = room?.rejoin(this.conn, message.token);
        if (!room || !playerId) throw new ProtocolError("room-not-found", "Salle introuvable ou jeton invalide.");
        this.binding = { room, playerId };
        this.conn.send({ type: "session", role: "player", code: room.code, token: message.token, playerId });
        room.broadcast();
        return;
      }
      case "solo:create": {
        this.requireUnbound();
        const level = message.level === null ? null : campaignLevel(message.level);
        if (level === undefined) throw new ProtocolError("bad-message", "Niveau inconnu.");
        // Un compte connecté joue sous son pseudo et ses résultats lui sont rattachés.
        const user = this.manager.userFor(message.token);
        const room = this.manager.createRoom({ level });
        let joined: { playerId: string; token: string };
        try {
          joined = room.join(this.conn, user?.pseudo ?? message.name, message.avatar, user?.id);
          // Un niveau de campagne a tout ce qu'il faut : pas de salon.
          if (level) room.start();
        } catch (error) {
          this.manager.close(room);
          throw error;
        }
        this.binding = { room, playerId: joined.playerId };
        this.conn.send({ type: "session", role: "player", code: room.code, token: joined.token, playerId: joined.playerId });
        room.broadcast();
        return;
      }
      case "player:leave": {
        // En solo, le joueur qui s'en va emporte la salle avec lui.
        const b = this.binding;
        if (!b?.playerId) return this.forward(message);
        if (b.room.solo) {
          this.binding = undefined;
          this.manager.close(b.room);
          return;
        }
        // Sans écran hôte, le dernier joueur qui s'en va emporte la salle avec lui.
        this.forward(message);
        this.binding = undefined;
        if (b.room.isEmpty()) this.manager.close(b.room);
        return;
      }
      case "host:close": {
        const b = this.binding;
        if (!b || b.playerId) throw new ProtocolError("not-allowed", "Réservé à l'écran hôte.");
        this.binding = undefined;
        this.manager.close(b.room);
        return;
      }
      default:
        this.forward(message);
    }
  }

  /** Message de jeu ordinaire : transmis à la salle selon le rôle de l'expéditeur. */
  private forward(message: NonNullable<ReturnType<typeof parseClientMessage>>): void {
    const b = this.binding;
    if (!b) throw new ProtocolError("not-allowed", "Rejoignez d'abord une salle.");
    b.room.touch();
    if (message.type.startsWith("host:")) {
      // L'écran hôte, ou le chef de partie pour les messages de contrôle (pas host:create/rejoin).
      const control = (CONTROL_MESSAGE_TYPES as readonly string[]).includes(message.type);
      if (b.playerId && !(control && b.room.isLeader(b.playerId))) {
        throw new ProtocolError("not-allowed", "Réservé à l'écran hôte ou au chef de partie.");
      }
      b.room.handleHost(message as Parameters<Room["handleHost"]>[0], b.playerId);
    } else {
      if (!b.playerId) throw new ProtocolError("not-allowed", "Réservé aux joueurs.");
      b.room.handlePlayer(b.playerId, message as Parameters<Room["handlePlayer"]>[1]);
    }
  }

  private bindHost(room: Room): void {
    room.attachHost(this.conn);
    this.binding = { room };
    this.conn.send({ type: "session", role: "host", code: room.code, token: room.hostToken });
    room.broadcast();
  }

  private requireUnbound(): void {
    if (this.binding) throw new ProtocolError("not-allowed", "Vous êtes déjà dans une salle.");
  }

  private fail(code: ErrorCode, message: string): void {
    this.conn.send({ type: "error", code, message });
  }
}

function sameSecret(expected: string, given: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
