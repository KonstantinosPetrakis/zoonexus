import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAMPION_REGISTRY, KIKICHA } from '@zoonexus/content';
import { ServerMessage } from '@zoonexus/shared';
import { WebSocket } from 'ws';
import { ParentToWorkerMessage, WorkerToParentMessage } from '../src/orchestrator/ipc_protocol';
import { MatchWorkerHandle } from '../src/orchestrator/match_process_spawner';
import { RoomOrchestrator } from '../src/orchestrator/room_orchestrator';
import { LobbySocket } from '../src/room/lobby_coordinator';

interface MockClientSocket extends LobbySocket {
  sent: ServerMessage[];
  lastMessageOfType<T extends ServerMessage['type']>(
    type: T
  ): Extract<ServerMessage, { type: T }> | undefined;
}

function createMockSocket(): MockClientSocket {
  const sent: ServerMessage[] = [];
  return {
    readyState: WebSocket.OPEN,
    sent,
    send(raw: string): void {
      sent.push(JSON.parse(raw) as ServerMessage);
    },
    lastMessageOfType<T extends ServerMessage['type']>(
      type: T
    ): Extract<ServerMessage, { type: T }> | undefined {
      for (let i = sent.length - 1; i >= 0; i--) {
        const msg = sent[i];
        if (msg && msg.type === type) {
          return msg as Extract<ServerMessage, { type: T }>;
        }
      }
      return undefined;
    },
  };
}

class MockMatchWorker implements MatchWorkerHandle {
  public readonly pid: number;
  public readonly sentToWorker: ParentToWorkerMessage[] = [];
  public killedWith: NodeJS.Signals | undefined;

  private messageHandlers: Array<(msg: WorkerToParentMessage) => void> = [];
  private exitHandlers: Array<(code: number | null, signal: NodeJS.Signals | null) => void> = [];
  private errorHandlers: Array<(err: Error) => void> = [];

  constructor(pid: number) {
    this.pid = pid;
  }

  public send(msg: ParentToWorkerMessage): void {
    this.sentToWorker.push(msg);
  }

  public kill(signal?: NodeJS.Signals): void {
    this.killedWith = signal;
  }

  public onMessage(handler: (msg: WorkerToParentMessage) => void): void {
    this.messageHandlers.push(handler);
  }

  public onExit(handler: (code: number | null, signal: NodeJS.Signals | null) => void): void {
    this.exitHandlers.push(handler);
  }

  public onError(handler: (err: Error) => void): void {
    this.errorHandlers.push(handler);
  }

  public emitFromWorker(msg: WorkerToParentMessage): void {
    for (const handler of this.messageHandlers) {
      handler(msg);
    }
  }

  public emitExit(code: number | null, signal: NodeJS.Signals | null = null): void {
    for (const handler of this.exitHandlers) {
      handler(code, signal);
    }
  }
}

