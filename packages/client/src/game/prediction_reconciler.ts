import { Vector2D, distance2D } from '@zoonexus/shared';

export interface PositionSample {
  timeMs: number;
  x: number;
  z: number;
}

export type ReconciliationAction =
  | { type: 'none' }
  | { type: 'blend'; dx: number; dz: number }
  | { type: 'hard_snap'; x: number; z: number; drift: number };

const MAX_HISTORY_WINDOW_MS = 600;
const MIN_SAMPLE_INTERVAL_MS = 8;
const COMPLETED_TARGET_SUPPRESS_MS = 1200;

/**
 * Manages client prediction position history, stale server targetMove suppression,
 * and RTT-aware drift reconciliation to prevent micro-teleportations.
 */
export class PredictionReconciler {
  private readonly history: PositionSample[] = [];
  private lastCompletedTarget: Vector2D | null = null;
  private lastCompletedAtMs = 0;

  public reset(): void {
    this.history.length = 0;
    this.lastCompletedTarget = null;
    this.lastCompletedAtMs = 0;
  }

  public recordPosition(x: number, z: number, nowMs: number = performance.now()): void {
    const len = this.history.length;
    if (len >= 2) {
      const prev = this.history[len - 2]!;
      const last = this.history[len - 1]!;
      if (nowMs - prev.timeMs < MIN_SAMPLE_INTERVAL_MS) {
        last.timeMs = nowMs;
        last.x = x;
        last.z = z;
      } else {
        this.history.push({ timeMs: nowMs, x, z });
      }
    } else {
      this.history.push({ timeMs: nowMs, x, z });
    }

    const cutoffMs = nowMs - MAX_HISTORY_WINDOW_MS;
    while (this.history.length > 2 && this.history[1]!.timeMs < cutoffMs) {
      this.history.shift();
    }
  }

  public markTargetArrived(target: Vector2D, nowMs: number = performance.now()): void {
    this.lastCompletedTarget = { x: target.x, z: target.z };
    this.lastCompletedAtMs = nowMs;
  }

  public clearCompletedTarget(): void {
    this.lastCompletedTarget = null;
  }

  public samplePositionAt(targetTimeMs: number, fallback: Vector2D): Vector2D {
    const len = this.history.length;
    if (len === 0) return fallback;
    if (targetTimeMs <= this.history[0]!.timeMs) {
      return { x: this.history[0]!.x, z: this.history[0]!.z };
    }
    if (targetTimeMs >= this.history[len - 1]!.timeMs) {
      return { x: this.history[len - 1]!.x, z: this.history[len - 1]!.z };
    }

    for (let i = len - 2; i >= 0; i--) {
      const a = this.history[i]!;
      const b = this.history[i + 1]!;
      if (targetTimeMs >= a.timeMs && targetTimeMs <= b.timeMs) {
        const span = b.timeMs - a.timeMs;
        if (span <= 0) return { x: b.x, z: b.z };
        const t = (targetTimeMs - a.timeMs) / span;
        return {
          x: a.x + (b.x - a.x) * t,
          z: a.z + (b.z - a.z) * t,
        };
      }
    }

    return fallback;
  }

  public shouldAdoptServerTargetMove(params: {
    serverTargetMove: Vector2D | null | undefined;
    currentLocalTargetMove: Vector2D | null;
    currentPos: Vector2D;
    isUpToDate: boolean;
    isDead: boolean;
    isCharmed: boolean;
    isInStasis?: boolean;
    isRooted?: boolean;
    serverHasAttackTarget?: boolean;
    nowMs?: number;
  }): boolean {
    const {
      serverTargetMove,
      currentLocalTargetMove,
      currentPos,
      isUpToDate,
      isDead,
      isCharmed,
      isInStasis = false,
      isRooted = false,
      serverHasAttackTarget = false,
      nowMs = performance.now(),
    } = params;

    if (
      !serverTargetMove ||
      currentLocalTargetMove ||
      isDead ||
      isCharmed ||
      isInStasis ||
      isRooted ||
      serverHasAttackTarget ||
      !isUpToDate
    ) {
      return false;
    }

    if (distance2D(currentPos, serverTargetMove) <= 0.65) {
      return false;
    }

    if (
      this.lastCompletedTarget &&
      nowMs - this.lastCompletedAtMs <= COMPLETED_TARGET_SUPPRESS_MS &&
      distance2D(this.lastCompletedTarget, serverTargetMove) <= 0.15
    ) {
      return false;
    }

    return true;
  }

  public evaluateReconciliation(params: {
    currentPos: Vector2D;
    serverPos: Vector2D;
    isUpToDate: boolean;
    isMovingLocally: boolean;
    serverHasTargetMove: boolean;
    isDashing: boolean;
    pingMs: number;
    gameSpeedMultiplier: number;
    enableClientPrediction: boolean;
    nowMs?: number;
  }): ReconciliationAction {
    const {
      currentPos,
      serverPos,
      isUpToDate,
      isMovingLocally,
      serverHasTargetMove,
      isDashing,
      pingMs,
      gameSpeedMultiplier,
      enableClientPrediction,
      nowMs = performance.now(),
    } = params;

    if (isDashing) {
      return { type: 'none' };
    }

    const rawDrift = distance2D(currentPos, serverPos);
    const maxDrift = 6.0 * Math.max(1, gameSpeedMultiplier * 0.5);

    if (!enableClientPrediction) {
      return rawDrift > 0.01
        ? { type: 'hard_snap', x: serverPos.x, z: serverPos.z, drift: rawDrift }
        : { type: 'none' };
    }

    const oneWayMs = Math.min(250, Math.max(16, pingMs * 0.5 + 16));
    const histPos = isMovingLocally ? this.samplePositionAt(nowMs - oneWayMs, currentPos) : currentPos;
    const histDrift = isMovingLocally ? distance2D(histPos, serverPos) : rawDrift;

    if (rawDrift > maxDrift && (!isMovingLocally || histDrift > maxDrift)) {
      return { type: 'hard_snap', x: serverPos.x, z: serverPos.z, drift: rawDrift };
    }

    if (!isUpToDate) {
      return { type: 'none' };
    }

    if (!isMovingLocally && !serverHasTargetMove) {
      if (rawDrift > 0.05) {
        return {
          type: 'blend',
          dx: (serverPos.x - currentPos.x) * 0.25,
          dz: (serverPos.z - currentPos.z) * 0.25,
        };
      }
      return { type: 'none' };
    }

    // Gentle continuous reconciliation while moving when creep-block or path drift exceeds threshold
    if (isMovingLocally && histDrift > 1.2) {
      return {
        type: 'blend',
        dx: (serverPos.x - histPos.x) * 0.18,
        dz: (serverPos.z - histPos.z) * 0.18,
      };
    }

    return { type: 'none' };
  }
}
