import { describe, it, expect } from 'vitest';
import {
  createInitialAltar,
  stepAltar,
  HARVEST_VALLEY_ALTARS,
  getCaptureRate,
} from '../../src/altars';

describe('Altar State Machine & Capture Points', () => {
  it('calibrates capture rates to match specifications', () => {
    // 1 Champion: ~8-9s (8.5s)
    const time1 = 1 / getCaptureRate(1);
    expect(time1).toBeCloseTo(8.5, 2);

    // 2 Champions: ~5-6s (5.5s)
    const time2 = 1 / getCaptureRate(2);
    expect(time2).toBeCloseTo(5.5, 2);

    // 3 Champions: ~3-4s (3.5s)
    const time3 = 1 / getCaptureRate(3);
    expect(time3).toBeCloseTo(3.5, 2);
  });

  it('remains locked before 3:00 (180s) and unlocks at 180s', () => {
    const altar = createInitialAltar(HARVEST_VALLEY_ALTARS.altar_west!);
    expect(altar.state).toBe('LOCKED_PRE_MATCH');

    // Champion standing inside at 2:30 (150s)
    const step1 = stepAltar(
      altar,
      [{ id: 1, team: 'blue', isDead: false }],
      1.0,
      150
    );
    expect(altar.state).toBe('LOCKED_PRE_MATCH');
    expect(altar.captureProgress).toBe(0);
    expect(step1.unlockedEvent).toBeFalsy();

    // Reaching 3:00 (180s)
    const step2 = stepAltar(
      altar,
      [{ id: 1, team: 'blue', isDead: false }],
      1.0,
      180
    );
    expect(altar.state).toBe('CAPTURING');
    expect(altar.capturingTeam).toBe('blue');
    expect(altar.captureProgress).toBeGreaterThan(0);
  });

  it('captures with 1 champion in ~8.5 seconds and triggers 90s lockout', () => {
    const altar = createInitialAltar(HARVEST_VALLEY_ALTARS.altar_west!);
    // Unlock altar
    stepAltar(altar, [], 0, 180);
    expect(altar.state).toBe('UNLOCKED');

    // Step 8.0 seconds with 1 Blue champion
    const step8 = stepAltar(
      altar,
      [{ id: 1, team: 'blue', isDead: false }],
      8.0,
      188
    );
    expect(altar.state).toBe('CAPTURING');
    expect(altar.captureProgress).toBeCloseTo(8.0 / 8.5, 2);
    expect(step8.capturedEvent).toBeUndefined();

    // Step remaining 0.5 seconds -> Total 8.5s -> Capture!
    const stepCapture = stepAltar(
      altar,
      [{ id: 1, team: 'blue', isDead: false }],
      0.55,
      188.55
    );
    expect(altar.state).toBe('LOCKED_POST_CAPTURE');
    expect(altar.controllingTeam).toBe('blue');
    expect(altar.lockoutRemainingSec).toBe(90);
    expect(stepCapture.capturedEvent).toBeDefined();
    expect(stepCapture.capturedEvent?.capturedByTeam).toBe('blue');
    expect(stepCapture.capturedEvent?.contributingChampionIds).toEqual([1]);
  });

  it('pauses progress when champion presence is tied (1v1, 2v2)', () => {
    const altar = createInitialAltar(HARVEST_VALLEY_ALTARS.altar_west!);
    stepAltar(altar, [], 0, 180);

    // Blue captures for 4 seconds
    stepAltar(altar, [{ id: 1, team: 'blue', isDead: false }], 4.0, 184);
    const progressBeforeTied = altar.captureProgress;

    // Red champion enters: 1v1 tied
    stepAltar(
      altar,
      [
        { id: 1, team: 'blue', isDead: false },
        { id: 2, team: 'red', isDead: false },
      ],
      5.0,
      189
    );

    // Progress is paused!
    expect(altar.captureProgress).toBe(progressBeforeTied);
  });

  it('favors team with more champions in contested zone (2v1 = net 1 advantage)', () => {
    const altar = createInitialAltar(HARVEST_VALLEY_ALTARS.altar_west!);
    stepAltar(altar, [], 0, 180);

    // 2 Blue vs 1 Red = net advantage 1 Blue
    stepAltar(
      altar,
      [
        { id: 1, team: 'blue', isDead: false },
        { id: 2, team: 'blue', isDead: false },
        { id: 3, team: 'red', isDead: false },
      ],
      4.25,
      184.25
    );

    // Rate is 1/8.5, for 4.25s = 0.5 progress
    expect(altar.capturingTeam).toBe('blue');
    expect(altar.captureProgress).toBeCloseTo(0.5, 2);
  });

  it('ignores dead champions in presence calculation', () => {
    const altar = createInitialAltar(HARVEST_VALLEY_ALTARS.altar_west!);
    stepAltar(altar, [], 0, 180);

    // 1 alive Blue vs 1 dead Red
    stepAltar(
      altar,
      [
        { id: 1, team: 'blue', isDead: false },
        { id: 2, team: 'red', isDead: true },
      ],
      4.25,
      184.25
    );

    // Progress advances normally for Blue
    expect(altar.capturingTeam).toBe('blue');
    expect(altar.captureProgress).toBeCloseTo(0.5, 2);
  });

  it('unlocks after 90 seconds lockout expires', () => {
    const altar = createInitialAltar(HARVEST_VALLEY_ALTARS.altar_west!);
    stepAltar(altar, [], 0, 180);
    // Fully capture
    stepAltar(altar, [{ id: 1, team: 'blue', isDead: false }], 9.0, 189);
    expect(altar.state).toBe('LOCKED_POST_CAPTURE');
    expect(altar.lockoutRemainingSec).toBe(90);

    // Cannot contest while locked
    stepAltar(altar, [{ id: 2, team: 'red', isDead: false }], 50.0, 239);
    expect(altar.state).toBe('LOCKED_POST_CAPTURE');
    expect(altar.controllingTeam).toBe('blue');
    expect(altar.lockoutRemainingSec).toBe(40);

    // Lockout finishes
    const unlockStep = stepAltar(altar, [], 40.0, 279);
    expect(altar.state).toBe('UNLOCKED');
    expect(unlockStep.unlockedEvent).toBe(true);
  });

  it('neutralizes an enemy-controlled altar and recaptures it cleanly', () => {
    const altar = createInitialAltar(HARVEST_VALLEY_ALTARS.altar_west!);
    stepAltar(altar, [], 0, 180);
    stepAltar(altar, [{ id: 1, team: 'blue', isDead: false }], 9.0, 189);
    stepAltar(altar, [], 90.0, 279); // Lockout expires -> UNLOCKED, controllingTeam = 'blue', progress = 1.0

    // Red steps on Blue's altar for 4.25s -> progress drops to 0.5, capturingTeam = 'red'
    stepAltar(altar, [{ id: 2, team: 'red', isDead: false }], 4.25, 283.25);
    expect(altar.state).toBe('CAPTURING');
    expect(altar.controllingTeam).toBe('blue');
    expect(altar.capturingTeam).toBe('red');
    expect(altar.captureProgress).toBeCloseTo(0.5, 2);

    // Red steps off -> pauses in UNLOCKED state preserving partial progress
    stepAltar(altar, [], 0.5, 283.75);
    expect(altar.state).toBe('UNLOCKED');
    expect(altar.captureProgress).toBeCloseTo(0.5, 2);

    // Blue steps back on to restore control -> returns to UNLOCKED with capturingTeam = null at 1.0
    stepAltar(altar, [{ id: 1, team: 'blue', isDead: false }], 4.5, 288.25);
    expect(altar.controllingTeam).toBe('blue');
    expect(altar.captureProgress).toBe(1.0);
    expect(altar.state).toBe('UNLOCKED');
    expect(altar.capturingTeam).toBeNull();

    // Red returns for 9.0s -> neutralizes to 0 and advances past 0 toward Red capture
    stepAltar(altar, [{ id: 2, team: 'red', isDead: false }], 8.5, 296.75);
    expect(altar.controllingTeam).toBe('neutral');
    expect(altar.capturingTeam).toBe('red');

    // Red finishes capturing -> LOCKED_POST_CAPTURE for Red
    const captureStep = stepAltar(altar, [{ id: 2, team: 'red', isDead: false }], 8.6, 305.35);
    expect(altar.controllingTeam).toBe('red');
    expect(altar.state).toBe('LOCKED_POST_CAPTURE');
    expect(captureStep.capturedEvent?.capturedByTeam).toBe('red');
  });

  it('resets neutral capture progress back to 0% and restores controlled progress to 100% after abandonment', () => {
    // 1. Neutral altar abandoned mid-capture decays back to 0%
    const neutralAltar = createInitialAltar(HARVEST_VALLEY_ALTARS.altar_west!);
    stepAltar(neutralAltar, [], 0, 180);
    stepAltar(neutralAltar, [{ id: 1, team: 'blue', isDead: false }], 4.25, 184.25);
    expect(neutralAltar.captureProgress).toBeCloseTo(0.5, 2);
    expect(neutralAltar.capturingTeam).toBe('blue');

    // Brief 0.5s step-off stays within grace period
    stepAltar(neutralAltar, [], 0.5, 184.75);
    expect(neutralAltar.captureProgress).toBeCloseTo(0.5, 2);

    // Abandoned past grace + decay time -> resets cleanly to 0% with null capturingTeam
    stepAltar(neutralAltar, [], 2.0, 186.75);
    expect(neutralAltar.captureProgress).toBe(0);
    expect(neutralAltar.capturingTeam).toBeNull();
    expect(neutralAltar.state).toBe('UNLOCKED');

    // 2. Controlled altar abandoned mid-neutralization restores back to 100%
    const controlledAltar = createInitialAltar(HARVEST_VALLEY_ALTARS.altar_east!);
    stepAltar(controlledAltar, [], 0, 180);
    stepAltar(controlledAltar, [{ id: 1, team: 'blue', isDead: false }], 9.0, 189);
    stepAltar(controlledAltar, [], 90.0, 279);
    stepAltar(controlledAltar, [{ id: 2, team: 'red', isDead: false }], 4.25, 283.25);
    expect(controlledAltar.captureProgress).toBeCloseTo(0.5, 2);

    stepAltar(controlledAltar, [], 2.5, 285.75);
    expect(controlledAltar.controllingTeam).toBe('blue');
    expect(controlledAltar.captureProgress).toBe(1.0);
    expect(controlledAltar.capturingTeam).toBeNull();
    expect(controlledAltar.state).toBe('UNLOCKED');
  });
});
