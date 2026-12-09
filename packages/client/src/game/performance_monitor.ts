export interface PerformanceStatsSnapshot {
  fps: number;
  frameMs: number;
  maxFrameMs: number;
  pingMs: number;
  rawPingMs: number;
  rttJitterMs: number;
  snapshotJitterMs: number;
  snapshotHz: number;
  serverTickMs: number;
  tickRateHz: number;
  droppedTicks: number;
}

export type PerformanceStatsListener = (stats: PerformanceStatsSnapshot) => void;

const EMIT_INTERVAL_MS = 250;
const MAX_FRAME_WINDOW_MS = 2000;

/**
 * Tracks client FPS, frame-time spikes, WebSocket RTT latency, RFC 3550 RTT/snapshot jitter,
 * and authoritative server tick duration with throttled 4Hz UI notifications.
 */
export class ClientPerformanceMonitor {
  private readonly listeners = new Set<PerformanceStatsListener>();

  private lastFrameAtMs = -1;
  private emaFrameMs = 16.67;
  private windowMaxFrameMs = 0;
  private windowMaxStartedAtMs = 0;

  private hasPongSample = false;
  private emaPingMs = 0;
  private lastRawPingMs = 0;
  private rttJitterMs = 0;

  private lastSnapshotAtMs = -1;
  private emaSnapshotIntervalMs = 33.33;
  private snapshotJitterMs = 0;
  private lastSnapshotTick = -1;
  private droppedTicks = 0;

  private serverTickMs = 0;
  private tickRateHz = 30;
  private lastEmitAtMs = -1;

  public reset(): void {
    this.lastFrameAtMs = -1;
    this.emaFrameMs = 16.67;
    this.windowMaxFrameMs = 0;
    this.windowMaxStartedAtMs = 0;
    this.hasPongSample = false;
    this.emaPingMs = 0;
    this.lastRawPingMs = 0;
    this.rttJitterMs = 0;
    this.lastSnapshotAtMs = -1;
    this.emaSnapshotIntervalMs = 33.33;
    this.snapshotJitterMs = 0;
    this.lastSnapshotTick = -1;
    this.droppedTicks = 0;
    this.serverTickMs = 0;
    this.tickRateHz = 30;
    this.lastEmitAtMs = -1;
  }

  public recordFrame(nowMs: number = performance.now()): void {
    if (this.lastFrameAtMs >= 0) {
      const dtMs = Math.max(0.1, nowMs - this.lastFrameAtMs);
      this.emaFrameMs = this.emaFrameMs * 0.9 + dtMs * 0.1;

      if (nowMs - this.windowMaxStartedAtMs >= MAX_FRAME_WINDOW_MS) {
        this.windowMaxFrameMs = dtMs;
        this.windowMaxStartedAtMs = nowMs;
      } else if (dtMs > this.windowMaxFrameMs) {
        this.windowMaxFrameMs = dtMs;
      }
    } else {
      this.windowMaxStartedAtMs = nowMs;
    }
    this.lastFrameAtMs = nowMs;
    this.maybeEmit(nowMs);
  }

  public recordPong(
    clientSentMs: number,
    nowMs: number = performance.now(),
    serverTickMs?: number,
    tickRateHz?: number
  ): void {
    const rawRtt = Math.max(0, nowMs - clientSentMs);
    if (!this.hasPongSample) {
      this.hasPongSample = true;
      this.emaPingMs = rawRtt;
      this.lastRawPingMs = rawRtt;
      this.rttJitterMs = 0;
    } else {
      const delta = Math.abs(rawRtt - this.lastRawPingMs);
      this.rttJitterMs += (delta - this.rttJitterMs) / 16;
      this.emaPingMs = this.emaPingMs * 0.8 + rawRtt * 0.2;
      this.lastRawPingMs = rawRtt;
    }

    if (serverTickMs !== undefined) {
      this.serverTickMs = serverTickMs;
    }
    if (tickRateHz !== undefined && tickRateHz > 0) {
      this.tickRateHz = tickRateHz;
    }
    this.maybeEmit(nowMs);
  }

  public recordSnapshot(
    tick: number,
    nowMs: number = performance.now(),
    serverTickMs?: number
  ): void {
    if (serverTickMs !== undefined) {
      this.serverTickMs = serverTickMs;
    }

    if (this.lastSnapshotTick >= 0 && tick > this.lastSnapshotTick + 1) {
      this.droppedTicks += tick - this.lastSnapshotTick - 1;
    }
    this.lastSnapshotTick = tick;

    if (this.lastSnapshotAtMs >= 0) {
      const interArrivalMs = Math.max(0, nowMs - this.lastSnapshotAtMs);
      const expectedMs = 1000 / Math.max(1, this.tickRateHz);
      const deviation = Math.abs(interArrivalMs - expectedMs);
      this.snapshotJitterMs += (deviation - this.snapshotJitterMs) / 16;
      this.emaSnapshotIntervalMs = this.emaSnapshotIntervalMs * 0.85 + interArrivalMs * 0.15;
    }
    this.lastSnapshotAtMs = nowMs;
    this.maybeEmit(nowMs);
  }

  public getStats(): PerformanceStatsSnapshot {
    const fps = this.emaFrameMs > 0 ? Math.round(1000 / this.emaFrameMs) : 0;
    const snapshotHz =
      this.lastSnapshotAtMs >= 0 && this.emaSnapshotIntervalMs > 0
        ? Math.round((1000 / this.emaSnapshotIntervalMs) * 10) / 10
        : 0;

    return {
      fps,
      frameMs: Math.round(this.emaFrameMs * 10) / 10,
      maxFrameMs: Math.round(this.windowMaxFrameMs * 10) / 10,
      pingMs: Math.round(this.emaPingMs),
      rawPingMs: Math.round(this.lastRawPingMs),
      rttJitterMs: Math.round(this.rttJitterMs * 10) / 10,
      snapshotJitterMs: Math.round(this.snapshotJitterMs * 10) / 10,
      snapshotHz,
      serverTickMs: Math.round(this.serverTickMs * 100) / 100,
      tickRateHz: this.tickRateHz,
      droppedTicks: this.droppedTicks,
    };
  }

  public subscribe(listener: PerformanceStatsListener): () => void {
    this.listeners.add(listener);
    listener(this.getStats());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private maybeEmit(nowMs: number): void {
    if (this.listeners.size === 0) return;
    if (this.lastEmitAtMs >= 0 && nowMs - this.lastEmitAtMs < EMIT_INTERVAL_MS) return;
    this.lastEmitAtMs = nowMs;
    const stats = this.getStats();
    for (const listener of this.listeners) {
      listener(stats);
    }
  }
}
