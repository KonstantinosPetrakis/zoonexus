import { WebSocket } from 'ws';
import {
  ChatMessage,
  LobbyPlayer,
  PlayerCommand,
  RoomPhase,
  RoomStatePacket,
  ServerMessage,
  SummonerSpellId,
  Vector2D,
} from '@zoonexus/shared';
import { CHAMPION_REGISTRY } from '@zoonexus/content';
import { PendingSpellCast } from '../combat/player_combat_controller';
import { MAX_PLAYERS_PER_ROOM, MAX_PLAYERS_PER_TEAM } from '../config';

export interface LobbySocket {
  readonly readyState: number;
  send(data: string): void;
}

export interface LobbyCoordinatorOptions {
  roomId?: string;
  roomName?: string;
  maxPlayers?: number;
}

export interface AddPlayerOptions {
  id?: string;
  team?: 'blue' | 'red';
  championId?: string;
  summonerSpells?: { D: SummonerSpellId; F: SummonerSpellId };
  connected?: boolean;
  silent?: boolean;
}

export interface ConnectedPlayer {
  id: string;
  socket: LobbySocket;
  lobbyData: LobbyPlayer;
  entityId?: number;
  targetMove?: { x: number; z: number } | null;
  targetEntityId?: number | null;
  path?: Vector2D[];
  pendingCast?: PendingSpellCast | null;
  bufferedCommand?: PlayerCommand | null;
  lastProcessedSeq?: number;
}

/**
 * Manages room phase transitions, lobby/champion-select player state,
 * countdown timers, and WebSocket message broadcasting.
 */
export class LobbyCoordinator {
  public readonly roomId?: string;
  public readonly roomName?: string;
  public readonly maxPlayers: number;
  public phase: RoomPhase = 'LOBBY';
  public readonly players = new Map<string, ConnectedPlayer>();
  private countdownTimer: NodeJS.Timeout | null = null;
  private countdownSeconds = 30;
  private nextPlayerSeq = 0;

  constructor(options: LobbyCoordinatorOptions = {}) {
    this.roomId = options.roomId;
    this.roomName = options.roomName;
    this.maxPlayers = options.maxPlayers ?? MAX_PLAYERS_PER_ROOM;
  }

  public addPlayer(socket: LobbySocket, name: string, options: AddPlayerOptions = {}): string {
    const playerId = options.id ?? `player_${Date.now()}_${++this.nextPlayerSeq}`;

    const blueCount = Array.from(this.players.values()).filter((p) => p.lobbyData.team === 'blue').length;
    const redCount = Array.from(this.players.values()).filter((p) => p.lobbyData.team === 'red').length;
    const team: 'blue' | 'red' = options.team ?? (blueCount <= redCount ? 'blue' : 'red');

    const player: ConnectedPlayer = {
      id: playerId,
      socket,
      lobbyData: {
        id: playerId,
        name: name.trim() || `Player ${this.players.size + 1}`,
        team,
        ready: false,
        connected: options.connected ?? true,
        championId: options.championId,
        summonerSpells: options.summonerSpells,
      },
    };

    this.players.set(playerId, player);
    if (!options.silent) {
      this.send(socket, { type: 'room_state', state: this.getRoomState() });
      this.broadcastChat('System', `${player.lobbyData.name} joined the room.`);
      this.broadcastRoomState();
    }

    return playerId;
  }

  public setPlayerConnected(
    playerId: string,
    connected: boolean,
    socket: LobbySocket
  ): ConnectedPlayer | undefined {
    const player = this.players.get(playerId);
    if (!player) return undefined;
    player.socket = socket;
    player.lobbyData.connected = connected;
    return player;
  }

  public removePlayer(playerId: string, onRoomEmptied: () => void): void {
    const player = this.players.get(playerId);
    if (!player) return;

    this.players.delete(playerId);
    this.broadcastChat('System', `${player.lobbyData.name} left the room.`);

    if (this.phase === 'LOBBY') {
      this.broadcastRoomState();
    } else if (this.players.size === 0) {
      onRoomEmptied();
    } else if (this.phase === 'CHAMPION_SELECT') {
      this.broadcastRoomState();
      this.shortenCountdownIfAllLocked();
    }
  }

  public switchTeam(player: ConnectedPlayer, team: 'blue' | 'red'): void {
    if (this.phase !== 'LOBBY') return;
    if (player.lobbyData.team === team) return;
    const targetCount = Array.from(this.players.values()).filter((p) => p.lobbyData.team === team).length;
    if (targetCount >= MAX_PLAYERS_PER_TEAM) return;
    player.lobbyData.team = team;
    player.lobbyData.ready = false;
    this.broadcastRoomState();
  }

