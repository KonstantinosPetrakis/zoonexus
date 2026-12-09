import { EntityAnimationTrigger } from '@zoonexus/shared';
import { UnitAnimState, UnitClipConfig, UnitModelSpec } from './unit_model_registry';

export interface AnimationGroupLike {
  name: string;
  from: number;
  to: number;
  isPlaying: boolean;
  speedRatio: number;
  weight: number;
  targetedAnimations?: ReadonlyArray<{ animation?: { framePerSecond?: number } }>;
  start(loop?: boolean, speedRatio?: number, from?: number, to?: number): void;
  stop(): void;
  pause(): void;
  goToFrame(frame: number): void;
}

export interface AnimatedEntityInput {
  clipsByName: ReadonlyMap<string, AnimationGroupLike>;
  spec: UnitModelSpec;
  isInitiallyDead?: boolean;
}

interface FadingClip {
  group: AnimationGroupLike;
  weight: number;
  fadeDurationSec: number;
}

interface ActiveClip {
  state: UnitAnimState;
  config: UnitClipConfig;
  group: AnimationGroupLike;
  baseSpeedRatio: number;
  durationSec: number;
  elapsedSec: number;
  weight: number;
  fadeInSec: number;
  heldFinalPose: boolean;
}

interface EntityAnimTrack {
  clipsByName: ReadonlyMap<string, AnimationGroupLike>;
  spec: UnitModelSpec;
  active: ActiveClip | null;
  fadingOut: FadingClip[];
  isMoving: boolean;
  locomotionOverride?: UnitAnimState;
  moveSpeedRatio: number;
  isDead: boolean;
  isRecalling: boolean;
  isCulled: boolean;
}

const DEFAULT_BLEND_SEC = 0.12;
const DEFAULT_FPS = 60;
const MIN_FRAME_SPAN = 0.001;
const MIN_FPS = 0.001;
const MIN_MOVE_SPEED_RATIO = 0.65;
const MAX_MOVE_SPEED_RATIO = 1.6;
const MIN_WINDUP_SPEED_RATIO = 0.6;
const MAX_WINDUP_SPEED_RATIO = 2.2;
const MIN_WINDUP_SEC = 0.05;
const DEFAULT_MIN_DURATION_SEC = 0.05;
const MIN_RECALL_DURATION_SEC = 0.5;
const RECALL_SEEK_THRESHOLD_SEC = 0.15;
const MAX_RECALL_SEEK_PROGRESS = 0.98;
const MIN_GAME_SPEED_SCALE = 0.1;
const FINAL_POSE_FRAME_EPSILON = 0.001;
const WEIGHT_EPSILON = 0.001;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getClipDurationSec(group: AnimationGroupLike): number {
  const fps = group.targetedAnimations?.[0]?.animation?.framePerSecond ?? DEFAULT_FPS;
  const frames = Math.max(MIN_FRAME_SPAN, group.to - group.from);
  return frames / Math.max(MIN_FPS, fps);
}

function resolveClip(
  track: EntityAnimTrack,
  state: UnitAnimState
): { config: UnitClipConfig; group: AnimationGroupLike } | null {
  const config = track.spec.clips[state];
  if (!config) return null;
  const group = track.clipsByName.get(config.clipName.toLowerCase());
  return group ? { config, group } : null;
}

function freezeGroupAtFinalPose(group: AnimationGroupLike): void {
  const holdFrom = Math.max(group.from, group.to - FINAL_POSE_FRAME_EPSILON);
  group.start(false, 0, holdFrom, group.to);
  group.goToFrame(group.to);
  group.pause();
  group.weight = 1;
}

function computeClipSpeedRatio(
  config: UnitClipConfig,
  rawDurationSec: number,
  options?: { durationSec?: number; windupSec?: number }
): number {
  const baseSpeed = config.speedRatio ?? 1;
  let speedRatio = baseSpeed;

  if (config.releaseFraction && options?.windupSec && options.windupSec > MIN_WINDUP_SEC) {
    const releaseClipTime = rawDurationSec * config.releaseFraction;
    return clamp(releaseClipTime / options.windupSec, MIN_WINDUP_SPEED_RATIO, MAX_WINDUP_SPEED_RATIO);
  }

  const minDurationSec = config.minDurationSec ?? DEFAULT_MIN_DURATION_SEC;
  if (config.durationMode && options?.durationSec && options.durationSec > minDurationSec) {
    if (config.durationMode === 'fit' || options.durationSec < rawDurationSec / baseSpeed) {
      speedRatio = rawDurationSec / options.durationSec;
      return config.maxSpeedRatio ? Math.min(config.maxSpeedRatio, speedRatio) : speedRatio;
    }
  } else if (config.fitDurationSec && config.fitDurationSec > MIN_WINDUP_SEC) {
    return rawDurationSec / config.fitDurationSec;
  }

  return speedRatio;
}

