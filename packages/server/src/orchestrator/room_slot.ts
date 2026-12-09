import { DEFAULT_CHAMPION_ID } from '@zoonexus/content';
import {
  ClientMessage,
  DEFAULT_CONFIG,
  RoomPhase,
  RoomSummary,
  ServerMessage,
  SummonerSpellId,
} from '@zoonexus/shared';
import { WebSocket } from 'ws';
import { MAX_PLAYERS_PER_ROOM } from '../config';
import { LobbyCoordinator, LobbySocket } from '../room/lobby_coordinator';
import { MatchBootstrapPlayer, ShutdownReason, WorkerToParentMessage } from './ipc_protocol';
import { MatchWorkerHandle, MatchWorkerSpawner } from './match_process_spawner';

interface MatchPlayerSlot {
  playerId: string;
  name: string;
  sessionToken: string;
  team: 'blue' | 'red';
  championId: string;
  summonerSpells?: { D: SummonerSpellId; F: SummonerSpellId };
  connected: boolean;
  returnedFromPostGame: boolean;
  socket: LobbySocket | null;
}

export type JoinRoomResult =
  | { ok: true; playerId: string }
  | { ok: false; reason: string };

export interface RoomSlotOptions {
  id: string;
  name: string;
  maxPlayers?: number;
  emptyMatchShutdownMs: number;
  spawner: MatchWorkerSpawner;
  onRoomChanged: () => void;
}

const WORKER_FORCE_KILL_DELAY_MS = 3000;

export class RoomSlot {
  public readonly id: string;
  public readonly name: string;
  public readonly maxPlayers: number;

  private readonly emptyMatchShutdownMs: number;
  private readonly spawner: MatchWorkerSpawner;
  private readonly onRoomChanged: () => void;
  private readonly lobby: LobbyCoordinator;
  private readonly lobbySessionTokens = new Map<string, string>();
  private readonly matchPlayers = new Map<string, MatchPlayerSlot>();

  private worker: MatchWorkerHandle | null = null;
  private emptyShutdownTimer: ReturnType<typeof setTimeout> | null = null;
  private emptyShutdownDeadlineMs: number | null = null;
  private lastPerfMetrics = { serverTickMs: 0, tickRateHz: DEFAULT_CONFIG.tickRate };

  constructor(options: RoomSlotOptions) {
    this.id = options.id;
    this.name = options.name;
    this.maxPlayers = options.maxPlayers ?? MAX_PLAYERS_PER_ROOM;
    this.emptyMatchShutdownMs = options.emptyMatchShutdownMs;
    this.spawner = options.spawner;
    this.onRoomChanged = options.onRoomChanged;
    this.lobby = new LobbyCoordinator({
      roomId: options.id,
      roomName: options.name,
      maxPlayers: this.maxPlayers,
    });
  }

  public get phase(): RoomPhase {
    return this.lobby.phase;
  }

  public get workerPid(): number | null {
    return this.worker?.pid ?? null;
  }

  public hasActiveWorker(): boolean {
    return this.worker !== null;
  }

  public getPerformanceMetrics(): { serverTickMs: number; tickRateHz: number } {
    return this.lastPerfMetrics;
  }

  public getConnectedPlayerCount(): number {
    if (this.phase === 'LOBBY' || this.phase === 'CHAMPION_SELECT') {
      return this.lobby.players.size;
    }
    let count = 0;
    for (const slot of this.matchPlayers.values()) {
      if (slot.connected) count++;
    }
    return count;
  }

  public getSummaryFor(sessionToken: string, playerName: string): RoomSummary {
    const canRejoin = this.phase === 'IN_GAME' && this.findReconnectSlot(sessionToken, playerName) !== undefined;
    const emptyShutdownSeconds =
      this.emptyShutdownDeadlineMs !== null
        ? Math.max(0, Math.ceil((this.emptyShutdownDeadlineMs - Date.now()) / 1000))
        : undefined;

    return {
      id: this.id,
      name: this.name,
      phase: this.phase,
      playerCount: this.getConnectedPlayerCount(),
      maxPlayers: this.maxPlayers,
      canRejoin: canRejoin || undefined,
      emptyShutdownSeconds,
    };
  }

