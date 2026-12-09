import type { ClientMessage, ServerMessage } from '@zoonexus/shared';

export type SocketCommand =
  | { type: 'connect'; url: string; playerName: string; sessionToken?: string; pingIntervalMs: number }
  | { type: 'send'; message: ClientMessage }
  | { type: 'set_ping_interval'; intervalMs: number };

export type SocketEvent =
  | { type: 'open' }
  | { type: 'close' }
  | { type: 'error'; reason: string }
  | { type: 'message'; message: ServerMessage; receivedAtMs: number };

let socket: WebSocket | undefined;
let pingIntervalMs = 1000;
let pingTimer: ReturnType<typeof setInterval> | undefined;

function post(event: SocketEvent): void {
  self.postMessage(event);
}

function send(message: ClientMessage): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function sendPing(): void {
  send({ type: 'ping', clientTime: performance.timeOrigin + performance.now() });
}

function startPingLoop(): void {
  clearInterval(pingTimer);
  if (socket?.readyState !== WebSocket.OPEN) return;
  sendPing();
  pingTimer = setInterval(sendPing, pingIntervalMs);
}

function connect(command: Extract<SocketCommand, { type: 'connect' }>): void {
  pingIntervalMs = command.pingIntervalMs;
  try {
    socket = new WebSocket(command.url);
  } catch (error) {
    post({ type: 'error', reason: error instanceof Error ? error.message : String(error) });
    post({ type: 'close' });
    return;
  }

  socket.onopen = () => {
    send({ type: 'hello', name: command.playerName, sessionToken: command.sessionToken });
    startPingLoop();
    post({ type: 'open' });
  };
  socket.onerror = () => post({ type: 'error', reason: 'The game server connection failed.' });
  socket.onclose = () => {
    clearInterval(pingTimer);
    post({ type: 'close' });
  };
  socket.onmessage = (event: MessageEvent<string>) => {
    const receivedAtMs = performance.timeOrigin + performance.now();
    try {
      const message = JSON.parse(event.data) as ServerMessage;
      post({ type: 'message', message, receivedAtMs });
    } catch (error) {
      console.error('Failed to parse server message:', error);
    }
  };
}

self.addEventListener('message', ({ data }: MessageEvent<SocketCommand>) => {
  switch (data.type) {
    case 'connect':
      connect(data);
      break;
    case 'send':
      send(data.message);
      break;
    case 'set_ping_interval':
      pingIntervalMs = data.intervalMs;
      startPingLoop();
      break;
  }
});
