import { describe, expect, it } from 'vitest';
import { ClientPerformanceMonitor } from '../src/game/performance_monitor';

describe('ClientPerformanceMonitor', () => {
  it('computes FPS, frame time, and rolling max frame spike', () => {
    const monitor = new ClientPerformanceMonitor();
    monitor.recordFrame(1000);
    monitor.recordFrame(1016.67);
    monitor.recordFrame(1033.34);
    monitor.recordFrame(1083.34); // 50ms spike

    const stats = monitor.getStats();
    expect(stats.fps).toBeGreaterThan(40);
    expect(stats.fps).toBeLessThanOrEqual(65);
    expect(stats.maxFrameMs).toBeCloseTo(50, 1);
  });

  it('computes smoothed RTT ping and RFC 3550 RTT jitter from pong responses', () => {
    const monitor = new ClientPerformanceMonitor();
    monitor.recordPong(1000, 1020, 1.5, 30); // 20ms RTT
    monitor.recordPong(2000, 2036, 1.8, 30); // 36ms RTT (delta = 16ms)

    const stats = monitor.getStats();
    expect(stats.rawPingMs).toBe(36);
    expect(stats.pingMs).toBe(23); // 20 * 0.8 + 36 * 0.2 = 23.2 -> 23
    expect(stats.rttJitterMs).toBeCloseTo(1.0, 1); // 16 / 16 = 1.0
    expect(stats.serverTickMs).toBe(1.8);
  });

  it('tracks snapshot inter-arrival jitter, rate, and dropped ticks', () => {
    const monitor = new ClientPerformanceMonitor();
    monitor.recordSnapshot(10, 1000, 1.2);
    monitor.recordSnapshot(11, 1033.33, 1.3);
    monitor.recordSnapshot(13, 1086.66, 2.1); // 1 skipped tick (12), 20ms deviation from 33.33ms

    const stats = monitor.getStats();
    expect(stats.droppedTicks).toBe(1);
    expect(stats.snapshotJitterMs).toBeGreaterThan(0);
    expect(stats.snapshotHz).toBeGreaterThan(20);
    expect(stats.serverTickMs).toBe(2.1);
  });
});
