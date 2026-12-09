import {
  ChatMessage,
  ClientMessage,
  DamagePopupPacket,
  InputPacket,
  MatchEndedPacket,
  RewardPopupPacket,
  RoomStatePacket,
  RoomSummary,
  ServerMessage,
  SnapshotPacket,
  SummonerSpellId,
} from '@zoonexus/shared';
import { ClientPerformanceMonitor } from '../game/performance_monitor';
import { playUiSlotSwap } from '../audio';
import type { SocketCommand, SocketEvent } from './game_socket.worker';

export interface GameInitPayload {
  localPlayerId: string;
  team: 'blue' | 'red';
  championId: string;
  entityId?: number;
}

export interface SessionWelcomePayload {
  sessionToken: string;
  playerName: string;
  rooms: RoomSummary[];
}

export interface RoomJoinedPayload {
  roomId: string;
  playerId: string;
}

export type SessionWelcomeListener = (payload: SessionWelcomePayload) => void;
export type RoomListListener = (rooms: RoomSummary[]) => void;
export type RoomJoinedListener = (payload: RoomJoinedPayload) => void;
export type RoomLeftListener = () => void;
export type RoomErrorListener = (reason: string) => void;
export type RoomStateListener = (state: RoomStatePacket) => void;
export type ChatListener = (message: ChatMessage) => void;
export type GameInitListener = (payload: GameInitPayload) => void;
export type SnapshotListener = (snapshot: SnapshotPacket) => void;
export type RewardPopupListener = (popup: RewardPopupPacket) => void;
export type DamagePopupListener = (popup: DamagePopupPacket) => void;
export type MatchEndedListener = (payload: MatchEndedPacket) => void;
export type ShopErrorListener = (reason: string) => void;

const SESSION_TOKEN_STORAGE_KEY = 'zoonexus_session_token';

