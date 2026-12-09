import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameClient } from '../src/network/game_client';
import type { SocketEvent } from '../src/network/game_socket.worker';

class TestWorker {
  public static latest: TestWorker;
  public onmessage?: (event: { data: SocketEvent }) => void;
  public postMessage = vi.fn();
  public terminate = vi.fn();

  constructor() {
    TestWorker.latest = this;
  }

  public emit(data: SocketEvent): void {
    this.onmessage?.({ data });
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GameClient transport', () => {
  it('uses worker arrival times even if the renderer handles the packets late', async () => {
    vi.stubGlobal('Worker', TestWorker);
    vi.spyOn(performance, 'now').mockReturnValue(900);
    const client = new GameClient();
    const connect = client.connect('ws://localhost:3000', 'Test');
    const worker = TestWorker.latest;
    worker.emit({ type: 'open' });
    await connect;

    const onSnapshot = vi.fn();
    client.onSnapshot(onSnapshot);
    const origin = performance.timeOrigin;
    worker.emit({
      type: 'message',
      message: { type: 'pong', clientTime: origin + 100, serverTickMs: 1, tickRateHz: 30 },
      receivedAtMs: origin + 107,
    });
    for (const [tick, time] of [[1, 200], [2, 200 + 1000 / 30]] as const) {
      worker.emit({
        type: 'message',
        message: { type: 'snapshot', snapshot: { tick, serverTime: time, entities: [] } },
        receivedAtMs: origin + time,
      });
    }

    expect(client.perfMonitor.getStats()).toMatchObject({
      rawPingMs: 7, snapshotJitterMs: 0, droppedTicks: 0,
    });
    expect(onSnapshot).toHaveBeenCalledTimes(2);
    client.disconnect();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('ignores a stale worker after replacing a connection', async () => {
    vi.stubGlobal('Worker', TestWorker);
    const client = new GameClient();
    const first = client.connect('ws://localhost:3000', 'Test');
    const firstWorker = TestWorker.latest;
    const rejected = expect(first).rejects.toThrow('replaced');

    const second = client.connect('ws://localhost:3001', 'Test');
    const secondWorker = TestWorker.latest;
    firstWorker.emit({ type: 'open' });
    await rejected;
    expect(client.isConnected()).toBe(false);
    expect(firstWorker.terminate).toHaveBeenCalledOnce();

    secondWorker.emit({ type: 'open' });
    await second;
    expect(client.isConnected()).toBe(true);
    client.disconnect();
  });
});