describe('RoomOrchestrator', () => {
  let spawnedWorkers: Array<{ roomId: string; worker: MockMatchWorker }>;
  let nextPid: number;

  beforeEach(() => {
    vi.useFakeTimers();
    spawnedWorkers = [];
    nextPid = 5000;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function createOrchestrator(roomCount = 3, emptyMatchShutdownMs = 60_000): RoomOrchestrator {
    return new RoomOrchestrator({
      roomCount,
      emptyMatchShutdownMs,
      spawner: (roomId) => {
        const worker = new MockMatchWorker(nextPid++);
        spawnedWorkers.push({ roomId, worker });
        return worker;
      },
    });
  }

  function connectAndHello(
    orchestrator: RoomOrchestrator,
    name: string,
    sessionToken?: string
  ): MockClientSocket {
    const socket = createMockSocket();
    orchestrator.handleConnection(socket);
    orchestrator.handleMessage(socket, { type: 'hello', name, sessionToken });
    return socket;
  }

  function enterInGame(orchestrator: RoomOrchestrator, sockets: MockClientSocket[], roomId: string): MockMatchWorker {
    for (const socket of sockets) {
      orchestrator.handleMessage(socket, { type: 'join_room', roomId });
    }
    for (const socket of sockets) {
      orchestrator.handleMessage(socket, { type: 'toggle_ready', ready: true });
    }
    for (const socket of sockets) {
      orchestrator.handleMessage(socket, { type: 'select_champion', championId: 'kikicha' });
    }
    vi.advanceTimersByTime(5000);
    return spawnedWorkers[spawnedWorkers.length - 1]!.worker;
  }

  it('creates ROOM_COUNT rooms in LOBBY and isolates rooms from one another', () => {
    const orchestrator = createOrchestrator(3);
    const alice = connectAndHello(orchestrator, 'Alice');
    const bob = connectAndHello(orchestrator, 'Bob');

    const welcome = alice.lastMessageOfType('session_welcome');
    expect(welcome?.rooms).toHaveLength(3);
    expect(welcome?.rooms.map((r) => r.phase)).toEqual(['LOBBY', 'LOBBY', 'LOBBY']);

    // Alice starts a match in room_1 -> worker spawned only for room_1
    enterInGame(orchestrator, [alice], 'room_1');
    expect(spawnedWorkers).toHaveLength(1);
    expect(spawnedWorkers[0]!.roomId).toBe('room_1');

    // Bob in Room Browser received live room_list update and can still join room_2
    const bobRooms = bob.lastMessageOfType('room_list')?.rooms;
    expect(bobRooms?.find((r) => r.id === 'room_1')?.phase).toBe('IN_GAME');
    expect(bobRooms?.find((r) => r.id === 'room_2')?.phase).toBe('LOBBY');

    orchestrator.handleMessage(bob, { type: 'join_room', roomId: 'room_2' });
    expect(bob.lastMessageOfType('room_joined')?.roomId).toBe('room_2');
    expect(bob.lastMessageOfType('room_state')?.state.phase).toBe('LOBBY');
  });

  it('rejects joining a full 6-player lobby and blocks switching into a full 3-player team', () => {
    const orchestrator = createOrchestrator(1);
    const players = Array.from({ length: 6 }, (_, i) => connectAndHello(orchestrator, `P${i + 1}`));
    for (const p of players) {
      orchestrator.handleMessage(p, { type: 'join_room', roomId: 'room_1' });
    }

    const seventh = connectAndHello(orchestrator, 'P7');
    orchestrator.handleMessage(seventh, { type: 'join_room', roomId: 'room_1' });
    expect(seventh.lastMessageOfType('room_error')?.reason).toContain('full');

    // Blue team already has 3 players; red player P2 cannot switch to blue
    const p2 = players[1]!;
    orchestrator.handleMessage(p2, { type: 'switch_team', team: 'blue' });
    const roomPlayers = p2.lastMessageOfType('room_state')?.state.players ?? [];
    expect(roomPlayers.filter((p) => p.team === 'blue')).toHaveLength(3);
    expect(roomPlayers.filter((p) => p.team === 'red')).toHaveLength(3);
  });

  it('does not spawn a worker during LOBBY or CHAMPION_SELECT and relays IPC messages in-game', () => {
    const orchestrator = createOrchestrator(2);
    const alice = connectAndHello(orchestrator, 'Alice');

    orchestrator.handleMessage(alice, { type: 'join_room', roomId: 'room_1' });
    orchestrator.handleMessage(alice, { type: 'toggle_ready', ready: true });
    expect(alice.lastMessageOfType('room_state')?.state.phase).toBe('CHAMPION_SELECT');
    expect(spawnedWorkers).toHaveLength(0);

    orchestrator.handleMessage(alice, { type: 'select_champion', championId: 'kikicha' });
    vi.advanceTimersByTime(5000);
    expect(spawnedWorkers).toHaveLength(1);

    const worker = spawnedWorkers[0]!.worker;
    expect(worker.sentToWorker[0]?.type).toBe('init_match');

    orchestrator.handleMessage(alice, {
      type: 'input',
      input: { seq: 1, command: { type: 'stop' } },
    });
    expect(worker.sentToWorker.some((m) => m.type === 'player_message')).toBe(true);

    worker.emitFromWorker({
      type: 'broadcast_team',
      team: 'blue',
      payload: JSON.stringify({ type: 'chat', message: { id: '1', senderId: 's', senderName: 'System', text: 'Team snap', timestamp: 1 } }),
    });
    expect(alice.lastMessageOfType('chat')?.message.text).toBe('Team snap');
  });

  it('keeps an empty match alive until 60s, then shuts down the worker and resets to LOBBY', () => {
    const orchestrator = createOrchestrator(2, 60_000);
    const alice = connectAndHello(orchestrator, 'Alice', 'token-alice');
    const observer = connectAndHello(orchestrator, 'Observer');

    const worker = enterInGame(orchestrator, [alice], 'room_1');
    orchestrator.handleDisconnect(alice);

    expect(observer.lastMessageOfType('room_list')?.rooms[0]?.emptyShutdownSeconds).toBeGreaterThan(0);

    // At 59.9s, worker is still alive
    vi.advanceTimersByTime(59_900);
    expect(worker.sentToWorker.some((m) => m.type === 'shutdown')).toBe(false);
    expect(orchestrator.getHealthSummary().activeMatchProcesses).toBe(1);

    // Crossing 60s triggers shutdown and returns room_1 to LOBBY
    vi.advanceTimersByTime(100);
    expect(worker.sentToWorker).toContainEqual({ type: 'shutdown', reason: 'empty_timeout' });
    expect(orchestrator.getHealthSummary().activeMatchProcesses).toBe(0);
    expect(observer.lastMessageOfType('room_list')?.rooms[0]?.phase).toBe('LOBBY');
    expect(observer.lastMessageOfType('room_list')?.rooms[0]?.playerCount).toBe(0);
  });

  it('allows original player to rejoin mid-game, cancels the 60s shutdown timer, and blocks strangers', () => {
    const orchestrator = createOrchestrator(1, 60_000);
    const alice = connectAndHello(orchestrator, 'Alice', 'token-alice');
    const worker = enterInGame(orchestrator, [alice], 'room_1');

    // Alice disconnects -> countdown starts
    orchestrator.handleDisconnect(alice);
    vi.advanceTimersByTime(30_000);

    // Stranger cannot join IN_GAME
    const stranger = connectAndHello(orchestrator, 'Stranger', 'token-stranger');
    orchestrator.handleMessage(stranger, { type: 'join_room', roomId: 'room_1' });
    expect(stranger.lastMessageOfType('room_error')?.reason).toContain('in progress');

    // Alice reconnects with her session token
    const aliceReconnect = connectAndHello(orchestrator, 'Alice', 'token-alice');
    expect(aliceReconnect.lastMessageOfType('session_welcome')?.rooms[0]?.canRejoin).toBe(true);
    orchestrator.handleMessage(aliceReconnect, { type: 'join_room', roomId: 'room_1' });
    expect(aliceReconnect.lastMessageOfType('room_joined')?.roomId).toBe('room_1');
    expect(worker.sentToWorker.some((m) => m.type === 'player_reconnected')).toBe(true);

    // Past the original 60s deadline, match is still running because timer was cancelled
    vi.advanceTimersByTime(45_000);
    expect(worker.sentToWorker.some((m) => m.type === 'shutdown')).toBe(false);
    expect(orchestrator.getHealthSummary().activeMatchProcesses).toBe(1);
  });

  it('exits worker and returns surviving players to the same room LOBBY on post-game completion', () => {
    const orchestrator = createOrchestrator(1, 60_000);
    const alice = connectAndHello(orchestrator, 'Alice', 'token-alice');
    const bob = connectAndHello(orchestrator, 'Bob', 'token-bob');
    const worker = enterInGame(orchestrator, [alice, bob], 'room_1');

    // Bob disconnects before game ends; Alice remains
    orchestrator.handleDisconnect(bob);
    worker.emitFromWorker({ type: 'phase_changed', phase: 'POST_GAME' });

    // Alice clicks Return to Lobby -> all connected players returned, so worker shuts down immediately
    orchestrator.handleMessage(alice, { type: 'return_to_lobby' });
    expect(worker.sentToWorker).toContainEqual({ type: 'shutdown', reason: 'post_game_complete' });
    expect(orchestrator.getHealthSummary().activeMatchProcesses).toBe(0);

    const lobbyState = alice.lastMessageOfType('room_state')?.state;
    expect(lobbyState?.phase).toBe('LOBBY');
    expect(lobbyState?.players).toHaveLength(1);
    expect(lobbyState?.players[0]?.name).toBe('Alice');
    expect(lobbyState?.players[0]?.ready).toBe(false);
    expect(lobbyState?.players[0]?.championId).toBeUndefined();
  });

  it('recovers cleanly to LOBBY if a match worker crashes unexpectedly', () => {
    const orchestrator = createOrchestrator(2, 60_000);
    const alice = connectAndHello(orchestrator, 'Alice');
    const worker = enterInGame(orchestrator, [alice], 'room_1');

    worker.emitExit(1, null);
    expect(orchestrator.getHealthSummary().activeMatchProcesses).toBe(0);
    expect(alice.lastMessageOfType('room_state')?.state.phase).toBe('LOBBY');
  });

  it('broadcasts hover_champion to all players and falls back to hovered champion on timer expiry', () => {
    CHAMPION_REGISTRY.test_hero = { ...KIKICHA, id: 'test_hero', name: 'Test Hero' };
    try {
      const orchestrator = createOrchestrator(1);
      const alice = connectAndHello(orchestrator, 'Alice');
      const bob = connectAndHello(orchestrator, 'Bob');

      orchestrator.handleMessage(alice, { type: 'join_room', roomId: 'room_1' });
      orchestrator.handleMessage(bob, { type: 'join_room', roomId: 'room_1' });
      orchestrator.handleMessage(alice, { type: 'toggle_ready', ready: true });
      orchestrator.handleMessage(bob, { type: 'toggle_ready', ready: true });

      // Alice hovers test_hero; Bob (enemy team) sees it in room_state
      orchestrator.handleMessage(alice, { type: 'hover_champion', championId: 'test_hero' });
      const bobSawState = bob.lastMessageOfType('room_state')?.state;
      const aliceEntry = bobSawState?.players.find((p) => p.name === 'Alice');
      expect(aliceEntry?.hoveredChampionId).toBe('test_hero');
      expect(aliceEntry?.championId).toBeUndefined();

      // Countdown expires without explicit lock-in -> spawns Alice with test_hero
      vi.advanceTimersByTime(30_000);
      expect(spawnedWorkers).toHaveLength(1);
      const initMsg = spawnedWorkers[0]!.worker.sentToWorker[0];
      expect(initMsg?.type).toBe('init_match');
      if (initMsg?.type === 'init_match') {
        expect(initMsg.players.find((p) => p.name === 'Alice')?.championId).toBe('test_hero');
        expect(initMsg.players.find((p) => p.name === 'Bob')?.championId).toBe('kikicha');
      }
    } finally {
      delete CHAMPION_REGISTRY.test_hero;
    }
  });
});
