import { WebSocket } from 'ws';
import { loadEnv } from '../env';
import { LobbySocket } from '../room/lobby_coordinator';
import { MatchRoom } from '../room/match_room';
import {
  isParentToWorkerMessage,
  ParentToWorkerMessage,
  WorkerToParentMessage,
} from './ipc_protocol';

export function startMatchWorker(): void {
  loadEnv();

  let activeRoom: MatchRoom | null = null;
  let isShuttingDown = false;
  let processingQueue = false;
  const messageQueue: ParentToWorkerMessage[] = [];

  const sendToParent = (message: WorkerToParentMessage): void => {
    if (typeof process.send === 'function' && process.connected) {
      process.send(message);
    }
  };

  const createIpcSocket = (playerId: string): LobbySocket => ({
    readyState: WebSocket.OPEN,
    send(payload: string): void {
      sendToParent({ type: 'send_player', playerId, payload });
    },
  });

  const shutdownWorker = (emitFinished: boolean): void => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    activeRoom?.dispose();
    activeRoom = null;
    if (emitFinished) {
      sendToParent({ type: 'match_finished' });
    }
    process.exit(0);
  };

  const handleParentMessage = async (message: ParentToWorkerMessage): Promise<void> => {
    if (isShuttingDown) return;

    switch (message.type) {
      case 'init_match': {
        const room = new MatchRoom(message.roomId, {
          roomName: message.roomName,
          onTeamSnapshot: (team, payload) => {
            sendToParent({ type: 'broadcast_team', team, payload });
          },
          onPhaseChanged: (phase) => {
            sendToParent({ type: 'phase_changed', phase });
          },
          onMatchFinished: () => {
            shutdownWorker(true);
          },
          onPerfMetrics: (metrics) => {
            sendToParent({
              type: 'perf_metrics',
              serverTickMs: metrics.serverTickMs,
              tickRateHz: metrics.tickRateHz,
            });
          },
        });
        await room.initialize();
        if (isShuttingDown) {
          room.dispose();
          return;
        }
        activeRoom = room;
        room.startMatchFromRoster(message.players, createIpcSocket);
        sendToParent({ type: 'match_ready' });
        break;
      }
      case 'player_message':
        activeRoom?.handleMessage(message.playerId, message.message);
        break;
      case 'player_disconnected':
        activeRoom?.markPlayerDisconnected(message.playerId);
        break;
      case 'player_reconnected':
        activeRoom?.markPlayerReconnected(message.playerId, createIpcSocket(message.playerId));
        break;
      case 'shutdown':
        shutdownWorker(false);
        break;
    }
  };

  const drainMessageQueue = async (): Promise<void> => {
    if (processingQueue) return;
    processingQueue = true;
    try {
      while (messageQueue.length > 0 && !isShuttingDown) {
        const next = messageQueue.shift();
        if (!next) continue;
        await handleParentMessage(next);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendToParent({ type: 'fatal_error', message });
      shutdownWorker(false);
    } finally {
      processingQueue = false;
    }
  };

  process.on('message', (raw: unknown) => {
    if (!isParentToWorkerMessage(raw)) return;
    messageQueue.push(raw);
    void drainMessageQueue();
  });

  process.on('disconnect', () => {
    shutdownWorker(false);
  });

  process.on('SIGINT', () => {
    shutdownWorker(false);
  });

  process.on('SIGTERM', () => {
    shutdownWorker(false);
  });

  process.on('uncaughtException', (err) => {
    sendToParent({ type: 'fatal_error', message: err.message });
    process.exit(1);
  });

  process.on('unhandledRejection', (reason) => {
    const message = reason instanceof Error ? reason.message : String(reason);
    sendToParent({ type: 'fatal_error', message });
    process.exit(1);
  });
}
