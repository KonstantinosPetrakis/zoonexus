import { afterEach, describe, expect, it } from 'vitest';
import { ServerMessage } from '@zoonexus/shared';
import { WebSocket } from 'ws';
import { RoomOrchestrator } from '../src/orchestrator/room_orchestrator';
import { LobbySocket } from '../src/room/lobby_coordinator';

interface TestSocket extends LobbySocket {
  messages: ServerMessage[];
}

function createTestSocket(): TestSocket {
  const messages: ServerMessage[] = [];
  return {
    readyState: WebSocket.OPEN,
    messages,
    send(raw: string): void {
      messages.push(JSON.parse(raw) as ServerMessage);
    },
  };
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition.`);
}

describe('Real Match Worker Process Lifecycle', () => {
  let orchestrator: RoomOrchestrator | null = null;

  afterEach(() => {
    orchestrator?.shutdownAll();
    orchestrator = null;
  });

  it(
    'spawns a real child process on IN_GAME, streams game_init and snapshots, and exits on empty timeout',
    async () => {
      orchestrator = new RoomOrchestrator({
        roomCount: 1,
        emptyMatchShutdownMs: 400,
      });

      const playerSocket = createTestSocket();
      orchestrator.handleConnection(playerSocket);
      orchestrator.handleMessage(playerSocket, { type: 'hello', name: 'WorkerTester' });
      orchestrator.handleMessage(playerSocket, { type: 'join_room', roomId: 'room_1' });
      orchestrator.handleMessage(playerSocket, { type: 'toggle_ready', ready: true });
      orchestrator.handleMessage(playerSocket, { type: 'select_champion', championId: 'kikicha' });

      // Wait for Champion Select 5s countdown to launch the real worker process
      await waitForCondition(
        () =>
          playerSocket.messages.some((m) => m.type === 'game_init') &&
          playerSocket.messages.some((m) => m.type === 'snapshot'),
        15_000
      );

      const health = orchestrator.getHealthSummary();
      expect(health.activeMatchProcesses).toBe(1);
      expect(health.rooms[0]?.workerPid).toBeTypeOf('number');

      // Disconnect all players -> worker must exit cleanly after emptyMatchShutdownMs (400ms)
      orchestrator.handleDisconnect(playerSocket);

      await waitForCondition(() => {
        const current = orchestrator?.getHealthSummary();
        return current?.activeMatchProcesses === 0 && current?.rooms[0]?.phase === 'LOBBY';
      }, 8000);

      const afterHealth = orchestrator.getHealthSummary();
      expect(afterHealth.activeMatchProcesses).toBe(0);
      expect(afterHealth.rooms[0]?.workerPid).toBeNull();
      expect(afterHealth.rooms[0]?.phase).toBe('LOBBY');
    },
    25_000
  );
});