function stopSecondaryClips(track: EntityAnimTrack): void {
  if (!track.spec.secondaryAttackClips) return;
  for (const secName of track.spec.secondaryAttackClips) {
    const secGroup = track.clipsByName.get(secName.toLowerCase());
    if (secGroup) {
      secGroup.stop();
      secGroup.weight = 0;
    }
  }
}

function isActionState(state: UnitAnimState): boolean {
  return state !== 'idle' && state !== 'move' && state !== 'move_hop' && state !== 'death';
}

function resolveLocomotionMoveState(track: EntityAnimTrack): UnitAnimState {
  if (track.locomotionOverride && resolveClip(track, track.locomotionOverride)) {
    return track.locomotionOverride;
  }
  return 'move';
}

function isEmoteState(state: UnitAnimState): boolean {
  return (
    state === 'emote_joke' ||
    state === 'emote_taunt' ||
    state === 'emote_dance' ||
    state === 'emote_laugh'
  );
}

/**
 * Reusable priority-driven animation state machine and cross-fade mixer
 * shared across champions, minions, and jungle monsters.
 */
export class EntityAnimationController {
  private readonly tracks = new Map<number, EntityAnimTrack>();

  public registerEntity(entityId: number, input: AnimatedEntityInput): void {
    this.removeEntity(entityId);
    const track: EntityAnimTrack = {
      clipsByName: input.clipsByName,
      spec: input.spec,
      active: null,
      fadingOut: [],
      isMoving: false,
      moveSpeedRatio: 1,
      isDead: Boolean(input.isInitiallyDead),
      isRecalling: false,
      isCulled: false,
    };
    this.tracks.set(entityId, track);

    if (track.isDead) {
      this.enterDeath(track, true);
    } else {
      this.transitionTo(track, 'idle', track.spec.clips.idle?.speedRatio ?? 1);
    }
  }

  public removeEntity(entityId: number): void {
    const track = this.tracks.get(entityId);
    if (!track) return;
    stopSecondaryClips(track);
    track.active?.group.stop();
    for (const fading of track.fadingOut) {
      fading.group.stop();
    }
    this.tracks.delete(entityId);
  }

  public clear(): void {
    for (const id of Array.from(this.tracks.keys())) {
      this.removeEntity(id);
    }
  }

  public hasEntity(entityId: number): boolean {
    return this.tracks.has(entityId);
  }

  public getActiveState(entityId: number): UnitAnimState | null {
    return this.tracks.get(entityId)?.active?.state ?? null;
  }

  public setEntityCulled(entityId: number, culled: boolean): void {
    const track = this.tracks.get(entityId);
    if (!track || track.isCulled === culled) return;
    track.isCulled = culled;
    if (culled) {
      stopSecondaryClips(track);
      track.active?.group.pause();
      for (const fading of track.fadingOut) {
        fading.group.stop();
        fading.group.weight = 0;
      }
      track.fadingOut.length = 0;
      return;
    }
    if (track.active && !track.active.heldFinalPose) {
      const active = track.active;
      active.group.start(active.config.loop, active.baseSpeedRatio, active.group.from, active.group.to);
      active.group.weight = active.weight;
    }
  }

  public setDead(entityId: number, isDead: boolean): void {
    const track = this.tracks.get(entityId);
    if (!track || track.isDead === isDead) return;
    track.isDead = isDead;
    if (isDead) {
      track.isRecalling = false;
      this.enterDeath(track, false);
    } else {
      this.transitionToLocomotion(track);
    }
  }

  public setLocomotionOverride(entityId: number, state: UnitAnimState | undefined): void {
    const track = this.tracks.get(entityId);
    if (!track || track.locomotionOverride === state) return;
    track.locomotionOverride = state;
    if (!track.isDead && track.isMoving && (!track.active || !isActionState(track.active.state))) {
      this.transitionToLocomotion(track);
    }
  }

  public setLocomotion(
    entityId: number,
    isMoving: boolean,
    speedRatio = 1,
    allowActionInterrupt = true
  ): void {
    const track = this.tracks.get(entityId);
    if (!track) return;
    track.isMoving = isMoving;
    const moveState = resolveLocomotionMoveState(track);
    const moveClipScale = track.spec.clips[moveState]?.speedRatio ?? 1;
    track.moveSpeedRatio = clamp(speedRatio, MIN_MOVE_SPEED_RATIO, MAX_MOVE_SPEED_RATIO) * moveClipScale;
    if (track.isDead) return;

    const active = track.active;
    if (active && isActionState(active.state)) {
      if (isMoving && allowActionInterrupt && active.config.interruptibleByMove !== false) {
        track.isRecalling = false;
        this.transitionTo(track, moveState, track.moveSpeedRatio);
      }
      return;
    }

    const desired: UnitAnimState = isMoving ? moveState : 'idle';
    if (active?.state === desired) {
      if (desired === moveState) {
        active.baseSpeedRatio = track.moveSpeedRatio;
      }
      return;
    }
    this.transitionToLocomotion(track);
  }