function readStoredSessionToken(): string | undefined {
  try {
    return window.sessionStorage.getItem(SESSION_TOKEN_STORAGE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function writeStoredSessionToken(token: string): void {
  try {
    window.sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

interface Connection {
  worker: Worker;
  connected: boolean;
  reject: (error: Error) => void;
}

export class GameClient {
  private connection: Connection | null = null;
  private sessionWelcomeListeners = new Set<SessionWelcomeListener>();
  private roomListListeners = new Set<RoomListListener>();
  private roomJoinedListeners = new Set<RoomJoinedListener>();
  private roomLeftListeners = new Set<RoomLeftListener>();
  private roomErrorListeners = new Set<RoomErrorListener>();
  private roomStateListeners = new Set<RoomStateListener>();
  private chatListeners = new Set<ChatListener>();
  private gameInitListeners = new Set<GameInitListener>();
  private snapshotListeners = new Set<SnapshotListener>();
  private rewardPopupListeners = new Set<RewardPopupListener>();
  private damagePopupListeners = new Set<DamagePopupListener>();
  private matchEndedListeners = new Set<MatchEndedListener>();
  private shopErrorListeners = new Set<ShopErrorListener>();

  // Auto-reconnect & Telemetry state
  private lastUrl: string | null = null;
  private lastPlayerName: string | null = null;
  private sessionToken: string | undefined = readStoredSessionToken();
  private activeRoomId: string | null = null;
  private isManualDisconnect = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingIntervalMs = 1000;
  public readonly perfMonitor = new ClientPerformanceMonitor();

  public isConnected(): boolean {
    return this.connection?.connected ?? false;
  }

  public connect(url: string, playerName: string): Promise<void> {
    this.lastUrl = url;
    this.lastPlayerName = playerName;
    this.isManualDisconnect = false;
    this.clearReconnectTimer();
    this.closeConnection(new Error('The game server connection was replaced.'));

    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./game_socket.worker.ts', import.meta.url), { type: 'module' });
      const connection = { worker, connected: false, reject };
      this.connection = connection;

      const onClose = (error: Error) => {
        if (this.connection !== connection) return;
        this.closeConnection(error);
        this.scheduleReconnect();
      };
      worker.onerror = (event) => onClose(new Error(event.message || 'The game socket worker failed.'));
      worker.onmessage = ({ data }: MessageEvent<SocketEvent>) => {
        if (this.connection !== connection) return;
        switch (data.type) {
          case 'open':
            connection.connected = true;
            this.perfMonitor.reset();
            resolve();
            break;
          case 'error':
            reject(new Error(data.reason));
            break;
          case 'close':
            onClose(new Error('The game server connection closed.'));
            break;
          case 'message':
            this.handleMessage(data.message, data.receivedAtMs - performance.timeOrigin);
            break;
        }
      };

      const wsUrl = /^wss?:\/\//.test(url) ? url : `ws://${url.replace(/^http:\/\//, '')}`;
      this.post({
        type: 'connect',
        url: wsUrl,
        playerName,
        sessionToken: this.sessionToken,
        pingIntervalMs: this.pingIntervalMs,
      });
    });
  }

  public disconnect(): void {
    this.isManualDisconnect = true;
    this.activeRoomId = null;
    this.clearReconnectTimer();
    this.closeConnection(new Error('The game server connection was closed by the client.'));
  }

  public setTelemetryHighFrequency(active: boolean): void {
    const nextMs = active ? 500 : 1000;
    if (this.pingIntervalMs === nextMs) return;
    this.pingIntervalMs = nextMs;
    this.post({ type: 'set_ping_interval', intervalMs: nextMs });
  }

  private closeConnection(error: Error): void {
    const connection = this.connection;
    if (!connection) return;
    this.connection = null;
    connection.reject(error);
    connection.worker.terminate();
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.isManualDisconnect || !this.lastUrl || !this.lastPlayerName) return;

    console.log('Server disconnected. Attempting auto-reconnect in 1.5s...');
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.lastUrl && this.lastPlayerName && !this.isManualDisconnect) {
        const url = this.lastUrl;
        const playerName = this.lastPlayerName;
        void (async () => {
          try {
            await this.connect(url, playerName);
          } catch {
            // If server is still booting up, schedule another attempt
            this.scheduleReconnect();
          }
        })();
      }
    }, 1500);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  public listRooms(): void {
    this.send({ type: 'list_rooms' });
  }

  public joinRoom(roomId: string): void {
    this.send({
      type: 'join_room',
      roomId,
      name: this.lastPlayerName ?? undefined,
      sessionToken: this.sessionToken,
    });
  }

  public leaveRoom(): void {
    this.activeRoomId = null;
    this.send({ type: 'leave_room' });
  }

  public returnToLobby(): void {
    this.send({ type: 'return_to_lobby' });
  }

  public switchTeam(team: 'blue' | 'red'): void {
    this.send({ type: 'switch_team', team });
  }

  public toggleReady(ready: boolean): void {
    this.send({ type: 'toggle_ready', ready });
  }

  public hoverChampion(championId: string): void {
    this.send({ type: 'hover_champion', championId });
  }

  public selectChampion(championId: string): void {
    this.send({ type: 'select_champion', championId });
  }

  public selectSummonerSpells(slotD: SummonerSpellId, slotF: SummonerSpellId): void {
    this.send({ type: 'select_summoner_spells', slotD, slotF });
  }

  public sendChat(text: string): void {
    this.send({ type: 'chat', text });
  }

  public sendInput(input: InputPacket): void {
    this.send({ type: 'input', input });
  }

  public buyItem(itemId: string): void {
    this.send({ type: 'shop_buy', itemId });
  }

  public sellItem(slotIndex: number): void {
    this.send({ type: 'shop_sell', slotIndex });
  }

  public undoShop(): void {
    this.send({ type: 'shop_undo' });
  }

  public swapItemSlots(fromSlot: number, toSlot: number): void {
    playUiSlotSwap();
    this.send({ type: 'shop_swap_slots', fromSlot, toSlot });
  }

  private subscribe<T>(set: Set<T>, listener: T): () => void {
    set.add(listener);
    return () => set.delete(listener);
  }

  public onSessionWelcome(listener: SessionWelcomeListener): () => void {
    return this.subscribe(this.sessionWelcomeListeners, listener);
  }

  public onRoomList(listener: RoomListListener): () => void {
    return this.subscribe(this.roomListListeners, listener);
  }

  public onRoomJoined(listener: RoomJoinedListener): () => void {
    return this.subscribe(this.roomJoinedListeners, listener);
  }

  public onRoomLeft(listener: RoomLeftListener): () => void {
    return this.subscribe(this.roomLeftListeners, listener);
  }

  public onRoomError(listener: RoomErrorListener): () => void {
    return this.subscribe(this.roomErrorListeners, listener);
  }

  public onRoomState(listener: RoomStateListener): () => void {
    return this.subscribe(this.roomStateListeners, listener);
  }

  public onChat(listener: ChatListener): () => void {
    return this.subscribe(this.chatListeners, listener);
  }

  public onGameInit(listener: GameInitListener): () => void {
    return this.subscribe(this.gameInitListeners, listener);
  }

  public onSnapshot(listener: SnapshotListener): () => void {
    return this.subscribe(this.snapshotListeners, listener);
  }

  public onRewardPopup(listener: RewardPopupListener): () => void {
    return this.subscribe(this.rewardPopupListeners, listener);
  }

  public onDamagePopup(listener: DamagePopupListener): () => void {
    return this.subscribe(this.damagePopupListeners, listener);
  }

  public onMatchEnded(listener: MatchEndedListener): () => void {
    return this.subscribe(this.matchEndedListeners, listener);
  }

  public onShopError(listener: ShopErrorListener): () => void {
    return this.subscribe(this.shopErrorListeners, listener);
  }

  private handleMessage(msg: ServerMessage, receivedAtMs: number): void {
    switch (msg.type) {
      case 'session_welcome':
        this.sessionToken = msg.sessionToken;
        writeStoredSessionToken(msg.sessionToken);
        if (this.activeRoomId) {
          this.joinRoom(this.activeRoomId);
        }
        for (const listener of this.sessionWelcomeListeners) listener(msg);
        break;
      case 'room_list':
        for (const listener of this.roomListListeners) listener(msg.rooms);
        break;
      case 'room_joined':
        this.activeRoomId = msg.roomId;
        for (const listener of this.roomJoinedListeners) listener(msg);
        break;
      case 'room_left':
        this.activeRoomId = null;
        for (const listener of this.roomLeftListeners) listener();
        break;
      case 'room_error':
        this.activeRoomId = null;
        for (const listener of this.roomErrorListeners) listener(msg.reason);
        break;
      case 'room_state':
        for (const listener of this.roomStateListeners) listener(msg.state);
        break;
      case 'chat':
        for (const listener of this.chatListeners) listener(msg.message);
        break;
      case 'game_init':
        for (const listener of this.gameInitListeners) listener(msg);
        break;
      case 'snapshot':
        this.perfMonitor.recordSnapshot(
          msg.snapshot.tick,
          receivedAtMs,
          msg.snapshot.serverTickMs
        );
        for (const listener of this.snapshotListeners) listener(msg.snapshot);
        break;
      case 'pong':
        this.perfMonitor.recordPong(
          msg.clientTime - performance.timeOrigin,
          receivedAtMs,
          msg.serverTickMs,
          msg.tickRateHz
        );
        break;
      case 'reward_popup':
        for (const listener of this.rewardPopupListeners) listener(msg.popup);
        break;
      case 'damage_popup':
        for (const listener of this.damagePopupListeners) listener(msg.popup);
        break;
      case 'match_ended':
        for (const listener of this.matchEndedListeners) listener(msg.payload);
        break;
      case 'shop_error':
        for (const listener of this.shopErrorListeners) listener(msg.reason);
        break;
    }
  }

  private send(msg: ClientMessage): void {
    if (this.isConnected()) this.post({ type: 'send', message: msg });
  }

  private post(command: SocketCommand): void {
    this.connection?.worker.postMessage(command);
  }
}

export const gameClient = new GameClient();
