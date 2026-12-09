import { describe, expect, it } from 'vitest';
import {
  AnimationGroupLike,
  EntityAnimationController,
} from '../src/game/animation/entity_animation_controller';
import { computeDashJumpWorldY, createDashMotionState, stepDashMotion } from '../src/game/animation/dash_jump_arc';
import { UNIT_MODEL_REGISTRY, UnitModelSpec } from '../src/game/animation/unit_model_registry';

class MockAnimationGroup implements AnimationGroupLike {
  public isPlaying = false;
  public speedRatio = 1;
  public weight = 0;
  public currentFrame = 0;
  public paused = false;
  public readonly from = 0;
  public readonly to: number;
  public readonly targetedAnimations: ReadonlyArray<{ animation?: { framePerSecond?: number } }>;

  constructor(
    public readonly name: string,
    durationSec = 1.0,
    fps = 60
  ) {
    this.to = durationSec * fps;
    this.targetedAnimations = [{ animation: { framePerSecond: fps } }];
  }

  public start(_loop?: boolean, speedRatio = 1, from = this.from): void {
    this.isPlaying = true;
    this.paused = false;
    this.speedRatio = speedRatio;
    this.currentFrame = from;
  }

  public stop(): void {
    this.isPlaying = false;
    this.paused = false;
  }

  public pause(): void {
    this.paused = true;
  }

  public goToFrame(frame: number): void {
    this.currentFrame = frame;
  }
}

function createKikichaClips(): Map<string, MockAnimationGroup> {
  const durations: Record<string, number> = {
    idle: 2.8,
    move: 0.833,
    attack: 1.133,
    death: 2.2,
    spawn: 0.667,
    cast_q: 1.333,
    cast_w: 1.467,
    cast_e: 1.0,
    cast_r: 1.9,
    recall: 5.967,
    emote_joke: 8.767,
    emote_taunt: 4.3,
    emote_dance: 15.267,
    emote_laugh: 3.8,
  };
  const map = new Map<string, MockAnimationGroup>();
  for (const [name, dur] of Object.entries(durations)) {
    map.set(name, new MockAnimationGroup(name, dur));
  }
  return map;
}