  public syncRecall(entityId: number, recall: { elapsed: number; duration: number } | undefined): void {
    const track = this.tracks.get(entityId);
    if (!track || track.isDead) return;

    if (!recall) {
      if (!track.isRecalling) return;
      track.isRecalling = false;
      if (track.active?.state === 'recall') {
        this.transitionToLocomotion(track);
      }
      return;
    }

    if (track.isRecalling && track.active?.state === 'recall') return;
    track.isRecalling = true;
    const resolved = resolveClip(track, 'recall');
    if (!resolved) return;

    const clipDuration = getClipDurationSec(resolved.group);
    const targetDuration = Math.max(MIN_RECALL_DURATION_SEC, recall.duration);
    const speedRatio = clipDuration / targetDuration;
    this.transitionTo(track, 'recall', speedRatio);

    if (track.active?.state === 'recall' && recall.elapsed > RECALL_SEEK_THRESHOLD_SEC) {
      const progress = Math.min(MAX_RECALL_SEEK_PROGRESS, recall.elapsed / targetDuration);
      const frame = resolved.group.from + (resolved.group.to - resolved.group.from) * progress;
      resolved.group.goToFrame(frame);
      track.active.elapsedSec = recall.elapsed * speedRatio;
    }
  }

  public cancelEmote(entityId: number): void {
    const track = this.tracks.get(entityId);
    if (!track || track.isDead || !track.active) return;
    if (isEmoteState(track.active.state)) {
      this.transitionToLocomotion(track);
    }
  }

  public cancelAction(entityId: number): void {
    const track = this.tracks.get(entityId);
    if (!track || track.isDead || !track.active) return;
    if (isActionState(track.active.state)) {
      track.isRecalling = false;
      this.transitionToLocomotion(track);
    }
  }

  public endState(entityId: number, state: UnitAnimState): void {
    const track = this.tracks.get(entityId);
    if (!track || track.isDead || track.active?.state !== state) return;
    this.transitionToLocomotion(track);
  }

  public trigger(
    entityId: number,
    trigger: EntityAnimationTrigger,
    options?: { durationSec?: number; windupSec?: number }
  ): void {
    const track = this.tracks.get(entityId);
    if (!track) return;
    if (track.isDead && trigger !== 'spawn') return;

    const resolved = resolveClip(track, trigger);
    if (!resolved) return;

    if (trigger === 'spawn') {
      track.isDead = false;
      track.isRecalling = false;
    } else if (!resolved.config.preservesRecall) {
      track.isRecalling = false;
    }

    const rawDuration = getClipDurationSec(resolved.group);
    const speedRatio = computeClipSpeedRatio(resolved.config, rawDuration, options);
    this.transitionTo(track, trigger, speedRatio);

    if (trigger === 'attack' && track.spec.secondaryAttackClips) {
      for (const secName of track.spec.secondaryAttackClips) {
        const secGroup = track.clipsByName.get(secName.toLowerCase());
        if (secGroup) {
          secGroup.stop();
          secGroup.start(false, speedRatio, secGroup.from, secGroup.to);
          secGroup.weight = 1;
        }
      }
    }
  }

  public step(dt: number, gameSpeedMultiplier = 1): void {
    if (dt <= 0) return;
    const speedScale = Math.max(MIN_GAME_SPEED_SCALE, gameSpeedMultiplier);

    for (const track of this.tracks.values()) {
      if (track.isCulled) continue;
      this.stepFadingClips(track, dt);
      const active = track.active;
      if (!active) continue;

      if (active.weight < 1) {
        const stepIn = active.fadeInSec > 0 ? dt / active.fadeInSec : 1;
        active.weight = Math.min(1, active.weight + stepIn);
        active.group.weight = active.weight;
      }

      if (active.heldFinalPose) {
        if (active.group.speedRatio !== 0) {
          active.group.speedRatio = 0;
        }
        continue;
      }

      const effectiveSpeed = active.baseSpeedRatio * speedScale;
      if (Math.abs(active.group.speedRatio - effectiveSpeed) > 1e-4) {
        active.group.speedRatio = effectiveSpeed;
      }
      active.elapsedSec += dt * effectiveSpeed;

      if (!active.config.loop && (active.elapsedSec >= active.durationSec || !active.group.isPlaying)) {
        if (active.config.holdLastFrame) {
          active.heldFinalPose = true;
          freezeGroupAtFinalPose(active.group);
        } else {
          if (active.state === 'recall') {
            track.isRecalling = false;
          }
          this.transitionToLocomotion(track);
        }
      }
    }
  }