  public joinPlayer(socket: LobbySocket, name: string, sessionToken: string): JoinRoomResult {
    if (this.phase === 'LOBBY') {
      if (this.lobby.players.size >= this.maxPlayers) {
        return { ok: false, reason: `${this.name} is full (${this.maxPlayers}/${this.maxPlayers}).` };
      }
      const playerId = this.lobby.addPlayer(socket, name);
      this.lobbySessionTokens.set(playerId, sessionToken);
      this.onRoomChanged();
      return { ok: true, playerId };
    }

    if (this.phase === 'IN_GAME') {
      const slot = this.findReconnectSlot(sessionToken, name);
      if (!slot) {
        return { ok: false, reason: `${this.name} already has a match in progress.` };
      }
      this.clearEmptyShutdownTimer();
      slot.connected = true;
      slot.socket = socket;
      slot.sessionToken = sessionToken;
      slot.returnedFromPostGame = false;
      this.worker?.send({ type: 'player_reconnected', playerId: slot.playerId });
      this.onRoomChanged();
      return { ok: true, playerId: slot.playerId };
    }

    if (this.phase === 'CHAMPION_SELECT') {
      return { ok: false, reason: `${this.name} is currently in Champion Select.` };
    }

    return { ok: false, reason: `${this.name} is finishing a match.` };
  }

  public handleMessage(playerId: string, message: ClientMessage): void {
    if (this.phase === 'LOBBY' || this.phase === 'CHAMPION_SELECT') {
      this.handlePregameMessage(playerId, message);
      return;
    }

    const slot = this.matchPlayers.get(playerId);
    if (!slot || !slot.connected) return;

    if (message.type === 'return_to_lobby') {
      if (this.phase !== 'POST_GAME') return;
      slot.returnedFromPostGame = true;
      if (this.haveAllConnectedPlayersReturned()) {
        this.finishMatchToLobby('post_game_complete');
      }
      return;
    }

    this.worker?.send({ type: 'player_message', playerId, message });
  }

  public disconnectPlayer(playerId: string): void {
    if (this.phase === 'LOBBY' || this.phase === 'CHAMPION_SELECT') {
      const prevPhase = this.lobby.phase;
      this.lobbySessionTokens.delete(playerId);
      this.lobby.removePlayer(playerId, () => {
        this.lobby.resetToLobby();
      });
      if (prevPhase !== this.lobby.phase || this.phase === 'LOBBY' || this.phase === 'CHAMPION_SELECT') {
        this.onRoomChanged();
      }
      return;
    }

    const slot = this.matchPlayers.get(playerId);
    if (!slot || !slot.connected) return;

    slot.connected = false;
    slot.socket = null;
    this.worker?.send({ type: 'player_disconnected', playerId });

    if (this.getConnectedPlayerCount() === 0) {
      if (this.phase === 'POST_GAME') {
        this.finishMatchToLobby('post_game_complete');
        return;
      }
      this.scheduleEmptyShutdown();
    }
    this.onRoomChanged();
  }

  public shutdownImmediate(): void {
    this.clearEmptyShutdownTimer();
    const activeWorker = this.worker;
    this.worker = null;
    if (activeWorker) {
      activeWorker.send({ type: 'shutdown', reason: 'orchestrator_shutdown' });
      activeWorker.kill('SIGTERM');
    }
    this.lobby.clearCountdown();
    this.lobbySessionTokens.clear();
    this.matchPlayers.clear();
  }

  private handlePregameMessage(playerId: string, message: ClientMessage): void {
    const player = this.lobby.players.get(playerId);
    if (!player) return;

    switch (message.type) {
      case 'switch_team':
        this.lobby.switchTeam(player, message.team);
        break;
      case 'toggle_ready': {
        const prevPhase = this.lobby.phase;
        this.lobby.toggleReady(player, message.ready, () => this.launchMatchWorker());
        if (this.lobby.phase !== prevPhase) {
          this.onRoomChanged();
        }
        break;
      }
      case 'hover_champion':
        this.lobby.hoverChampion(player, message.championId);
        break;
      case 'select_champion':
        this.lobby.selectChampion(player, message.championId);
        break;
      case 'select_summoner_spells':
        this.lobby.selectSummonerSpells(player, message.slotD, message.slotF);
        break;
      case 'chat': {
        const text = message.text.trim();
        if (text.length > 0) {
          this.lobby.broadcastChat(player.lobbyData.name, text, player.lobbyData.team);
        }
        break;
      }
    }
  }

