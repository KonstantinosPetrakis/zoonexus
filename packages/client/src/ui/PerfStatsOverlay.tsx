import React, { useEffect, useState } from 'react';
import { PerformanceStatsSnapshot } from '../game/performance_monitor';
import { gameClient } from '../network/game_client';

interface PerfStatsOverlayProps {
  visible: boolean;
}

function getFpsColor(fps: number): string {
  if (fps >= 55) return '#4ade80';
  if (fps >= 30) return '#fbbf24';
  return '#f87171';
}

function getPingColor(pingMs: number): string {
  if (pingMs <= 50) return '#4ade80';
  if (pingMs <= 110) return '#fbbf24';
  return '#f87171';
}

function getJitterColor(jitterMs: number): string {
  if (jitterMs <= 5) return '#4ade80';
  if (jitterMs <= 15) return '#fbbf24';
  return '#f87171';
}

export const PerfStatsOverlay: React.FC<PerfStatsOverlayProps> = React.memo(({ visible }) => {
  const [stats, setStats] = useState<PerformanceStatsSnapshot>(() =>
    gameClient.perfMonitor.getStats()
  );

  useEffect(() => {
    gameClient.setTelemetryHighFrequency(visible);
    if (!visible) return;
    return gameClient.perfMonitor.subscribe(setStats);
  }, [visible]);

  if (!visible) return null;

  const tickBudgetMs = 1000 / Math.max(1, stats.tickRateHz);

  return (
    <div className="perf-stats-overlay" aria-label="Performance telemetry">
      <div className="perf-stats-row">
        <span className="perf-stats-label">FPS</span>
        <span className="perf-stats-val" style={{ color: getFpsColor(stats.fps) }}>
          {stats.fps}
        </span>
        <span className="perf-stats-sub">
          ({stats.frameMs.toFixed(1)}ms • max {stats.maxFrameMs.toFixed(1)}ms)
        </span>
      </div>
      <div className="perf-stats-row">
        <span className="perf-stats-label">PING</span>
        <span className="perf-stats-val" style={{ color: getPingColor(stats.pingMs) }}>
          {stats.pingMs} ms
        </span>
        <span className="perf-stats-sub">(RTT jit {stats.rttJitterMs.toFixed(1)}ms)</span>
      </div>
      <div className="perf-stats-row">
        <span className="perf-stats-label">NET</span>
        <span className="perf-stats-val" style={{ color: getJitterColor(stats.snapshotJitterMs) }}>
          ±{stats.snapshotJitterMs.toFixed(1)} ms
        </span>
        <span className="perf-stats-sub">
          ({stats.snapshotHz.toFixed(1)} Hz{stats.droppedTicks > 0 ? ` • drop ${stats.droppedTicks}` : ''})
        </span>
      </div>
      <div className="perf-stats-row">
        <span className="perf-stats-label">SRV</span>
        <span
          className="perf-stats-val"
          style={{ color: stats.serverTickMs <= tickBudgetMs * 0.5 ? '#4ade80' : '#fbbf24' }}
        >
          {stats.serverTickMs.toFixed(2)} ms
        </span>
        <span className="perf-stats-sub">/ {tickBudgetMs.toFixed(1)}ms</span>
      </div>
    </div>
  );
});
