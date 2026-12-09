import crypto from 'node:crypto';
import { ClientMessage, DEFAULT_CONFIG, RoomPhase, RoomSummary, ServerMessage } from '@zoonexus/shared';
import { WebSocket } from 'ws';
import { LobbySocket } from '../room/lobby_coordinator';
import { forkMatchWorkerProcess, MatchWorkerSpawner } from './match_process_spawner';
import { RoomSlot } from './room_slot';

export interface RoomOrchestratorOptions {
  roomCount: number;
  emptyMatchShutdownMs: number;
  spawner?: MatchWorkerSpawner;
}

interface ClientSession {
  socket: LobbySocket;
  name: string;
  sessionToken: string;
  roomId: string | null;
  playerId: string | null;
}

export interface RoomHealthSummary {
  id: string;
  name: string;
  phase: RoomPhase;
  playerCount: number;
  maxPlayers: number;
  workerPid: number | null;
}

export interface OrchestratorHealthSummary {
  roomCount: number;
  activeMatchProcesses: number;
  rooms: RoomHealthSummary[];
}

export class RoomOrchestrator {
  private readonly rooms = new Map<string, RoomSlot>();
  private readonly sessions = new Map<LobbySocket, ClientSession>();

  constructor(options: RoomOrchestratorOptions) {
    const spawner = options.spawner ?? forkMatchWorkerProcess;
    for (let i = 1; i <= options.roomCount; i++) {
      const id = `room_${i}`;
      const room = new RoomSlot({
        id,
        name: `Room ${i}`,
        emptyMatchShutdownMs: options.emptyMatchShutdownMs,
        spawner,
        onRoomChanged: () => this.broadcastRoomListToBrowsers(),
      });
      this.rooms.set(id, room);
    }
  }

  public handleConnection(socket: LobbySocket): void {
    this.sessions.set(socket, {
      socket,
      name: 'Summoner',
      sessionToken: crypto.randomUUID(),
      roomId: null,
      playerId: null,
    });
  }

  public handleMessage(socket: LobbySocket, message: ClientMessage): void {
    const session = this.sessions.get(socket);
    if (!session) return;

    if (message.type === 'ping') {
      const room = session.roomId ? this.rooms.get(session.roomId) : undefined;
      const perf = room?.getPerformanceMetrics() ?? {
        serverTickMs: 0,
        tickRateHz: DEFAULT_CONFIG.tickRate,
      };
      this.send(socket, {
        type: 'pong',
        clientTime: message.clientTime,
        serverTickMs: perf.serverTickMs,
        tickRateHz: perf.tickRateHz,
      });
      return;
    }

    if (message.type === 'hello') {
      this.updateSessionIdentity(session, message.name, message.sessionToken);
      this.send(socket, {
        type: 'session_welcome',
        sessionToken: session.sessionToken,
        playerName: session.name,
        rooms: this.getRoomSummariesFor(session),
      });
      return;
    }

    if (message.type === 'list_rooms') {
      this.send(socket, {
        type: 'room_list',
        rooms: this.getRoomSummariesFor(session),
      });
      return;
    }

    if (message.type === 'join_room') {
      if (message.name) session.name = message.name.trim() || session.name;
      if (message.sessionToken?.trim()) session.sessionToken = message.sessionToken.trim();
      this.joinSpecificRoom(session, message.roomId);
      return;
    }

    if (message.type === 'join') {
      this.updateSessionIdentity(session, message.name, message.sessionToken);
      this.send(socket, {
        type: 'session_welcome',
        sessionToken: session.sessionToken,
        playerName: session.name,
        rooms: this.getRoomSummariesFor(session),
      });
      const targetRoomId = message.roomId ?? this.findDefaultJoinRoomId(session);
      if (!targetRoomId) {
        this.send(socket, { type: 'room_error', reason: 'No available game rooms.' });
        return;
      }
      this.joinSpecificRoom(session, targetRoomId);
      return;
    }

    if (message.type === 'leave_room') {
      this.leaveCurrentRoom(session);
      return;
    }

    if (session.roomId && session.playerId) {
      this.rooms.get(session.roomId)?.handleMessage(session.playerId, message);
    }
  }