describe('EntityAnimationController', () => {
  const kikichaSpec: UnitModelSpec = UNIT_MODEL_REGISTRY['champion:kikicha']!;

  it('starts in idle and cross-fades cleanly between idle and move', () => {
    const ctrl = new EntityAnimationController();
    const clips = createKikichaClips();
    ctrl.registerEntity(1, { clipsByName: clips, spec: kikichaSpec });

    expect(ctrl.getActiveState(1)).toBe('idle');
    expect(clips.get('idle')?.weight).toBe(1);

    ctrl.setLocomotion(1, true, 1.15);
    expect(ctrl.getActiveState(1)).toBe('move');

    ctrl.step(0.05, 1);
    expect(clips.get('move')!.weight).toBeGreaterThan(0);
    expect(clips.get('idle')!.weight).toBeLessThan(1);

    ctrl.step(0.2, 1);
    expect(clips.get('move')?.weight).toBe(1);
    expect(clips.get('idle')?.isPlaying).toBe(false);
    expect(clips.get('idle')?.weight).toBe(0);
  });

  it('scales fast auto-attacks, ignores residual settling, and cancels on explicit orbwalk move', () => {
    const ctrl = new EntityAnimationController();
    const clips = createKikichaClips();
    ctrl.registerEntity(1, { clipsByName: clips, spec: kikichaSpec });

    ctrl.trigger(1, 'attack', { windupSec: 0.2, durationSec: 0.5 });
    expect(ctrl.getActiveState(1)).toBe('attack');
    ctrl.step(0.02, 1);
    expect(clips.get('attack')!.speedRatio).toBeGreaterThan(2.0);

    // Settling / reconciliation motion must not cancel the attack windup
    ctrl.setLocomotion(1, true, 1, false);
    expect(ctrl.getActiveState(1)).toBe('attack');

    // Explicit movement order cancels windup immediately for orbwalking
    ctrl.setLocomotion(1, true, 1, true);
    expect(ctrl.getActiveState(1)).toBe('move');
  });

  it('keeps cast_e playing while moving and returns to move when finished', () => {
    const ctrl = new EntityAnimationController();
    const clips = createKikichaClips();
    ctrl.registerEntity(1, { clipsByName: clips, spec: kikichaSpec });

    ctrl.setLocomotion(1, true, 1);
    ctrl.trigger(1, 'cast_e');
    expect(ctrl.getActiveState(1)).toBe('cast_e');

    ctrl.setLocomotion(1, true, 1);
    expect(ctrl.getActiveState(1)).toBe('cast_e');

    ctrl.step(1.05, 1);
    expect(ctrl.getActiveState(1)).toBe('move');
  });

  it('aligns cast_q and cast_w release timing with windupSec and allows post-cast recovery or move cancel', () => {
    const ctrl = new EntityAnimationController();
    const clips = createKikichaClips();
    ctrl.registerEntity(1, { clipsByName: clips, spec: kikichaSpec });

    ctrl.trigger(1, 'cast_q', { windupSec: 0.25 });
    expect(ctrl.getActiveState(1)).toBe('cast_q');
    ctrl.step(0.05, 1);
    expect(clips.get('cast_q')!.speedRatio).toBeCloseTo((1.333 * 0.35) / 0.25, 2);

    // Locked during cast time (allowActionInterrupt = false)
    ctrl.setLocomotion(1, true, 1, false);
    expect(ctrl.getActiveState(1)).toBe('cast_q');

    // Cast time finished -> post-cast move cancels trailing backswing cleanly
    ctrl.setLocomotion(1, true, 1, true);
    expect(ctrl.getActiveState(1)).toBe('move');

    // Idle post-cast finishes full clip smoothly
    ctrl.setLocomotion(1, false, 1, true);
    ctrl.step(0.3, 1);
    ctrl.trigger(1, 'cast_w', { windupSec: 0.25 });
    expect(ctrl.getActiveState(1)).toBe('cast_w');
    ctrl.step(0.05, 1);
    expect(clips.get('cast_w')!.speedRatio).toBeCloseTo((1.467 * 0.35) / 0.25, 2);

    ctrl.step(0.75, 1);
    expect(ctrl.getActiveState(1)).toBe('idle');
  });

  it('fits cast_r across dash duration, resists move interrupt mid-air, and ends immediately on impact', () => {
    const ctrl = new EntityAnimationController();
    const clips = createKikichaClips();
    ctrl.registerEntity(1, { clipsByName: clips, spec: kikichaSpec });

    ctrl.trigger(1, 'cast_r', { durationSec: 0.35 });
    expect(ctrl.getActiveState(1)).toBe('cast_r');
    ctrl.step(0.05, 1);
    expect(clips.get('cast_r')!.speedRatio).toBeCloseTo(1.9 / 0.35, 2);

    // Unstoppable jump dash cannot be cancelled by locomotion mid-flight
    ctrl.setLocomotion(1, true, 1.5, true);
    expect(ctrl.getActiveState(1)).toBe('cast_r');

    ctrl.endState(1, 'cast_r');
    expect(ctrl.getActiveState(1)).toBe('move');
  });

  it('computes parabolic dash jump arc grounded at takeoff/landing and peaking at mid-dash', () => {
    const dash = createDashMotionState({ x: 0, z: 0 }, { x: 18, z: 0 }, 50.4, null, 'cast_r');
    const yOffset = 1.575;

    const startY = computeDashJumpWorldY(dash, 0, 0, yOffset);
    const midY = computeDashJumpWorldY(dash, 9, 0, yOffset);
    const quarterY = computeDashJumpWorldY(dash, 4.5, 0, yOffset);
    const endY = computeDashJumpWorldY(dash, 18, 0, yOffset);

    expect(startY).toBeCloseTo(yOffset, 4);
    expect(endY).toBeCloseTo(yOffset, 4);
    expect(midY).toBeCloseTo(yOffset + 3.5, 4);
    expect(quarterY).toBeGreaterThan(startY);
    expect(quarterY).toBeLessThan(midY);

    const stepRes = stepDashMotion(dash, 0, 0, yOffset, 1, 0.1);
    expect(stepRes.arrived).toBe(false);
    expect(stepRes.x).toBeGreaterThan(0);
    expect(stepRes.y).toBeGreaterThan(yOffset);
    expect(dash.animTrigger).toBe('cast_r');
  });

  it('fits recall playback to channel duration and cancels cleanly when interrupted', () => {
    const ctrl = new EntityAnimationController();
    const clips = createKikichaClips();
    ctrl.registerEntity(1, { clipsByName: clips, spec: kikichaSpec });

    ctrl.syncRecall(1, { elapsed: 0, duration: 8.0 });
    expect(ctrl.getActiveState(1)).toBe('recall');
    ctrl.step(0.05, 1);
    expect(clips.get('recall')!.speedRatio).toBeCloseTo(5.967 / 8.0, 2);

    ctrl.syncRecall(1, undefined);
    expect(ctrl.getActiveState(1)).toBe('idle');
  });

  it('holds death final frame until respawn and handles emotes', () => {
    const ctrl = new EntityAnimationController();
    const clips = createKikichaClips();
    ctrl.registerEntity(1, { clipsByName: clips, spec: kikichaSpec });

    ctrl.trigger(1, 'emote_dance');
    expect(ctrl.getActiveState(1)).toBe('emote_dance');
    ctrl.step(16.0, 1);
    expect(ctrl.getActiveState(1)).toBe('emote_dance');

    ctrl.setDead(1, true);
    expect(ctrl.getActiveState(1)).toBe('death');
    ctrl.step(2.5, 1);

    const deathClip = clips.get('death')!;
    expect(deathClip.paused).toBe(true);
    expect(deathClip.currentFrame).toBe(deathClip.to);

    ctrl.trigger(1, 'spawn');
    expect(ctrl.getActiveState(1)).toBe('spawn');
    ctrl.step(0.7, 1);
    expect(ctrl.getActiveState(1)).toBe('idle');
  });

  it('supports Bramblehorn aggro, turn_in_place, attack_shockwave, and siege secondary weapon recoil', () => {
    const ctrl = new EntityAnimationController();
    const vilemawSpec = UNIT_MODEL_REGISTRY['monster:vilemaw'];
    expect(vilemawSpec).toBeDefined();

    const bossClips = new Map<string, MockAnimationGroup>([
      ['idle', new MockAnimationGroup('idle', 1.5)],
      ['run', new MockAnimationGroup('run', 1.0)],
      ['aggro', new MockAnimationGroup('aggro', 1.2)],
      ['turn_in_place', new MockAnimationGroup('turn_in_place', 0.4)],
      ['attack', new MockAnimationGroup('attack', 1.2)],
      ['attack_shockwave', new MockAnimationGroup('attack_shockwave', 1.4)],
      ['death', new MockAnimationGroup('death', 1.8)],
    ]);
    ctrl.registerEntity(2, { spec: vilemawSpec, clipsByName: bossClips });

    ctrl.trigger(2, 'aggro');
    expect(ctrl.getActiveState(2)).toBe('aggro');
    ctrl.trigger(2, 'turn_in_place');
    expect(ctrl.getActiveState(2)).toBe('turn_in_place');
    ctrl.trigger(2, 'attack_shockwave');
    expect(ctrl.getActiveState(2)).toBe('attack_shockwave');
    expect(bossClips.get('attack_shockwave')?.isPlaying).toBe(true);

    const siegeSpec = UNIT_MODEL_REGISTRY['minion:siege'];
    expect(siegeSpec.secondaryAttackClips).toEqual(['cannon_recoil']);
    const siegeClips = new Map<string, MockAnimationGroup>([
      ['idle', new MockAnimationGroup('idle', 1.0)],
      ['run', new MockAnimationGroup('run', 0.8)],
      ['attack', new MockAnimationGroup('attack', 0.9)],
      ['death', new MockAnimationGroup('death', 1.1)],
      ['cannon_recoil', new MockAnimationGroup('cannon_recoil', 0.45)],
    ]);
    ctrl.registerEntity(3, { spec: siegeSpec, clipsByName: siegeClips });
    ctrl.trigger(3, 'attack');
    expect(siegeClips.get('cannon_recoil')?.isPlaying).toBe(true);
    ctrl.trigger(3, 'death');
    expect(siegeClips.get('cannon_recoil')?.isPlaying).toBe(false);
  });

  it('applies minion clip speedRatio multipliers to idle, move, and attack playback', () => {
    const ctrl = new EntityAnimationController();
    const meleeSpec = UNIT_MODEL_REGISTRY['minion:melee']!;
    const meleeClips = new Map<string, MockAnimationGroup>([
      ['idle', new MockAnimationGroup('idle', 1.2)],
      ['move', new MockAnimationGroup('move', 1.0)],
      ['attack', new MockAnimationGroup('attack', 1.0)],
      ['death', new MockAnimationGroup('death', 1.2)],
    ]);

    ctrl.registerEntity(10, { spec: meleeSpec, clipsByName: meleeClips });
    expect(meleeClips.get('idle')!.speedRatio).toBeCloseTo(1.35, 2);

    ctrl.setLocomotion(10, true, 1.0);
    ctrl.step(0.02, 1);
    expect(meleeClips.get('move')!.speedRatio).toBeCloseTo(1.95, 2);

    // Even when attack cycle duration is slower than the raw clip, minion attacks keep >= 1.5x speed
    ctrl.trigger(10, 'attack', { durationSec: 1.5 });
    ctrl.step(0.02, 1);
    expect(meleeClips.get('attack')!.speedRatio).toBeCloseTo(1.5, 2);
  });

  it('switches Lily locomotion between move and move_hop via setLocomotionOverride', () => {
    const ctrl = new EntityAnimationController();
    const lilySpec = UNIT_MODEL_REGISTRY['champion:lily']!;
    const lilyClips = new Map<string, MockAnimationGroup>([
      ['idle', new MockAnimationGroup('idle', 2.0)],
      ['move', new MockAnimationGroup('move', 0.8)],
      ['move_hop', new MockAnimationGroup('move_hop', 0.65)],
      ['attack', new MockAnimationGroup('attack', 0.7)],
      ['death', new MockAnimationGroup('death', 1.2)],
    ]);

    ctrl.registerEntity(20, { spec: lilySpec, clipsByName: lilyClips });
    ctrl.setLocomotion(20, true, 1.0);
    expect(ctrl.getActiveState(20)).toBe('move');

    ctrl.setLocomotionOverride(20, 'move_hop');
    expect(ctrl.getActiveState(20)).toBe('move_hop');

    ctrl.setLocomotionOverride(20, undefined);
    expect(ctrl.getActiveState(20)).toBe('move');
  });
});
