import { describe, expect, it } from 'vitest';
import { PredictionReconciler } from '../src/game/prediction_reconciler';

describe('PredictionReconciler', () => {
  it('suppresses stale server targetMove right after local arrival', () => {
    const reconciler = new PredictionReconciler();
    reconciler.markTargetArrived({ x: 10, z: 5 }, 1000);

    const adoptSame = reconciler.shouldAdoptServerTargetMove({
      serverTargetMove: { x: 10, z: 5 },
      currentLocalTargetMove: null,
      currentPos: { x: 9.8, z: 5 },
      isUpToDate: true,
      isDead: false,
      isCharmed: false,
      nowMs: 1100,
    });
    expect(adoptSame).toBe(false);

    const adoptNew = reconciler.shouldAdoptServerTargetMove({
      serverTargetMove: { x: 20, z: 5 },
      currentLocalTargetMove: null,
      currentPos: { x: 9.8, z: 5 },
      isUpToDate: true,
      isDead: false,
      isCharmed: false,
      nowMs: 1100,
    });
    expect(adoptNew).toBe(true);

    expect(
      reconciler.shouldAdoptServerTargetMove({
        serverTargetMove: { x: 20, z: 5 },
        currentLocalTargetMove: null,
        currentPos: { x: 9.8, z: 5 },
        isUpToDate: true,
        isDead: false,
        isCharmed: false,
        isInStasis: true,
        nowMs: 1100,
      })
    ).toBe(false);

    expect(
      reconciler.shouldAdoptServerTargetMove({
        serverTargetMove: { x: 20, z: 5 },
        currentLocalTargetMove: null,
        currentPos: { x: 9.8, z: 5 },
        isUpToDate: true,
        isDead: false,
        isCharmed: false,
        isRooted: true,
        nowMs: 1100,
      })
    ).toBe(false);

    expect(
      reconciler.shouldAdoptServerTargetMove({
        serverTargetMove: { x: 20, z: 5 },
        currentLocalTargetMove: null,
        currentPos: { x: 9.8, z: 5 },
        isUpToDate: true,
        isDead: false,
        isCharmed: false,
        serverHasAttackTarget: true,
        nowMs: 1100,
      })
    ).toBe(false);
  });

  it('uses RTT historical position when evaluating moving drift and avoids false snap', () => {
    const reconciler = new PredictionReconciler();
    // Moving east at 6 m/s: at t=950ms x=10, at t=1000ms x=10.3
    reconciler.recordPosition(10.0, 0, 950);
    reconciler.recordPosition(10.3, 0, 1000);

    const action = reconciler.evaluateReconciliation({
      currentPos: { x: 10.3, z: 0 },
      serverPos: { x: 10.05, z: 0 },
      isUpToDate: true,
      isMovingLocally: true,
      serverHasTargetMove: true,
      isDashing: false,
      pingMs: 60,
      gameSpeedMultiplier: 1,
      enableClientPrediction: true,
      nowMs: 1000,
    });

    expect(action.type).toBe('none');
  });

  it('blends medium creep-block drift while moving and hard-snaps extreme desync', () => {
    const reconciler = new PredictionReconciler();
    reconciler.recordPosition(10, 0, 950);
    reconciler.recordPosition(10, 0, 1000);

    const medium = reconciler.evaluateReconciliation({
      currentPos: { x: 10, z: 0 },
      serverPos: { x: 12.5, z: 0 },
      isUpToDate: true,
      isMovingLocally: true,
      serverHasTargetMove: true,
      isDashing: false,
      pingMs: 20,
      gameSpeedMultiplier: 1,
      enableClientPrediction: true,
      nowMs: 1000,
    });
    expect(medium.type).toBe('blend');

    const extreme = reconciler.evaluateReconciliation({
      currentPos: { x: 10, z: 0 },
      serverPos: { x: 20, z: 0 },
      isUpToDate: true,
      isMovingLocally: true,
      serverHasTargetMove: true,
      isDashing: false,
      pingMs: 20,
      gameSpeedMultiplier: 1,
      enableClientPrediction: true,
      nowMs: 1000,
    });
    expect(extreme.type).toBe('hard_snap');
  });

  it('retains a full time-based history window at high FPS (750Hz) for cross-country RTT reconciliation', () => {
    const reconciler = new PredictionReconciler();
    // Simulate 750 FPS (~1.33ms/frame) over 300ms moving east at 6 m/s (0.006 m/ms)
    for (let f = 0; f <= 225; f++) {
      const tMs = 1000 + f * (300 / 225);
      const x = (tMs - 1000) * 0.006;
      reconciler.recordPosition(x, 0, tMs);
    }

    // At t=1300ms with 240ms RTT (oneWayMs = 136ms -> t=1164ms -> x=0.984m),
    // server reports ~0.98m while current client pos is 1.8m; should NOT drift-blend or snap.
    const action = reconciler.evaluateReconciliation({
      currentPos: { x: 1.8, z: 0 },
      serverPos: { x: 0.98, z: 0 },
      isUpToDate: true,
      isMovingLocally: true,
      serverHasTargetMove: true,
      isDashing: false,
      pingMs: 240,
      gameSpeedMultiplier: 1,
      enableClientPrediction: true,
      nowMs: 1300,
    });

    expect(action.type).toBe('none');
  });
});