  private transitionToLocomotion(track: EntityAnimTrack): void {
    const desired: UnitAnimState = track.isMoving ? resolveLocomotionMoveState(track) : 'idle';
    const idleSpeed = track.spec.clips.idle?.speedRatio ?? 1;
    this.transitionTo(track, desired, track.isMoving ? track.moveSpeedRatio : idleSpeed);
  }

  private stepFadingClips(track: EntityAnimTrack, dt: number): void {
    for (let i = track.fadingOut.length - 1; i >= 0; i--) {
      const fading = track.fadingOut[i]!;
      const stepOut = fading.fadeDurationSec > 0 ? dt / fading.fadeDurationSec : 1;
      fading.weight = Math.max(0, fading.weight - stepOut);
      fading.group.weight = fading.weight;
      if (fading.weight <= WEIGHT_EPSILON) {
        fading.group.stop();
        fading.group.weight = 0;
        track.fadingOut.splice(i, 1);
      }
    }
  }

  private enterDeath(track: EntityAnimTrack, snapToFinalPose: boolean): void {
    stopSecondaryClips(track);
    const resolved = resolveClip(track, 'death');
    if (!resolved) {
      if (track.active) {
        track.active.group.stop();
        track.active = null;
      }
      return;
    }

    if (snapToFinalPose) {
      this.moveActiveToFadeOut(track, 0);
      freezeGroupAtFinalPose(resolved.group);
      const durationSec = getClipDurationSec(resolved.group);
      track.active = {
        state: 'death',
        config: resolved.config,
        group: resolved.group,
        baseSpeedRatio: 0,
        durationSec,
        elapsedSec: durationSec,
        weight: 1,
        fadeInSec: 0,
        heldFinalPose: true,
      };
      return;
    }

    this.transitionTo(track, 'death', resolved.config.speedRatio ?? 1);
  }

  private moveActiveToFadeOut(track: EntityAnimTrack, fadeDurationSec: number): void {
    const prev = track.active;
    if (!prev) return;
    track.active = null;

    if (fadeDurationSec <= 0 || prev.weight <= WEIGHT_EPSILON) {
      prev.group.stop();
      prev.group.weight = 0;
      return;
    }

    const existing = track.fadingOut.find((entry) => entry.group === prev.group);
    if (existing) {
      existing.weight = prev.weight;
      existing.fadeDurationSec = fadeDurationSec;
    } else {
      track.fadingOut.push({
        group: prev.group,
        weight: prev.weight,
        fadeDurationSec,
      });
    }
  }

  private transitionTo(track: EntityAnimTrack, nextState: UnitAnimState, speedRatio: number): void {
    const resolved = resolveClip(track, nextState);
    if (!resolved) {
      if (nextState !== 'idle') {
        this.transitionTo(track, 'idle', 1);
      }
      return;
    }

    const { config, group } = resolved;
    const blendSec = config.blendDurationSec ?? DEFAULT_BLEND_SEC;
    const sameGroup = track.active?.group === group;

    if (track.active && !sameGroup) {
      if (track.active.state === 'attack') {
        stopSecondaryClips(track);
      }
      this.moveActiveToFadeOut(track, blendSec);
    }

    const fadeIdx = track.fadingOut.findIndex((entry) => entry.group === group);
    const startWeight = fadeIdx >= 0 ? track.fadingOut[fadeIdx]!.weight : sameGroup ? 1 : 0;
    if (fadeIdx >= 0) {
      track.fadingOut.splice(fadeIdx, 1);
    }

    const rawDurationSec = getClipDurationSec(group);
    const durationSec = config.maxDurationSec
      ? Math.min(rawDurationSec, config.maxDurationSec * speedRatio)
      : rawDurationSec;
    const effectiveBlend = track.active === null && track.fadingOut.length === 0 ? 0 : blendSec;
    const initialWeight = effectiveBlend > 0 ? startWeight : 1;

    group.start(config.loop, speedRatio, group.from, group.to);
    group.weight = initialWeight;

    track.active = {
      state: nextState,
      config,
      group,
      baseSpeedRatio: speedRatio,
      durationSec,
      elapsedSec: 0,
      weight: initialWeight,
      fadeInSec: effectiveBlend,
      heldFinalPose: false,
    };
  }
}