  private launchMatchWorker(): void {
    if (this.worker || this.lobby.players.size === 0) {
      this.lobby.resetToLobby();
      this.onRoomChanged();
      return;
    }

    this.lobby.clearCountdown();
    this.lobby.phase = 'IN_GAME';
    this.matchPlayers.clear();

    const bootstrapPlayers: MatchBootstrapPlayer[] = [];
    for (const player of this.lobby.players.values()) {
      const championId =
        player.lobbyData.championId ?? player.lobbyData.hoveredChampionId ?? DEFAULT_CHAMPION_ID;
      player.lobbyData.championId = championId;
      player.lobbyData.hoveredChampionId = undefined;
      const sessionToken = this.lobbySessionTokens.get(player.id) ?? player.id;
      this.matchPlayers.set(player.id, {
        playerId: player.id,
        name: player.lobbyData.name,
        sessionToken,
        team: player.lobbyData.team,
        championId,
        summonerSpells: player.lobbyData.summonerSpells,
        connected: true,
        returnedFromPostGame: false,
        socket: player.socket,
      });
      bootstrapPlayers.push({
        id: player.id,
        name: player.lobbyData.name,
        team: player.lobbyData.team,
        championId,
        summonerSpells: player.lobbyData.summonerSpells,
        sessionToken,
      });
    }

    const spawnedWorker = this.spawner(this.id);
    this.worker = spawnedWorker;

    spawnedWorker.onMessage((msg) => this.handleWorkerMessage(spawnedWorker, msg));
    spawnedWorker.onError((err) => {
      if (this.worker !== spawnedWorker) return;
      console.error(`[${this.id}] Match worker error:`, err);
      this.handleUnexpectedWorkerExit(spawnedWorker);
    });
    spawnedWorker.onExit((code) => {
      if (this.worker !== spawnedWorker) return;
      if (code !== 0) {
        console.error(`[${this.id}] Match worker exited unexpectedly with code ${code}.`);
      }
      this.handleUnexpectedWorkerExit(spawnedWorker);
    });

    spawnedWorker.send({
      type: 'init_match',
      roomId: this.id,
      roomName: this.name,
      players: bootstrapPlayers,
    });
    this.onRoomChanged();
  }

  private handleWorkerMessage(sourceWorker: MatchWorkerHandle, msg: WorkerToParentMessage): void {
    if (this.worker !== sourceWorker) return;

    switch (msg.type) {
      case 'match_ready':
        break;
      case 'send_player': {
        const slot = this.matchPlayers.get(msg.playerId);
        if (slot?.connected && slot.socket && slot.socket.readyState === WebSocket.OPEN) {
          slot.socket.send(msg.payload);
        }
        break;
      }
      case 'broadcast_team':
        for (const slot of this.matchPlayers.values()) {
          if (slot.team !== msg.team) continue;
          if (slot.connected && slot.socket && slot.socket.readyState === WebSocket.OPEN) {
            slot.socket.send(msg.payload);
          }
        }
        break;
      case 'perf_metrics':
        this.lastPerfMetrics = { serverTickMs: msg.serverTickMs, tickRateHz: msg.tickRateHz };
        break;
      case 'phase_changed':
        this.lobby.phase = msg.phase;
        this.onRoomChanged();
        break;
      case 'match_finished':
        this.finishMatchToLobby('post_game_complete');
        break;
      case 'fatal_error':
        console.error(`[${this.id}] Match worker fatal error: ${msg.message}`);
        this.handleUnexpectedWorkerExit(sourceWorker);
        break;
    }
  }

