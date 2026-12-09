import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { ClientMessage } from '@zoonexus/shared';
import {
  applyCliEnvOverrides,
  formatServerCliHelp,
  getServerVersion,
  parseServerCliArgs,
} from './cli';
import { loadServerConfig } from './config';
import { loadEnv } from './env';
import { startMatchWorker } from './orchestrator/match_worker_runtime';
import { RoomOrchestrator } from './orchestrator/room_orchestrator';

async function startServer(): Promise<void> {
  let cliArgs;
  try {
    cliArgs = parseServerCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  if (cliArgs.matchWorker) {
    startMatchWorker();
    return;
  }

  if (cliArgs.help) {
    console.log(formatServerCliHelp());
    process.exit(0);
  }

  if (cliArgs.version) {
    console.log(`zoonexus-server v${getServerVersion()}`);
    process.exit(0);
  }

  try {
    loadEnv({ envFilePath: cliArgs.envFilePath });
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  applyCliEnvOverrides(cliArgs);

  const config = loadServerConfig();
  const orchestrator = new RoomOrchestrator({
    roomCount: config.roomCount,
    emptyMatchShutdownMs: config.emptyMatchShutdownMs,
  });

  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          uptime: process.uptime(),
          ...orchestrator.getHealthSummary(),
        })
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Zoonexus Authoritative Game Server is running.\n');
  });

  const wss = new WebSocketServer({ server });

  wss.on('connection', (socket: WebSocket) => {
    orchestrator.handleConnection(socket);

    socket.on('message', (data: Buffer | string) => {
      try {
        const message = JSON.parse(data.toString()) as ClientMessage;
        orchestrator.handleMessage(socket, message);
      } catch (err) {
        console.error('Failed to parse incoming packet:', err);
      }
    });

    socket.on('close', () => {
      orchestrator.handleDisconnect(socket);
    });
  });

  const handleShutdown = (): void => {
    orchestrator.shutdownAll();
    wss.close();
    server.close(() => process.exit(0));
  };

  process.once('SIGINT', handleShutdown);
  process.once('SIGTERM', handleShutdown);
  process.once('exit', () => {
    orchestrator.shutdownAll();
  });

  const onListening = (): void => {
    const timeoutSec = Math.round(config.emptyMatchShutdownMs / 1000);
    const displayHost = config.host ?? 'localhost';
    const practiceMode = process.env.PRACTICE_MODE === 'true';
    const level18 =
      process.env.START_AT_LEVEL_18 === 'true' ||
      process.env.START_LEVEL === '18' ||
      process.env.START_LEVEL_18 === 'true';

    console.log(`===============================================`);
    console.log(`🎮 Zoonexus Authoritative Orchestrator live on ${displayHost}:${config.port}`);
    console.log(`   Lobby & Game WebSocket ready at ws://${displayHost}:${config.port}`);
    console.log(`   Rooms configured: ${config.roomCount} (empty match timeout: ${timeoutSec}s)`);
    console.log(
      `⚡ Game Speed Multiplier: ${config.gameSpeedMultiplier}x | Practice: ${practiceMode ? 'on' : 'off'} | Lv18: ${level18 ? 'on' : 'off'}`
    );
    console.log(`===============================================`);
  };

  if (config.host) {
    server.listen(config.port, config.host, onListening);
  } else {
    server.listen(config.port, onListening);
  }
}

void startServer();