  public handleDisconnect(socket: LobbySocket): void {
    const session = this.sessions.get(socket);
    if (!session) return;
    this.sessions.delete(socket);
    if (session.roomId && session.playerId) {
      this.rooms.get(session.roomId)?.disconnectPlayer(session.playerId);
    }
  }

  public getRoomSummariesFor(session: Pick<ClientSession, 'sessionToken' | 'name'>): RoomSummary[] {
    return Array.from(this.rooms.values()).map((room) =>
      room.getSummaryFor(session.sessionToken, session.name)
    );
  }

  public getHealthSummary(): OrchestratorHealthSummary {
    const rooms: RoomHealthSummary[] = [];
    let activeMatchProcesses = 0;

    for (const room of this.rooms.values()) {
      if (room.hasActiveWorker()) activeMatchProcesses++;
      rooms.push({
        id: room.id,
        name: room.name,
        phase: room.phase,
        playerCount: room.getConnectedPlayerCount(),
        maxPlayers: room.maxPlayers,
        workerPid: room.workerPid,
      });
    }

    return {
      roomCount: this.rooms.size,
      activeMatchProcesses,
      rooms,
    };
  }

  public shutdownAll(): void {
    for (const room of this.rooms.values()) {
      room.shutdownImmediate();
    }
    this.sessions.clear();
  }

  private updateSessionIdentity(
    session: ClientSession,
    name: string,
    sessionToken?: string
  ): void {
    session.name = name.trim() || 'Summoner';
    if (sessionToken && sessionToken.trim().length > 0) {
      session.sessionToken = sessionToken.trim();
    }
  }

  private joinSpecificRoom(session: ClientSession, roomId: string): void {
    if (session.roomId) {
      this.detachFromRoom(session);
    }

    const room = this.rooms.get(roomId);
    if (!room) {
      this.send(session.socket, { type: 'room_error', reason: 'Selected room does not exist.' });
      return;
    }

    const result = room.joinPlayer(session.socket, session.name, session.sessionToken);
    if (!result.ok) {
      this.send(session.socket, { type: 'room_error', reason: result.reason });
      return;
    }

    session.roomId = room.id;
    session.playerId = result.playerId;
    this.send(session.socket, {
      type: 'room_joined',
      roomId: room.id,
      playerId: result.playerId,
    });
  }

  private leaveCurrentRoom(session: ClientSession): void {
    if (session.roomId) {
      this.detachFromRoom(session);
    }
    this.send(session.socket, { type: 'room_left' });
    this.send(session.socket, {
      type: 'room_list',
      rooms: this.getRoomSummariesFor(session),
    });
  }

  private detachFromRoom(session: ClientSession): void {
    const { roomId, playerId } = session;
    session.roomId = null;
    session.playerId = null;
    if (roomId && playerId) {
      this.rooms.get(roomId)?.disconnectPlayer(playerId);
    }
  }

  private findDefaultJoinRoomId(session: ClientSession): string | undefined {
    for (const room of this.rooms.values()) {
      const summary = room.getSummaryFor(session.sessionToken, session.name);
      if (summary.canRejoin) return room.id;
    }
    for (const room of this.rooms.values()) {
      if (room.phase === 'LOBBY' && room.getConnectedPlayerCount() < room.maxPlayers) {
        return room.id;
      }
    }
    return undefined;
  }

  private broadcastRoomListToBrowsers(): void {
    for (const session of this.sessions.values()) {
      if (session.roomId !== null) continue;
      this.send(session.socket, {
        type: 'room_list',
        rooms: this.getRoomSummariesFor(session),
      });
    }
  }

  private send(socket: LobbySocket, msg: ServerMessage): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(msg));
    }
  }
}