  private handleUnexpectedWorkerExit(exitedWorker: MatchWorkerHandle): void {
    if (this.worker !== exitedWorker) return;
    this.worker = null;
    this.broadcastToConnectedMatchPlayers({
      type: 'chat',
      message: {
        id: `chat_${Date.now()}_${Math.random()}`,
        senderId: 'system',
        senderName: 'System',
        text: 'Match server process stopped. Returning to room lobby.',
        timestamp: Date.now(),
      },
    });
    this.finishMatchToLobby('orchestrator_shutdown');
  }

  private finishMatchToLobby(reason: ShutdownReason): void {
    this.clearEmptyShutdownTimer();
    const exitingWorker = this.worker;
    this.worker = null;

    if (exitingWorker) {
      const forceKillTimer = setTimeout(() => {
        exitingWorker.kill('SIGKILL');
      }, WORKER_FORCE_KILL_DELAY_MS);
      exitingWorker.onExit(() => clearTimeout(forceKillTimer));
      exitingWorker.send({ type: 'shutdown', reason });
    }

    const survivingPlayers = Array.from(this.matchPlayers.values()).filter(
      (slot) => slot.connected && slot.socket && slot.socket.readyState === WebSocket.OPEN
    );

    this.matchPlayers.clear();
    this.lobby.clearCountdown();
    this.lobby.players.clear();
    this.lobbySessionTokens.clear();
    this.lobby.phase = 'LOBBY';
    this.lastPerfMetrics = { serverTickMs: 0, tickRateHz: DEFAULT_CONFIG.tickRate };

    for (const slot of survivingPlayers) {
      if (!slot.socket) continue;
      this.lobby.addPlayer(slot.socket, slot.name, {
        id: slot.playerId,
        team: slot.team,
        summonerSpells: slot.summonerSpells,
        connected: true,
        silent: true,
      });
      this.lobbySessionTokens.set(slot.playerId, slot.sessionToken);
    }

    if (survivingPlayers.length > 0) {
      this.lobby.broadcastRoomState();
    }
    this.onRoomChanged();
  }

  private scheduleEmptyShutdown(): void {
    if (this.emptyShutdownTimer) return;
    this.emptyShutdownDeadlineMs = Date.now() + this.emptyMatchShutdownMs;
    this.emptyShutdownTimer = setTimeout(() => {
      this.emptyShutdownTimer = null;
      this.emptyShutdownDeadlineMs = null;
      if (this.getConnectedPlayerCount() === 0 && (this.phase === 'IN_GAME' || this.phase === 'POST_GAME')) {
        this.finishMatchToLobby('empty_timeout');
      }
    }, this.emptyMatchShutdownMs);
  }

  private clearEmptyShutdownTimer(): void {
    if (this.emptyShutdownTimer) {
      clearTimeout(this.emptyShutdownTimer);
      this.emptyShutdownTimer = null;
    }
    this.emptyShutdownDeadlineMs = null;
  }

  private findReconnectSlot(sessionToken: string, playerName: string): MatchPlayerSlot | undefined {
    for (const slot of this.matchPlayers.values()) {
      if (!slot.connected && slot.sessionToken === sessionToken) {
        return slot;
      }
    }
    const normalized = playerName.trim().toLowerCase();
    if (!normalized) return undefined;
    for (const slot of this.matchPlayers.values()) {
      if (!slot.connected && slot.name.trim().toLowerCase() === normalized) {
        return slot;
      }
    }
    return undefined;
  }

  private haveAllConnectedPlayersReturned(): boolean {
    let anyConnected = false;
    for (const slot of this.matchPlayers.values()) {
      if (!slot.connected) continue;
      anyConnected = true;
      if (!slot.returnedFromPostGame) return false;
    }
    return anyConnected;
  }

  private broadcastToConnectedMatchPlayers(msg: ServerMessage): void {
    const payload = JSON.stringify(msg);
    for (const slot of this.matchPlayers.values()) {
      if (slot.connected && slot.socket && slot.socket.readyState === WebSocket.OPEN) {
        slot.socket.send(payload);
      }
    }
  }
}