  public toggleReady(player: ConnectedPlayer, ready: boolean, onAllReady: () => void): void {
    if (this.phase !== 'LOBBY') return;
    player.lobbyData.ready = ready;
    this.broadcastRoomState();

    if (this.players.size === 0) return;
    if (Array.from(this.players.values()).every((p) => p.lobbyData.ready)) {
      this.startChampionSelect(onAllReady);
    }
  }

  private canPickChampion(player: ConnectedPlayer, championId: string): boolean {
    return (
      this.phase === 'CHAMPION_SELECT' &&
      !player.lobbyData.championId &&
      Boolean(CHAMPION_REGISTRY[championId])
    );
  }

  public hoverChampion(player: ConnectedPlayer, championId: string): void {
    if (!this.canPickChampion(player, championId)) return;
    if (player.lobbyData.hoveredChampionId === championId) return;
    player.lobbyData.hoveredChampionId = championId;
    this.broadcastRoomState();
  }

  public selectChampion(player: ConnectedPlayer, championId: string): void {
    if (!this.canPickChampion(player, championId)) return;
    player.lobbyData.championId = championId;
    player.lobbyData.hoveredChampionId = undefined;
    this.broadcastRoomState();
    this.shortenCountdownIfAllLocked();
  }

  private shortenCountdownIfAllLocked(): void {
    if (this.phase !== 'CHAMPION_SELECT' || this.players.size === 0) return;
    const allPicked = Array.from(this.players.values()).every((p) => Boolean(p.lobbyData.championId));
    if (allPicked && this.countdownSeconds > 5) {
      this.countdownSeconds = 5;
      this.broadcastRoomState();
      this.broadcastChat('System', 'All players selected champions! Match starting in 5s...');
    }
  }

  public selectSummonerSpells(
    player: ConnectedPlayer,
    slotD: SummonerSpellId,
    slotF: SummonerSpellId
  ): void {
    if (this.phase !== 'CHAMPION_SELECT' && this.phase !== 'LOBBY') return;
    player.lobbyData.summonerSpells = { D: slotD, F: slotF };
    this.broadcastRoomState();
  }

  public startChampionSelect(onCountdownZero: () => void): void {
    this.phase = 'CHAMPION_SELECT';
    this.countdownSeconds = 30;
    for (const player of this.players.values()) {
      player.lobbyData.championId = undefined;
      player.lobbyData.hoveredChampionId = undefined;
    }
    this.broadcastRoomState();
    this.broadcastChat('System', 'All players ready! Champion Selection started.');

    this.clearCountdown();
    this.countdownTimer = setInterval(() => {
      this.countdownSeconds -= 1;
      this.broadcastRoomState();

      if (this.countdownSeconds <= 0) {
        this.clearCountdown();
        onCountdownZero();
      }
    }, 1000);
  }

  public clearCountdown(): void {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  public resetToLobby(): void {
    this.clearCountdown();
    this.phase = 'LOBBY';
    for (const player of this.players.values()) {
      player.lobbyData.ready = false;
      player.lobbyData.championId = undefined;
      player.lobbyData.hoveredChampionId = undefined;
      player.targetMove = null;
      player.targetEntityId = null;
      player.path = undefined;
      player.pendingCast = null;
      player.bufferedCommand = null;
      player.entityId = undefined;
    }
    this.broadcastRoomState();
  }

  public broadcastChat(senderName: string, text: string, team?: 'blue' | 'red'): void {
    const chatMsg: ChatMessage = {
      id: `chat_${Date.now()}_${Math.random()}`,
      senderId: 'system',
      senderName,
      team,
      text,
      timestamp: Date.now(),
    };
    this.broadcast({ type: 'chat', message: chatMsg });
  }

  public broadcastRoomState(): void {
    this.broadcast({ type: 'room_state', state: this.getRoomState() });
  }

  public getRoomState(): RoomStatePacket {
    return {
      roomId: this.roomId,
      roomName: this.roomName,
      phase: this.phase,
      players: Array.from(this.players.values()).map((p) => p.lobbyData),
      countdownSeconds: this.phase === 'CHAMPION_SELECT' ? this.countdownSeconds : undefined,
    };
  }

  public broadcast(msg: ServerMessage): void {
    const payload = JSON.stringify(msg);
    for (const player of this.players.values()) {
      if (player.socket.readyState === WebSocket.OPEN) {
        player.socket.send(payload);
      }
    }
  }

  public send(socket: LobbySocket, msg: ServerMessage): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(msg));
    }
  }
}
