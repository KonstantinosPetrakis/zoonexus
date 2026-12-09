import { Axis, BlackAndWhitePostProcess, Camera, Mesh, Plane, Space, StandardMaterial, Vector3 } from '@babylonjs/core';
import { getChampion, getPassiveStatusDefinition } from '@zoonexus/content';
import {
  BLUE_NEXUS_TARGET,
  ChampionScoreboardKda,
  distance2D,
  EntityAnimationEvent,
  EntitySnapshot,
  EntityStats,
  EntityStatusEffects,
  getEntityWorldMetrics,
  hasStatusBadge,
  MapDefinition,
  mobaToMeters,
  ObjectiveDefinition,
  HARVEST_VALLEY_OBJECTIVES,
  RED_NEXUS_TARGET,
  VisionObserver,
} from '@zoonexus/shared';
import { CLIENT_SETTINGS } from '../config';
import { gameClient } from '../network/game_client';
import { AltarRenderer } from './altar_renderer';
import { computeYawFromDelta, createDashMotionState, stepDashMotion } from './animation/dash_jump_arc';
import { EntityAnimationController } from './animation/entity_animation_controller';
import { AttackRangeIndicator } from './attack_range_indicator';
import { EntityMeshFactory } from './entity_mesh_factory';
import { ENTITY_ANIM_CULL_DIST_SQ, EntityRenderState, resolveEntitySubType } from './entity_types';
import { HealthBarRenderer } from './health_bar_renderer';
import { CastHudState, HudSyncEmitter, LocalCombatHudState, ScoreboardChampionState } from './hud_sync';
import { MutableEngineRuntimeState } from './input_controller';
import { PredictionReconciler } from './prediction_reconciler';
import { ProjectileRenderer } from './projectile_renderer';
import { RecallRenderer } from './recall_renderer';
import { RelicRenderer } from './relic_renderer';
import { SpellVfxRenderer } from './spell_vfx_renderer';

const TELEPORT_SNAP_DIST_METERS = 4.0;
const TELEPORT_SNAP_SPEED_MPS = 75;
const MOVING_SPEED_THRESHOLD_MPS = 0.18;
const ANCHOR_INTERRUPT_DIST_METERS = 0.4;
const MOVE_STOP_GRACE_SEC = 0.08;
const RECENT_DASH_SUPPRESS_MS = 600;
const DASH_TARGET_MATCH_METERS = 0.35;
const SERVER_DASH_SNAP_TOLERANCE_METERS = 1.5;
const SERVER_DASH_ARRIVAL_DIST_METERS = 0.6;
const CAST_ELAPSED_DRIFT_RESYNC_SEC = 0.08;
// Bramblehorn spawns in the northern pit and should face South (-Z, out the entrance) when idle.
export const VILEMAW_IDLE_YAW_RAD = Math.PI;

/** Computes the idle facing yaw (radians around Y) for a jungle monster at `(x, z)`. */
export function computeMonsterIdleYaw(monsterType: string | undefined, x: number, z: number): number {
  if (monsterType === 'vilemaw') return VILEMAW_IDLE_YAW_RAD;
  const nexusTarget = x < 0 ? BLUE_NEXUS_TARGET : RED_NEXUS_TARGET;
  return Math.atan2(nexusTarget.x - x, nexusTarget.z - z);
}

export function isObjectiveTargetableSnapshot(
  snap: Pick<EntitySnapshot, 'entityType' | 'isDead' | 'untargetable' | 'isActive'>
): boolean {
  return snap.entityType === 'objective' && !snap.isDead && !snap.untargetable && (snap.isActive ?? true);
}

export function isSnapshotInspectable(snap: EntitySnapshot | null | undefined): snap is EntitySnapshot {
  if (
    !snap ||
    snap.entityType === 'altar' ||
    snap.entityType === 'relic' ||
    snap.entityType === 'projectile' ||
    snap.entityType === 'trap' ||
    snap.entityType === 'pickup'
  ) {
    return false;
  }
  if (snap.entityType === 'objective') {
    if (snap.isDead || snap.untargetable) return false;
    return !snap.isFogged || (snap.isActive ?? true);
  }
  return !snap.isFogged;
}

function buildObjectiveBaselineStats(def: ObjectiveDefinition): EntityStats {
  return {
    attackDamage: def.attackDamage,
    abilityPower: 0,
    armor: def.armor,
    magicResist: def.magicResist,
    moveSpeed: 0,
    attackSpeed: def.attackSpeed,
    attackRange: def.attackRange,
  };
}

/**
 * Resolves display-safe health and stats for fogged targetable objectives using
 * client-observed history (or public baseline stats before first sight) without
 * leaking hidden server updates across Fog of War.
 */
export function resolveObjectiveSnapshot(
  rawSnap: EntitySnapshot,
  entState?: EntityRenderState
): EntitySnapshot {
  if (rawSnap.entityType !== 'objective') return rawSnap;

  if (entState && rawSnap.isDead) {
    entState.lastKnownHealth = undefined;
    entState.lastKnownShield = undefined;
    return rawSnap;
  }

  if (!rawSnap.isFogged) {
    if (entState) {
      entState.lastKnownHealth = rawSnap.health ? { ...rawSnap.health } : undefined;
      entState.lastKnownShield = rawSnap.shield ? { ...rawSnap.shield } : undefined;
      entState.lastKnownStats = rawSnap.stats ? { ...rawSnap.stats } : undefined;
    }
    return rawSnap;
  }

  if (!isObjectiveTargetableSnapshot(rawSnap)) return rawSnap;

  const def = rawSnap.objectiveId ? HARVEST_VALLEY_OBJECTIVES[rawSnap.objectiveId] : undefined;
  const health =
    rawSnap.health ??
    (entState?.lastKnownHealth
      ? { ...entState.lastKnownHealth }
      : def
        ? { current: def.maxHealth, max: def.maxHealth }
        : undefined);
  const shield = rawSnap.shield ?? (entState?.lastKnownShield ? { ...entState.lastKnownShield } : undefined);
  const stats =
    rawSnap.stats ??
    (entState?.lastKnownStats
      ? { ...entState.lastKnownStats }
      : def
        ? buildObjectiveBaselineStats(def)
        : undefined);

  return { ...rawSnap, health, shield, stats };
}

export interface ClientVisionObserverScratch {
  staticPool: VisionObserver[];
  mobilePool: VisionObserver[];
  staticObservers: VisionObserver[];
  mobileObservers: VisionObserver[];
}

export function createClientVisionObserverScratch(): ClientVisionObserverScratch {
  return {
    staticPool: [],
    mobilePool: [],
    staticObservers: [],
    mobileObservers: [],
  };
}

export function collectClientVisionObservers(
  entities: ReadonlyMap<number, EntityRenderState>,
  localTeam: 'blue' | 'red',
  scratch?: ClientVisionObserverScratch
): {
  staticObservers: VisionObserver[];
  mobileObservers: VisionObserver[];
} {
  const staticObservers: VisionObserver[] = scratch ? scratch.staticObservers : [];
  const mobileObservers: VisionObserver[] = scratch ? scratch.mobileObservers : [];
  staticObservers.length = 0;
  mobileObservers.length = 0;
  let staticCount = 0;
  let mobileCount = 0;

  for (const state of entities.values()) {
    if (state.team !== localTeam || state.isDead) continue;
    if (
      state.entityType === 'projectile' ||
      state.entityType === 'altar' ||
      state.entityType === 'relic' ||
      state.entityType === 'monster' ||
      state.entityType === 'trap' ||
      state.entityType === 'pickup' ||
      state.isPracticeDummy
    ) {
      continue;
    }

    const category = state.entityType ?? 'champion';
    const subType = resolveEntitySubType(state);
    const metrics = getEntityWorldMetrics(category, subType);
    if (metrics.visionRadius <= 0 && metrics.trueSightRadius <= 0) continue;

    const pos = category === 'objective' ? state.targetPos : state.mesh.position;
    const trueSight = metrics.trueSightRadius > 0 ? metrics.trueSightRadius : undefined;
    if (category === 'objective') {
      let obs = scratch ? scratch.staticPool[staticCount] : undefined;
      if (!obs) {
        obs = { position: { x: pos.x, z: pos.z }, visionRadius: metrics.visionRadius, trueSightRadius: trueSight };
        if (scratch) scratch.staticPool.push(obs);
      } else {
        obs.position.x = pos.x;
        obs.position.z = pos.z;
        obs.visionRadius = metrics.visionRadius;
        obs.trueSightRadius = trueSight;
        obs.observerBushId = undefined;
      }
      staticObservers.push(obs);
      staticCount++;
    } else {
      let obs = scratch ? scratch.mobilePool[mobileCount] : undefined;
      if (!obs) {
        obs = { position: { x: pos.x, z: pos.z }, visionRadius: metrics.visionRadius, trueSightRadius: trueSight };
        if (scratch) scratch.mobilePool.push(obs);
      } else {
        obs.position.x = pos.x;
        obs.position.z = pos.z;
        obs.visionRadius = metrics.visionRadius;
        obs.trueSightRadius = trueSight;
        obs.observerBushId = undefined;
      }
      mobileObservers.push(obs);
      mobileCount++;
    }
  }
  return { staticObservers, mobileObservers };
}

export function bindObjectiveMeshes(
  entities: ReadonlyMap<number, EntityRenderState>,
  objectiveMeshes: ReadonlyMap<string, Mesh[]>
): void {
  for (const state of entities.values()) {
    if (state.entityType === 'objective' && state.objectiveId) {
      const realMeshes = objectiveMeshes.get(state.objectiveId);
      if (realMeshes && realMeshes.length > 0) {
        if (state.mesh.name.startsWith('objective_fallback_')) {
          state.mesh.dispose();
        }
        state.mesh = realMeshes[0]!;
        state.meshes = realMeshes;
        const isTargetable = !state.untargetable && (state.isActive ?? true) && !state.isDead;
        for (const m of realMeshes) {
          m.metadata = { isCombatTarget: isTargetable, entityId: state.id, objectiveId: state.objectiveId };
          m.isPickable = !state.isDead;
          m.setEnabled(!state.isDead);
        }
      }
    }
  }
}

function shortestAngleDiff(fromRad: number, toRad: number): number {
  let diff = (toRad - fromRad) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

const scratchVfxOffsets = { headY: 0, centerY: 0, groundY: 0 };
const SKINNED_FRUSTUM_MARGIN = -5.0;

function isPointOutsideFrustum(planes: readonly Plane[], x: number, y: number, z: number, margin: number): boolean {
  for (let i = 0; i < planes.length; i++) {
    const p = planes[i]!;
    if (p.normal.x * x + p.normal.y * y + p.normal.z * z + p.d < margin) {
      return true;
    }
  }
  return false;
}

function fillEntityVfxOffsets(
  state: EntityRenderState,
  defaultHeadY: number,
  defaultCenterY: number,
  defaultGroundY: number
): { headY: number; centerY: number; groundY: number } {
  const category = state.entityType ?? 'champion';
  if (category === 'champion') {
    scratchVfxOffsets.headY = defaultHeadY;
    scratchVfxOffsets.centerY = defaultCenterY;
    scratchVfxOffsets.groundY = defaultGroundY;
    return scratchVfxOffsets;
  }
  const subType = resolveEntitySubType(state);
  const metrics = getEntityWorldMetrics(category, subType);
  scratchVfxOffsets.headY = metrics.visualHeight * 0.55 + 0.25;
  scratchVfxOffsets.centerY = 0;
  scratchVfxOffsets.groundY = -metrics.visualHeight * 0.5;
  return scratchVfxOffsets;
}

export function stepEntityInterpolationAndAttachments(params: {
  entities: ReadonlyMap<number, EntityRenderState>;
  localEntityId: number | null;
  localHasMoveIntent?: boolean;
  localIsDashing?: boolean;
  localIsCasting?: boolean;
  gameSpeedMultiplier: number;
  dt: number;
  healthBarRenderer: HealthBarRenderer;
  spellVfxRenderer: SpellVfxRenderer;
  animationController?: EntityAnimationController;
  scratchHeadPos: Vector3;
  scratchCenterPos: Vector3;
  scratchGroundPos: Vector3;
  vfxHeadOffsetY: number;
  vfxCenterOffsetY: number;
  vfxGroundOffsetY: number;
  cameraFocusX?: number;
  cameraFocusZ?: number;
  frustumPlanes?: readonly Plane[] | null;
}): void {
  const {
    entities,
    localEntityId,
    localHasMoveIntent,
    localIsDashing,
    localIsCasting,
    gameSpeedMultiplier,
    dt,
    healthBarRenderer,
    spellVfxRenderer,
    animationController,
    scratchHeadPos,
    scratchCenterPos,
    scratchGroundPos,
    vfxHeadOffsetY,
    vfxCenterOffsetY,
    vfxGroundOffsetY,
    cameraFocusX,
    cameraFocusZ,
    frustumPlanes,
  } = params;

  const lerpFactor = Math.min(1, dt * CLIENT_SETTINGS.interpolationSpeed * Math.max(1, gameSpeedMultiplier * 0.5));
  for (const state of entities.values()) {
    if ((state.isLocal || (localEntityId !== null && state.id === localEntityId)) && CLIENT_SETTINGS.enableClientPrediction) {
      continue;
    }
    if (state.entityType === 'objective') continue;

    if (state.dash) {
      if (state.isDead) {
        state.dash = undefined;
      } else {
        const dash = state.dash;
        const subType = resolveEntitySubType(state);
        const metrics = getEntityWorldMetrics(state.entityType ?? 'champion', subType);
        const stepRes = stepDashMotion(
          dash,
          state.mesh.position.x,
          state.mesh.position.z,
          metrics.visualHeight / 2,
          gameSpeedMultiplier,
          dt
        );
        state.mesh.position.set(stepRes.x, stepRes.y, stepRes.z);
        if (stepRes.yawRad !== undefined) {
          state.mesh.rotation.y = stepRes.yawRad;
        }
        if (stepRes.arrived) {
          state.dash = undefined;
          animationController?.endState(state.id, dash.animTrigger ?? 'cast_r');
        }
        continue;
      }
    }

    const dx = state.targetPos.x - state.mesh.position.x;
    const dz = state.targetPos.z - state.mesh.position.z;

    if (CLIENT_SETTINGS.enableInterpolation) {
      state.mesh.position.x += dx * lerpFactor;
      state.mesh.position.y += (state.targetPos.y - state.mesh.position.y) * lerpFactor;
      state.mesh.position.z += dz * lerpFactor;
    } else {
      state.mesh.position.x = state.targetPos.x;
      state.mesh.position.y = state.targetPos.y;
      state.mesh.position.z = state.targetPos.z;
    }

    const yaw = computeYawFromDelta(dx, dz);
    if (yaw !== undefined) {
      state.mesh.rotation.y = yaw;
    } else if (!state.isDead && state.targetEntityId !== undefined) {
      const targetEnt = entities.get(state.targetEntityId);
      if (targetEnt) {
        const targetYaw = computeYawFromDelta(
          targetEnt.mesh.position.x - state.mesh.position.x,
          targetEnt.mesh.position.z - state.mesh.position.z
        );
        if (targetYaw !== undefined) {
          const deltaYaw = shortestAngleDiff(state.mesh.rotation.y, targetYaw);
          if (
            state.monsterType === 'vilemaw' &&
            Math.abs(deltaYaw) > 0.28 &&
            animationController?.getActiveState(state.id) === 'idle'
          ) {
            animationController.trigger(state.id, 'turn_in_place');
          }
          state.mesh.rotation.y += deltaYaw * Math.min(1, dt * 10);
        }
      }
    } else if (!state.isDead && state.entityType === 'monster') {
      const targetIdleYaw =
        state.idleYawRad ?? computeMonsterIdleYaw(state.monsterType, state.targetPos.x, state.targetPos.z);
      const deltaYaw = shortestAngleDiff(state.mesh.rotation.y, targetIdleYaw);
      if (Math.abs(deltaYaw) > 0.01) {
        if (
          state.monsterType === 'vilemaw' &&
          Math.abs(deltaYaw) > 0.28 &&
          animationController?.getActiveState(state.id) === 'idle'
        ) {
          animationController.trigger(state.id, 'turn_in_place');
        }
        state.mesh.rotation.y += deltaYaw * Math.min(1, dt * 10);
      }
    }
  }

  const hasCameraFocus = cameraFocusX !== undefined && cameraFocusZ !== undefined;
  const hasFrustum = Boolean(frustumPlanes && frustumPlanes.length >= 6);

  for (const state of entities.values()) {
    if (state.entityType === 'objective') continue;
    const pos = state.mesh.position;
    const isLocalEnt = state.isLocal || (localEntityId !== null && state.id === localEntityId);
    const farFromCamera =
      !isLocalEnt &&
      ((hasCameraFocus &&
        (pos.x - cameraFocusX) * (pos.x - cameraFocusX) + (pos.z - cameraFocusZ) * (pos.z - cameraFocusZ) >
          ENTITY_ANIM_CULL_DIST_SQ) ||
        (hasFrustum && isPointOutsideFrustum(frustumPlanes!, pos.x, pos.y, pos.z, SKINNED_FRUSTUM_MARGIN)));
    const animCulled = Boolean(state.isFogged || farFromCamera);

    // Disable skinned child meshes of fogged or off-screen monsters/non-local champions
    // so Babylon skips skeleton.prepare() for unseen jungle camps.
    if (
      !isLocalEnt &&
      state.meshes &&
      state.meshes.length > 0 &&
      (state.entityType === 'monster' || (state.entityType ?? 'champion') === 'champion')
    ) {
      if (Boolean(state.meshesCulled) !== animCulled) {
        state.meshesCulled = animCulled;
        const enableMeshes = !animCulled;
        for (let mIdx = 0; mIdx < state.meshes.length; mIdx++) {
          const m = state.meshes[mIdx]!;
          if (!m.isDisposed()) m.setEnabled(enableMeshes);
        }
      }
    }

    if (!state.isFogged && !farFromCamera) {
      healthBarRenderer.updatePosition(state.id, pos);
    }

    const prevPos = state.lastVisualPos;
    const stepMoved = prevPos && !animCulled ? Math.hypot(pos.x - prevPos.x, pos.z - prevPos.z) : 0;
    if (state.wheelNodes && stepMoved > 0.001 && !state.isDead) {
      for (const wheel of state.wheelNodes) {
        wheel.node.rotate(Axis.X, stepMoved / wheel.radiusMeters, Space.LOCAL);
      }
    }

    const isEntDashing = Boolean(state.dash) || (isLocalEnt && Boolean(localIsDashing));
    const showVfx = !state.isDead && !state.isFogged;
    const needVfxPosUpdate =
      Boolean(state.hadActiveStatusVfx) ||
      Boolean(state.isCurseclawActive) ||
      isEntDashing ||
      Boolean(state.hadDashTrail);
    if (needVfxPosUpdate && (!animCulled || isEntDashing || state.isCurseclawActive || state.hadDashTrail)) {
      const vfxOffsets = fillEntityVfxOffsets(state, vfxHeadOffsetY, vfxCenterOffsetY, vfxGroundOffsetY);
      scratchHeadPos.set(pos.x, pos.y + vfxOffsets.headY, pos.z);
      scratchCenterPos.set(pos.x, pos.y + vfxOffsets.centerY, pos.z);
      scratchGroundPos.set(pos.x, pos.y + vfxOffsets.groundY, pos.z);
      if (state.hadActiveStatusVfx) {
        spellVfxRenderer.updateAttachedPositions(
          state.id,
          scratchHeadPos,
          scratchCenterPos,
          scratchGroundPos,
          state.mesh.rotation.y
        );
      }
      if (state.isCurseclawActive || state.hadActiveStatusVfx) {
        spellVfxRenderer.updateCurseclawAuraForEntity(
          state.id,
          scratchGroundPos,
          Boolean(state.isCurseclawActive) && showVfx
        );
      }
      if (isEntDashing || state.hadDashTrail) {
        const dashActive = isEntDashing && showVfx;
        spellVfxRenderer.updateDashTrail(state.id, scratchCenterPos, dashActive);
        state.hadDashTrail = dashActive;
      }
    }

    if (animationController && animationController.hasEntity(state.id)) {
      animationController.setEntityCulled(state.id, animCulled);
      if (animCulled) {
        if (!prevPos) {
          state.lastVisualPos = { x: pos.x, z: pos.z };
        } else {
          prevPos.x = pos.x;
          prevPos.z = pos.z;
        }
        continue;
      }
      scratchLocomotionCtx.localEntityId = localEntityId;
      scratchLocomotionCtx.localHasMoveIntent = localHasMoveIntent;
      scratchLocomotionCtx.localIsDashing = localIsDashing;
      scratchLocomotionCtx.localIsCasting = localIsCasting;
      scratchLocomotionCtx.gameSpeedMultiplier = gameSpeedMultiplier;
      scratchLocomotionCtx.dt = dt;
      updateEntityLocomotionAnimation(state, animationController, scratchLocomotionCtx);
    }
  }
}

interface LocomotionAnimContext {
  localEntityId: number | null;
  localHasMoveIntent?: boolean;
  localIsDashing?: boolean;
  localIsCasting?: boolean;
  gameSpeedMultiplier: number;
  dt: number;
}

const scratchLocomotionCtx: LocomotionAnimContext = {
  localEntityId: null,
  gameSpeedMultiplier: 1,
  dt: 0,
};

function updateEntityLocomotionAnimation(
  state: EntityRenderState,
  animationController: EntityAnimationController,
  ctx: LocomotionAnimContext
): void {
  const {
    localEntityId,
    localHasMoveIntent,
    localIsDashing,
    localIsCasting,
    gameSpeedMultiplier,
    dt,
  } = ctx;
  const pos = state.mesh.position;
  const prev = state.lastVisualPos;
  let distMoved = 0;
  let speedMps = 0;
  if (prev && dt > 0) {
    distMoved = Math.hypot(pos.x - prev.x, pos.z - prev.z);
    speedMps = distMoved / dt;
  }
  if (!prev) {
    state.lastVisualPos = { x: pos.x, z: pos.z };
  } else {
    prev.x = pos.x;
    prev.z = pos.z;
  }

  const subType = resolveEntitySubType(state);
  const baseSpeed = getEntityWorldMetrics(state.entityType ?? 'champion', subType).moveSpeed;
  const isTeleportSnap = distMoved > TELEPORT_SNAP_DIST_METERS && speedMps > TELEPORT_SNAP_SPEED_MPS;
  const isLocalEnt = state.isLocal || (localEntityId !== null && state.id === localEntityId);
  const isDashing = Boolean(state.dash) || (isLocalEnt && Boolean(localIsDashing));
  const isCasting = Boolean(state.isCasting) || (isLocalEnt && Boolean(localIsCasting));
  const isMovingNow = !state.isDead && !isDashing && !isCasting && !isTeleportSnap && speedMps > MOVING_SPEED_THRESHOLD_MPS;

  const distFromAnchor = state.actionAnchorPos
    ? Math.hypot(pos.x - state.actionAnchorPos.x, pos.z - state.actionAnchorPos.z)
    : Infinity;
  const allowActionInterrupt = !isCasting && (
    isLocalEnt
      ? Boolean(localHasMoveIntent) || (Boolean(state.serverHasTargetMove) && distFromAnchor > ANCHOR_INTERRUPT_DIST_METERS)
      : Boolean(state.serverHasTargetMove) && distFromAnchor > ANCHOR_INTERRUPT_DIST_METERS
  );

  if (isMovingNow) {
    state.stopMoveGraceSec = MOVE_STOP_GRACE_SEC;
    animationController.setLocomotion(
      state.id,
      true,
      baseSpeed > 0 ? speedMps / (baseSpeed * Math.max(0.1, gameSpeedMultiplier)) : 1,
      allowActionInterrupt
    );
    return;
  }

  state.stopMoveGraceSec = Math.max(0, (state.stopMoveGraceSec ?? 0) - dt);
  if (state.stopMoveGraceSec <= 0) {
    animationController.setLocomotion(state.id, false, 1, allowActionInterrupt);
  }
}

export function processSnapshotAnimationEvents(
  events: readonly EntityAnimationEvent[] | undefined,
  entities: ReadonlyMap<number, EntityRenderState>,
  animationController: EntityAnimationController
): void {
  if (!events || events.length === 0) return;
  const nowMs = performance.now();
  for (const evt of events) {
    const ent = entities.get(evt.entityId);
    if (
      ent?.suppressedServerAnim &&
      ent.suppressedServerAnim.trigger === evt.trigger &&
      nowMs < ent.suppressedServerAnim.untilMs
    ) {
      ent.suppressedServerAnim = undefined;
      continue;
    }
    if (ent && !ent.isDead) {
      ent.actionAnchorPos = { x: ent.mesh.position.x, z: ent.mesh.position.z };
      if (evt.targetPos) {
        const yaw = computeYawFromDelta(
          evt.targetPos.x - ent.mesh.position.x,
          evt.targetPos.z - ent.mesh.position.z
        );
        if (yaw !== undefined) {
          ent.mesh.rotation.y = yaw;
        }
      }
    }
    animationController.trigger(evt.entityId, evt.trigger, {
      windupSec: evt.windupSec,
      durationSec: evt.durationSec,
    });
  }
}

function reconcileLocalDashSnapshot(params: {
  snapshot: EntitySnapshot;
  entState: EntityRenderState;
  state: MutableEngineRuntimeState;
  isUpToDate: boolean;
  heroYOffset: number;
  mapData: MapDefinition | null;
  setRightClickHeld: (held: boolean) => void;
  predictionReconciler: PredictionReconciler;
  animationController?: EntityAnimationController;
}): void {
  const {
    snapshot: s,
    entState,
    state,
    isUpToDate,
    heroYOffset,
    mapData,
    setRightClickHeld,
    predictionReconciler,
    animationController,
  } = params;
  const nowMs = performance.now();

  if (s.dash) {
    const currentPos = { x: entState.mesh.position.x, z: entState.mesh.position.z };
    const matchesRecentLocalDash = Boolean(
      state.recentLocalDash &&
        nowMs - state.recentLocalDash.completedAtMs <= RECENT_DASH_SUPPRESS_MS &&
        distance2D(state.recentLocalDash.targetPos, s.dash.targetPos) <= DASH_TARGET_MATCH_METERS
    );
    if (!state.localDash && !matchesRecentLocalDash && distance2D(currentPos, s.dash.targetPos) > DASH_TARGET_MATCH_METERS) {
      state.localDash = createDashMotionState(currentPos, s.dash.targetPos, s.dash.speed, mapData);
      state.localTargetMove = null;
      state.localPath = null;
      setRightClickHeld(false);
    }
    return;
  }

  if (state.recentLocalDash && (isUpToDate || nowMs - state.recentLocalDash.completedAtMs > RECENT_DASH_SUPPRESS_MS)) {
    state.recentLocalDash = null;
  }
  if (!state.localDash || !isUpToDate) return;

  const activeDash = state.localDash;
  const currentPos = { x: entState.mesh.position.x, z: entState.mesh.position.z };
  const distToServer = distance2D(currentPos, s.position);
  if (
    distToServer <= SERVER_DASH_SNAP_TOLERANCE_METERS ||
    distance2D(currentPos, activeDash.targetPos) <= SERVER_DASH_ARRIVAL_DIST_METERS
  ) {
    entState.mesh.position.x = s.position.x;
    entState.mesh.position.y = s.position.yVisual + heroYOffset;
    entState.mesh.position.z = s.position.z;
  }
  predictionReconciler.reset();
  state.localDash = null;
  animationController?.endState(s.id, activeDash.animTrigger ?? 'cast_r');
}

export interface SyncSnapshotRenderers {
  entityMeshFactory: EntityMeshFactory;
  animationController?: EntityAnimationController;
  projectileRenderer: ProjectileRenderer;
  recallRenderer: RecallRenderer;
  altarRenderer: AltarRenderer;
  relicRenderer: RelicRenderer;
  healthBarRenderer: HealthBarRenderer;
  spellVfxRenderer: SpellVfxRenderer;
  attackRangeIndicator: AttackRangeIndicator;
}

export interface SyncSnapshotState {
  entities: Map<number, EntityRenderState>;
  latestSnapshots: Map<number, EntitySnapshot>;
  objectiveMeshes: Map<string, Mesh[]>;
  scoreboardCache: Map<number, ScoreboardChampionState>;
  localTeam: 'blue' | 'red';
  heroYOffset: number;
  defaultMoveSpeed: number;
  vfxHeadOffsetY: number;
  vfxCenterOffsetY: number;
  vfxGroundOffsetY: number;
  runtime: MutableEngineRuntimeState;
  stasisGoldMat: StandardMaterial;
  camera: Camera;
  mapData: MapDefinition | null;
  predictionReconciler: PredictionReconciler;
  hudSync: HudSyncEmitter;
  scratchBarPos: Vector3;
  scratchHeadPos: Vector3;
  scratchCenterPos: Vector3;
  scratchGroundPos: Vector3;
}

export interface SyncSnapshotCallbacks {
  getDeathPostProcess: () => BlackAndWhitePostProcess | null;
  setDeathPostProcess: (pp: BlackAndWhitePostProcess | null) => void;
  setRightClickHeld: (held: boolean) => void;
  emitItemHudUpdate: () => void;
  cancelPendingCastTarget?: () => void;
  onVitalsUpdate: (
    health: { current: number; max: number },
    mana: { current: number; max: number },
    shield?: { current: number; max: number }
  ) => void;
  onProgressionUpdate?: (progression: { level: number; currentXP: number; targetXP: number; gold: number }) => void;
  onCombatStatsUpdate?: (stats: LocalCombatHudState) => void;
  onRecallUpdate?: (recall: { isRecalling: boolean; elapsed: number; duration: number } | null) => void;
  onCastUpdate?: (cast: CastHudState | null) => void;
  onSpellsUpdate?: (spells: NonNullable<EntitySnapshot['spells']>) => void;
  onStatusEffectsUpdate?: (status: EntityStatusEffects | null) => void;
  onInspectedUnitUpdate?: (unit: EntitySnapshot | null) => void;
  onScoreboardUpdate?: (champions: ScoreboardChampionState[]) => void;
}

export interface SyncSnapshotEntitiesParams {
  snapshotEntities: readonly EntitySnapshot[];
  scoreboardKda?: readonly ChampionScoreboardKda[];
  renderers: SyncSnapshotRenderers;
  state: SyncSnapshotState;
  callbacks: SyncSnapshotCallbacks;
}

function applyEntityMeshMetadata(
  mesh: Mesh,
  meshes: Mesh[] | undefined,
  s: EntitySnapshot,
  isNonCombatLandmark: boolean,
  isObjective: boolean
): void {
  if (isNonCombatLandmark) {
    const meta = mesh.metadata as { entityId?: number; altarId?: string } | null;
    if (meta && typeof meta === 'object') {
      meta.entityId = s.id;
      meta.altarId = s.altarId;
    } else {
      mesh.metadata = { entityId: s.id, altarId: s.altarId };
    }
    mesh.isPickable = false;
    return;
  }
  const isCombatTarget = isObjective
    ? !s.untargetable && (s.isActive ?? true) && !s.isDead
    : !s.untargetable && !s.isDead;
  const pickable = !s.isDead;
  if (meshes && meshes.length > 0) {
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i]!;
      const meta = m.metadata as { isCombatTarget?: boolean; entityId?: number; objectiveId?: string } | null;
      if (meta && typeof meta === 'object') {
        meta.isCombatTarget = isCombatTarget;
        meta.entityId = s.id;
        meta.objectiveId = s.objectiveId;
      } else {
        m.metadata = { isCombatTarget, entityId: s.id, objectiveId: s.objectiveId };
      }
      m.isPickable = pickable;
    }
    return;
  }
  const meta = mesh.metadata as { isCombatTarget?: boolean; entityId?: number; objectiveId?: string } | null;
  if (meta && typeof meta === 'object') {
    meta.isCombatTarget = isCombatTarget;
    meta.entityId = s.id;
    meta.objectiveId = s.objectiveId;
  } else {
    mesh.metadata = { isCombatTarget, entityId: s.id, objectiveId: s.objectiveId };
  }
  mesh.isPickable = pickable;
}

function syncLocalPlayerHudAndVfx(
  s: EntitySnapshot,
  entState: EntityRenderState,
  isCharmed: boolean,
  isInStasis: boolean,
  isRooted: boolean,
  renderers: SyncSnapshotRenderers,
  stateCtx: SyncSnapshotState,
  callbacks: SyncSnapshotCallbacks
): void {
  const { animationController, attackRangeIndicator } = renderers;
  const {
    heroYOffset,
    defaultMoveSpeed,
    runtime: state,
    camera,
    mapData,
    predictionReconciler,
    hudSync,
  } = stateCtx;
  const {
    getDeathPostProcess,
    setDeathPostProcess,
    setRightClickHeld,
    emitItemHudUpdate,
    cancelPendingCastTarget,
    onVitalsUpdate,
    onProgressionUpdate,
    onCombatStatsUpdate,
    onCastUpdate,
    onSpellsUpdate,
    onStatusEffectsUpdate,
  } = callbacks;

  if (s.isDead || isCharmed || isInStasis) {
    state.localTargetMove = null;
    state.localPath = null;
    state.localDash = null;
    state.localCast = null;
    setRightClickHeld(false);
    predictionReconciler.reset();
    if (state.isAttackMoveMode) {
      state.isAttackMoveMode = false;
      if (!state.isRfcRangeActive) attackRangeIndicator.hide();
    }
    if (state.pendingCastTarget !== null) {
      cancelPendingCastTarget?.();
    }
    if (s.isDead && !getDeathPostProcess()) {
      setDeathPostProcess(new BlackAndWhitePostProcess('death_bw', 1.0, camera));
    }
  } else {
    if (isRooted) {
      state.localTargetMove = null;
      state.localPath = null;
    }
    const deathPp = getDeathPostProcess();
    if (deathPp) {
      camera.detachPostProcess(deathPp);
      deathPp.dispose(camera);
      setDeathPostProcess(null);
    }
  }

  const isUpToDate = s.lastProcessedSeq === undefined || s.lastProcessedSeq >= state.lastSentSeq;
  reconcileLocalDashSnapshot({
    snapshot: s,
    entState,
    state,
    isUpToDate,
    heroYOffset,
    mapData,
    setRightClickHeld,
    predictionReconciler,
    animationController,
  });

  if (s.cast) {
    if (!state.localCast || state.localCast.slot !== s.cast.slot) {
      state.localCast = { ...s.cast };
    } else {
      state.localCast.duration = s.cast.duration;
      if (Math.abs(state.localCast.elapsed - s.cast.elapsed) > CAST_ELAPSED_DRIFT_RESYNC_SEC) {
        state.localCast.elapsed = s.cast.elapsed;
      }
    }
    state.localTargetMove = null;
    state.localPath = null;
  } else if (state.localCast && isUpToDate) {
    state.localCast = null;
  }
  hudSync.emitCast(state.localCast, onCastUpdate);

  const reconAction = predictionReconciler.evaluateReconciliation({
    currentPos: { x: entState.mesh.position.x, z: entState.mesh.position.z },
    serverPos: { x: s.position.x, z: s.position.z },
    isUpToDate,
    isMovingLocally: state.localTargetMove !== null,
    serverHasTargetMove: Boolean(s.targetMove),
    isDashing: state.localDash !== null || Boolean(s.dash),
    pingMs: gameClient.perfMonitor.getStats().pingMs,
    gameSpeedMultiplier: state.gameSpeedMultiplier,
    enableClientPrediction: CLIENT_SETTINGS.enableClientPrediction,
  });

  if (reconAction.type === 'hard_snap') {
    if (CLIENT_SETTINGS.enableClientPrediction) {
      console.warn(`[ZooNexus Movement] Teleport hard snap: drift=${reconAction.drift.toFixed(2)}m`);
    }
    state.localTargetMove = null;
    state.localPath = null;
    state.localDash = null;
    predictionReconciler.reset();
    entState.mesh.position.x = reconAction.x;
    entState.mesh.position.y = s.position.yVisual + heroYOffset;
    entState.mesh.position.z = reconAction.z;
  } else if (reconAction.type === 'blend') {
    entState.mesh.position.x += reconAction.dx;
    entState.mesh.position.z += reconAction.dz;
  }

  if (s.mana) state.localMana = s.mana;
  if (s.health) {
    hudSync.emitVitals(s.health, s.mana ?? { current: 420, max: 420 }, s.shield, onVitalsUpdate);
  }

  if (s.speed !== undefined && s.speed > 0) {
    state.localSpeed = s.speed;
  } else if (hasStatusBadge(s.statusEffects, 'ghosted')) {
    state.localSpeed = defaultMoveSpeed * 1.27;
  } else if (hasStatusBadge(s.statusEffects, 'slowed') && s.statusEffects?.slowPercent) {
    state.localSpeed = defaultMoveSpeed * Math.max(0.05, 1 - s.statusEffects.slowPercent);
  } else {
    state.localSpeed = defaultMoveSpeed;
  }

  if (s.level !== undefined) {
    hudSync.emitProgression(
      {
        level: s.level,
        currentXP: s.currentXP ?? 0,
        targetXP: s.targetXP ?? 280,
        gold: s.gold ?? 850,
      },
      onProgressionUpdate
    );
  }

  hudSync.emitCombatStats(
    {
      kills: s.kills ?? 0,
      deaths: s.deaths ?? 0,
      assists: s.assists ?? 0,
      minionKills: s.minionKills ?? 0,
      monsterKills: s.monsterKills ?? 0,
    },
    onCombatStatsUpdate
  );

  if (s.stats?.attackRange) {
    state.heroAttackRange = mobaToMeters(s.stats.attackRange);
  }
  const wantRfcRange = Boolean(s.hasFullRfcRange && !s.isDead);
  if (wantRfcRange) {
    state.isRfcRangeActive = true;
    if (!attackRangeIndicator.isVisible() || attackRangeIndicator.getRadius() !== state.heroAttackRange) {
      attackRangeIndicator.show(state.heroAttackRange, {
        x: entState.mesh.position.x,
        y: entState.mesh.position.y - heroYOffset,
        z: entState.mesh.position.z,
      });
    }
  } else if (state.isRfcRangeActive) {
    state.isRfcRangeActive = false;
    if (!state.isAttackMoveMode) attackRangeIndicator.hide();
  } else if (state.isAttackMoveMode && attackRangeIndicator.getRadius() !== state.heroAttackRange) {
    attackRangeIndicator.show(state.heroAttackRange, {
      x: entState.mesh.position.x,
      y: entState.mesh.position.y - heroYOffset,
      z: entState.mesh.position.z,
    });
  }

  state.localInventory = s.inventory ?? [];
  state.lastHudSyncSnap = s;
  emitItemHudUpdate();

  if (s.spells) {
    state.localSpells = s.spells;
    hudSync.emitSpells(s.spells, onSpellsUpdate);
  }
  hudSync.emitStatusEffects(s.statusEffects ?? null, onStatusEffectsUpdate);

  if (!state.localDash && !s.dash) {
    if (
      predictionReconciler.shouldAdoptServerTargetMove({
        serverTargetMove: s.targetMove,
        currentLocalTargetMove: state.localTargetMove,
        currentPos: { x: entState.mesh.position.x, z: entState.mesh.position.z },
        isUpToDate,
        isDead: Boolean(s.isDead),
        isCharmed,
        isInStasis,
        isRooted,
        serverHasAttackTarget: Boolean(s.targetEntityId),
      })
    ) {
      state.localTargetMove = s.targetMove!;
      state.localPath = null;
    } else if (!s.targetMove && state.localTargetMove && !s.targetEntityId && isUpToDate) {
      const distToDest = distance2D(
        { x: entState.mesh.position.x, z: entState.mesh.position.z },
        state.localTargetMove
      );
      if (distToDest <= 0.65) {
        predictionReconciler.markTargetArrived(state.localTargetMove);
        state.localTargetMove = null;
        state.localPath = null;
      }
    }
  }

  state.localCurseclawActive = Boolean(!s.isDead && hasStatusBadge(s.statusEffects, 'curseclaw'));
}

function syncSingleEntity(
  rawSnap: EntitySnapshot,
  activeIds: Set<number>,
  activeRecalls: Set<number>,
  renderers: SyncSnapshotRenderers,
  stateCtx: SyncSnapshotState,
  callbacks: SyncSnapshotCallbacks
): { isRecalling: boolean; elapsed: number; duration: number } | null {
  const {
    entityMeshFactory,
    animationController,
    recallRenderer,
    altarRenderer,
    relicRenderer,
    healthBarRenderer,
    spellVfxRenderer,
  } = renderers;
  const {
    entities,
    latestSnapshots,
    objectiveMeshes,
    localTeam,
    vfxHeadOffsetY,
    vfxCenterOffsetY,
    vfxGroundOffsetY,
    runtime: state,
    stasisGoldMat,
    mapData,
    scratchBarPos,
    scratchHeadPos,
    scratchCenterPos,
    scratchGroundPos,
  } = stateCtx;

  const s = resolveObjectiveSnapshot(rawSnap, entities.get(rawSnap.id));
  latestSnapshots.set(s.id, s);

  activeIds.add(s.id);
  const isLocal =
    state.localEntityId !== null
      ? s.id === state.localEntityId
      : (s.team === localTeam && s.entityType === 'champion');
  if (isLocal && state.localEntityId === null) {
    state.localEntityId = s.id;
  }

  let localRecallPayload: { isRecalling: boolean; elapsed: number; duration: number } | null = null;
  if (s.recall) {
    activeRecalls.add(s.id);
    const isEnemyRecall = !isLocal && s.team !== localTeam;
    recallRenderer.syncRecall(
      s.id,
      { x: s.position.x, yVisual: s.position.yVisual, z: s.position.z },
      s.recall.elapsed,
      s.recall.duration,
      s.team ?? 'blue',
      isLocal,
      isEnemyRecall
    );
    if (isLocal) {
      localRecallPayload = { isRecalling: true, elapsed: s.recall.elapsed, duration: s.recall.duration };
    }
  }

  let entState = entities.get(s.id);
  const isObjective = s.entityType === 'objective';
  const isMinion = s.entityType === 'minion';
  const isAltar = s.entityType === 'altar';
  const isRelic = s.entityType === 'relic';
  const isDeployable = s.entityType === 'trap' || s.entityType === 'pickup';
  const isNonCombatLandmark = isAltar || isRelic || isDeployable;
  const subType = resolveEntitySubType(s);
  const metrics = getEntityWorldMetrics(s.entityType ?? 'champion', subType);
  const yOffset = isDeployable ? 0.04 : metrics.visualHeight / 2;

  if (!entState) {
    const { mesh, meshes, modelInstance, pickupVisuals, disposeVisual } =
      entityMeshFactory.createMesh(s, objectiveMeshes, state.localEntityId);
    const isPickupOwner =
      s.entityType === 'pickup' &&
      s.ownerEntityId !== undefined &&
      state.localEntityId !== null &&
      s.ownerEntityId === state.localEntityId;

    if (!isObjective || !meshes) {
      mesh.position.x = s.position.x;
      mesh.position.y = s.position.yVisual + yOffset;
      mesh.position.z = s.position.z;
    }
    const idleYawRad =
      s.entityType === 'monster'
        ? computeMonsterIdleYaw(s.monsterType, s.position.x, s.position.z)
        : undefined;
    if (idleYawRad !== undefined) {
      mesh.rotation.y = idleYawRad;
    }
    applyEntityMeshMetadata(mesh, meshes, s, isNonCombatLandmark, isObjective);

    if (modelInstance && animationController) {
      animationController.registerEntity(s.id, {
        clipsByName: modelInstance.clipsByName,
        spec: modelInstance.spec,
        isInitiallyDead: Boolean(s.isDead),
      });
    }

    entState = {
      id: s.id,
      mesh,
      meshes,
      disposeVisual: modelInstance?.dispose ?? disposeVisual,
      muzzleNode: modelInstance?.muzzleNode,
      socketNodes: modelInstance?.socketNodes,
      wheelNodes: modelInstance?.wheelNodes,
      deployableKind: s.deployableKind,
      isArmed: s.isArmed,
      ownerEntityId: s.ownerEntityId,
      radius: s.radius,
      lastVisualPos: { x: s.position.x, z: s.position.z },
      serverHasTargetMove: Boolean(s.targetMove),
      isCasting: Boolean(s.cast),
      wasDead: Boolean(s.isDead),
      baseScaling: mesh.scaling.clone(),
      pickupVisuals,
      isPickupOwner,
      team: s.team ?? 'blue',
      targetPos: { x: s.position.x, y: s.position.yVisual + yOffset, z: s.position.z },
      isLocal,
      entityType: s.entityType,
      championId: s.championId,
      minionType: s.minionType,
      monsterType: s.monsterType,
      idleYawRad,
      isEmpowered: s.isEmpowered,
      targetEntityId: s.targetEntityId,
      objectiveId: s.objectiveId,
      altarId: s.altarId,
      altarState: s.altarState,
      altarProgress: s.altarProgress,
      altarCapturingTeam: s.altarCapturingTeam,
      controllingTeam: s.controllingTeam,
      relicState: s.relicState,
      relicRespawnSec: s.relicRespawnSec,
      isActive: s.isActive,
      isDead: s.isDead,
      isPracticeDummy: s.isPracticeDummy,
      untargetable: s.untargetable,
      lastKnownHealth: isObjective && !s.isFogged && s.health ? { ...s.health } : undefined,
      lastKnownShield: isObjective && !s.isFogged && s.shield ? { ...s.shield } : undefined,
      lastKnownStats: isObjective && !s.isFogged && s.stats ? { ...s.stats } : undefined,
    };
    entities.set(s.id, entState);
  } else {
    if (isMinion && Boolean(s.isEmpowered) !== Boolean(entState.isEmpowered)) {
      const prevPos = entState.mesh.position.clone();
      const prevRotY = entState.mesh.rotation.y;
      animationController?.removeEntity(s.id);
      entState.disposeVisual?.();
      entState.mesh.dispose();

      const rebuilt = entityMeshFactory.createMesh(s, objectiveMeshes);
      rebuilt.mesh.position.copyFrom(prevPos);
      rebuilt.mesh.rotation.y = prevRotY;
      applyEntityMeshMetadata(rebuilt.mesh, rebuilt.meshes, s, false, false);
      if (rebuilt.modelInstance && animationController) {
        animationController.registerEntity(s.id, {
          clipsByName: rebuilt.modelInstance.clipsByName,
          spec: rebuilt.modelInstance.spec,
          isInitiallyDead: Boolean(s.isDead),
        });
      }
      entState.mesh = rebuilt.mesh;
      entState.meshes = rebuilt.meshes;
      entState.disposeVisual = rebuilt.modelInstance?.dispose ?? rebuilt.disposeVisual;
      entState.muzzleNode = rebuilt.modelInstance?.muzzleNode;
      entState.socketNodes = rebuilt.modelInstance?.socketNodes;
      entState.wheelNodes = rebuilt.modelInstance?.wheelNodes;
      entState.baseScaling = rebuilt.mesh.scaling.clone();
    }

    entState.isLocal = isLocal;
    entState.isActive = s.isActive;
    entState.isDead = s.isDead;
    entState.isPracticeDummy = s.isPracticeDummy;
    entState.untargetable = s.untargetable;
    entState.isEmpowered = s.isEmpowered;
    entState.targetEntityId = s.targetEntityId;
    entState.championId = s.championId ?? entState.championId;
    entState.deployableKind = s.deployableKind;
    entState.isArmed = s.isArmed;
    entState.ownerEntityId = s.ownerEntityId;
    entState.radius = s.radius;
    entState.altarState = s.altarState;
    entState.altarProgress = s.altarProgress;
    entState.altarCapturingTeam = s.altarCapturingTeam;
    entState.controllingTeam = s.controllingTeam;
    entState.relicState = s.relicState;
    entState.relicRespawnSec = s.relicRespawnSec;
    entState.statusEffects = s.statusEffects;
    if (!s.dash || s.isDead) {
      entState.dash = undefined;
    } else if (!entState.dash || distance2D(entState.dash.targetPos, s.dash.targetPos) > 0.05) {
      entState.dash = createDashMotionState(
        { x: entState.mesh.position.x, z: entState.mesh.position.z },
        s.dash.targetPos,
        s.dash.speed,
        mapData
      );
    }
    entState.serverHasTargetMove = Boolean(s.targetMove);
    entState.isCasting = Boolean(s.cast);
    const metaKey = (s.isDead ? 1 : 0) | (s.untargetable ? 2 : 0) | ((s.isActive ?? true) ? 4 : 0);
    if (entState.lastMetaKey !== metaKey) {
      entState.lastMetaKey = metaKey;
      applyEntityMeshMetadata(entState.mesh, entState.meshes, s, isNonCombatLandmark, isObjective);
    }
    if (!isObjective) {
      entState.targetPos.x = s.position.x;
      entState.targetPos.y = s.position.yVisual + yOffset;
      entState.targetPos.z = s.position.z;
    }
  }

  if (isObjective) {
    const enabled = !s.isDead;
    if (entState.meshes && entState.meshes.length > 0) {
      for (let i = 0; i < entState.meshes.length; i++) {
        entState.meshes[i]!.setEnabled(enabled);
      }
    } else {
      entState.mesh.setEnabled(enabled);
    }
  }

  if (isAltar) {
    altarRenderer.syncAltar(s, state.latestGameTimeSeconds);
  } else if (isRelic) {
    relicRenderer.syncRelic(s, state.latestGameTimeSeconds);
  }

  if (s.entityType === 'pickup') {
    const t = state.latestGameTimeSeconds;
    const isPickupOwner =
      s.ownerEntityId !== undefined &&
      state.localEntityId !== null &&
      s.ownerEntityId === state.localEntityId;
    if (entState.isPickupOwner !== isPickupOwner) {
      entState.isPickupOwner = isPickupOwner;
      entState.pickupVisuals?.setOwnerHighlight(isPickupOwner);
    }
    if (entState.pickupVisuals) {
      const { carrotPivot, ownerArrowRoot } = entState.pickupVisuals;
      carrotPivot.rotation.y = t * 1.55;
      const baseScale = isPickupOwner ? 1.15 : 0.95;
      const pulse = baseScale * (1 + Math.sin(t * 4.2 + s.id) * 0.09);
      carrotPivot.scaling.set(pulse, pulse, pulse);
      carrotPivot.position.y = 0.42 + Math.sin(t * 3.2 + s.id) * 0.1;
      if (ownerArrowRoot) {
        ownerArrowRoot.position.y = 1.65 + Math.sin(t * 4.5 + s.id) * 0.16;
        ownerArrowRoot.rotation.y = t * 1.1;
      }
    }
  } else if (s.entityType === 'trap') {
    const trapVis = s.isArmed ? 0.16 : 0.38;
    entState.mesh.visibility = trapVis;
  }

  if (animationController && animationController.hasEntity(s.id)) {
    const isDeadNow = Boolean(s.isDead);
    if (entState.wasDead !== isDeadNow) {
      entState.wasDead = isDeadNow;
      animationController.setDead(s.id, isDeadNow);
    }
    animationController.setLocomotionOverride(
      s.id,
      hasStatusBadge(s.statusEffects, 'carrot_feast') ? 'move_hop' : undefined
    );
    animationController.syncRecall(s.id, s.recall);
    if (hasStatusBadge(s.statusEffects, 'charmed') || hasStatusBadge(s.statusEffects, 'stasis')) {
      animationController.cancelEmote(s.id);
    }
  }

  entState.isFogged = s.isFogged;
  if ((s.entityType ?? 'champion') === 'champion') {
    const isHiddenInBush =
      !s.isDead && Boolean(s.statusEffects?.isInBush && !s.statusEffects?.isRevealedInBush);
    const visibility = isHiddenInBush ? 0.52 : 1.0;
    if (entState.meshes && entState.meshes.length > 0) {
      for (const m of entState.meshes) {
        m.visibility = visibility;
      }
    } else {
      entState.mesh.visibility = visibility;
    }

    const baseScale = entState.baseScaling ?? Vector3.OneReadOnly;
    const mScale = s.modelScale ?? 1;
    entState.mesh.scaling.set(baseScale.x * mScale, baseScale.y * mScale, baseScale.z * mScale);

    const wantStasisGold = Boolean(!s.isDead && hasStatusBadge(s.statusEffects, 'stasis'));
    if (wantStasisGold !== Boolean(entState.isGoldStasis)) {
      entState.isGoldStasis = wantStasisGold;
      const targetMeshes =
        entState.meshes && entState.meshes.length > 0 ? entState.meshes : [entState.mesh];
      if (wantStasisGold) {
        entState.meshBaseMaterials ??= new Map();
        for (const m of targetMeshes) {
          entState.meshBaseMaterials.set(m, m.material);
          m.material = stasisGoldMat;
        }
      } else if (entState.meshBaseMaterials) {
        for (const m of targetMeshes) {
          const orig = entState.meshBaseMaterials.get(m);
          if (orig !== undefined) m.material = orig;
        }
      }
    }
  }

  const showStatusVfx = !s.isFogged && !s.isDead;
  const baseVfxPos = isObjective ? entState.targetPos : entState.mesh.position;
  const hasShield = Boolean(s.shield && s.shield.current > 0);
  const hasAnyPotentialStatus = Boolean(s.statusEffects) || hasShield || Boolean(s.activeElixir);
  const isCharmed = hasAnyPotentialStatus && hasStatusBadge(s.statusEffects, 'charmed');
  const isInStasis = hasAnyPotentialStatus && hasStatusBadge(s.statusEffects, 'stasis');
  const isRooted =
    hasAnyPotentialStatus &&
    (hasStatusBadge(s.statusEffects, 'rooted') || hasStatusBadge(s.statusEffects, 'stunned'));

  if (s.health && (!s.isFogged || isObjectiveTargetableSnapshot(s)) && !s.untargetable) {
    scratchBarPos.set(baseVfxPos.x, baseVfxPos.y, baseVfxPos.z);
    const isEnemy = !isLocal && s.team !== localTeam;
    const isKillable = isMinion && isEnemy && s.health.current <= 52;
    const resolvedEntityType = s.entityType ?? 'champion';
    const champDisplayName =
      resolvedEntityType === 'champion'
        ? s.isPracticeDummy
          ? 'Target Dummy'
          : (s.playerName || (s.championId ? (getChampion(s.championId)?.name ?? s.championId) : undefined))
        : undefined;
    healthBarRenderer.updateBar({
      entityId: s.id,
      position: scratchBarPos,
      health: s.health,
      mana: s.mana,
      level: s.level,
      team: s.team ?? 'blue',
      entityType: resolvedEntityType,
      isLocal,
      isEnemy,
      isActive: s.isActive ?? true,
      isDead: s.isDead ?? false,
      isKillable,
      subType,
      shield: s.shield,
      isPracticeDummy: Boolean(s.isPracticeDummy),
      displayName: champDisplayName,
    });
  } else if (s.isFogged) {
    healthBarRenderer.setBarVisible(s.id, false);
  }

  if ((showStatusVfx && hasAnyPotentialStatus) || entState.hadActiveStatusVfx) {
    const vfxOffsets = fillEntityVfxOffsets(entState, vfxHeadOffsetY, vfxCenterOffsetY, vfxGroundOffsetY);
    scratchHeadPos.set(baseVfxPos.x, baseVfxPos.y + vfxOffsets.headY, baseVfxPos.z);
    scratchCenterPos.set(baseVfxPos.x, baseVfxPos.y + vfxOffsets.centerY, baseVfxPos.z);
    scratchGroundPos.set(baseVfxPos.x, baseVfxPos.y + vfxOffsets.groundY, baseVfxPos.z);

    const charmOn = showStatusVfx && isCharmed;
    const igniteOn = showStatusVfx && hasStatusBadge(s.statusEffects, 'ignited');
    const barrierOn = showStatusVfx && hasShield;
    const exhaustOn = showStatusVfx && hasStatusBadge(s.statusEffects, 'exhausted');
    const ghostOn = showStatusVfx && hasStatusBadge(s.statusEffects, 'ghosted');
    const stasisOn = showStatusVfx && isInStasis;
    const curseclawOn = showStatusVfx && hasStatusBadge(s.statusEffects, 'curseclaw');

    spellVfxRenderer.updateCharmHeart(s.id, scratchHeadPos, charmOn);
    spellVfxRenderer.updateIgnite(s.id, scratchHeadPos, igniteOn);
    spellVfxRenderer.updateBarrier(s.id, scratchCenterPos, barrierOn);
    spellVfxRenderer.updateExhaust(s.id, scratchCenterPos, exhaustOn);
    spellVfxRenderer.updateGhost(s.id, scratchGroundPos, ghostOn);
    spellVfxRenderer.updateStasis(s.id, scratchGroundPos, scratchCenterPos, stasisOn);
    entState.isCurseclawActive = curseclawOn;
    spellVfxRenderer.updateCurseclawAuraForEntity(s.id, scratchGroundPos, curseclawOn);

    let hasAuraOn = false;
    if (showStatusVfx) {
      scratchExtraAuraKeys.length = 0;
      if (s.statusEffects?.activeBadges) {
        for (let i = 0; i < s.statusEffects.activeBadges.length; i++) {
          const auraKey = getPassiveStatusDefinition(s.statusEffects.activeBadges[i]!.id)?.auraKey;
          if (auraKey) scratchExtraAuraKeys.push(auraKey);
        }
      }
      const hasSpellShield = hasStatusBadge(s.statusEffects, 'spell_shield');
      scratchAuraOpts.activePotionItemId = s.statusEffects?.activePotion?.itemId;
      scratchAuraOpts.activeElixirItemId = s.activeElixir?.itemId;
      scratchAuraOpts.hasSpellShield = hasSpellShield;
      scratchAuraOpts.extraAuraKeys = scratchExtraAuraKeys.length > 0 ? scratchExtraAuraKeys : undefined;
      hasAuraOn = Boolean(
        scratchAuraOpts.activePotionItemId ||
          scratchAuraOpts.activeElixirItemId ||
          hasSpellShield ||
          scratchExtraAuraKeys.length > 0
      );
      spellVfxRenderer.updateItemAndStatusAuras(s.id, scratchGroundPos, scratchCenterPos, scratchAuraOpts);
    } else {
      spellVfxRenderer.updateItemAndStatusAuras(s.id, scratchGroundPos, scratchCenterPos);
    }
    entState.hadActiveStatusVfx =
      charmOn || igniteOn || barrierOn || exhaustOn || ghostOn || stasisOn || curseclawOn || hasAuraOn;
  } else {
    entState.isCurseclawActive = false;
  }

  if (isLocal && entState) {
    syncLocalPlayerHudAndVfx(s, entState, isCharmed, isInStasis, isRooted, renderers, stateCtx, callbacks);
  }

  return localRecallPayload;
}

function rebuildScoreboardCache(
  snapshotEntities: readonly EntitySnapshot[],
  scoreboardKda: readonly ChampionScoreboardKda[] | undefined,
  stateCtx: SyncSnapshotState,
  onScoreboardUpdate: ((champions: ScoreboardChampionState[]) => void) | undefined
): void {
  if (!onScoreboardUpdate) return;
  const { scoreboardCache, localTeam, runtime: state, hudSync } = stateCtx;

  for (const cached of scoreboardCache.values()) {
    cached.isVisible = false;
    if (cached.team !== localTeam) {
      cached.respawnRemainingSec = undefined;
    }
  }
  for (const s of snapshotEntities) {
    if ((s.entityType ?? 'champion') !== 'champion' || !s.championId || s.isPracticeDummy) continue;
    const champTeam: 'blue' | 'red' = s.team === 'red' ? 'red' : 'blue';
    const isLocal =
      state.localEntityId !== null ? s.id === state.localEntityId : champTeam === localTeam;
    const isAlly = champTeam === localTeam;
    scoreboardCache.set(s.id, {
      entityId: s.id,
      playerId: s.playerId,
      playerName: s.playerName,
      championId: s.championId,
      team: champTeam,
      isLocalPlayer: isLocal,
      level: s.level ?? 1,
      isDead: Boolean(s.isDead),
      respawnRemainingSec: s.respawnTimerRemainingMs
        ? Math.ceil(s.respawnTimerRemainingMs / 1000)
        : undefined,
      isVisible: true,
      kills: s.kills ?? 0,
      deaths: s.deaths ?? 0,
      assists: s.assists ?? 0,
      minionKills: s.minionKills ?? 0,
      monsterKills: s.monsterKills ?? 0,
      inventory: s.inventory ?? [],
      activeElixir: s.activeElixir ?? null,
      summonerSpells: s.spells?.summonerSpells,
      spellD: isAlly ? s.spells?.D : undefined,
      spellF: isAlly ? s.spells?.F : undefined,
      summonerCooldownReduction: isAlly ? (s.stats?.summonerCooldownReduction ?? 0) : 0,
    });
  }
  if (scoreboardKda) {
    for (const kda of scoreboardKda) {
      const existing = scoreboardCache.get(kda.entityId);
      if (existing) {
        existing.kills = kda.kills;
        existing.deaths = kda.deaths;
        existing.assists = kda.assists;
      } else {
        scoreboardCache.set(kda.entityId, {
          entityId: kda.entityId,
          playerId: kda.playerId,
          championId: kda.championId,
          team: kda.team,
          isLocalPlayer:
            state.localEntityId !== null
              ? kda.entityId === state.localEntityId
              : kda.team === localTeam,
          level: 1,
          isDead: false,
          isVisible: false,
          kills: kda.kills,
          deaths: kda.deaths,
          assists: kda.assists,
          minionKills: 0,
          monsterKills: 0,
          inventory: [],
          activeElixir: null,
        });
      }
    }
  }
  const scoreboardList = Array.from(scoreboardCache.values()).sort((a, b) => {
    if (a.team !== b.team) return a.team === 'blue' ? -1 : 1;
    if (a.isLocalPlayer !== b.isLocalPlayer) return a.isLocalPlayer ? -1 : 1;
    return a.entityId - b.entityId;
  });
  hudSync.emitScoreboard(scoreboardList, onScoreboardUpdate);
}

function pruneRemovedEntities(activeIds: Set<number>, renderers: SyncSnapshotRenderers, entities: Map<number, EntityRenderState>): void {
  const { animationController, healthBarRenderer, spellVfxRenderer } = renderers;
  for (const [id, entState] of entities.entries()) {
    if (!activeIds.has(id)) {
      animationController?.removeEntity(id);
      entState.disposeVisual?.();
      healthBarRenderer.removeBar(id);
      spellVfxRenderer.removeCharmHeart(id);
      spellVfxRenderer.removeEntity(id);
      if (entState.entityType !== 'objective') {
        entState.mesh.dispose();
      }
      entities.delete(id);
    }
  }
}

const scratchActiveIds = new Set<number>();
const scratchActiveProjectiles = new Set<number>();
const scratchActiveRecalls = new Set<number>();
const scratchExtraAuraKeys: string[] = [];
const scratchAuraOpts: {
  activePotionItemId?: string;
  activeElixirItemId?: string;
  hasSpellShield?: boolean;
  extraAuraKeys?: string[];
} = {};
const scratchProjPos = { x: 0, y: 0, z: 0 };

export function syncSnapshotEntities(params: SyncSnapshotEntitiesParams): void {
  const { snapshotEntities, scoreboardKda, renderers, state: stateCtx, callbacks } = params;
  const { projectileRenderer, recallRenderer, altarRenderer, relicRenderer } = renderers;
  const { entities, latestSnapshots, runtime: state, hudSync } = stateCtx;
  const { onRecallUpdate, onInspectedUnitUpdate, onScoreboardUpdate } = callbacks;

  latestSnapshots.clear();

  scratchActiveIds.clear();
  scratchActiveProjectiles.clear();
  scratchActiveRecalls.clear();
  let localRecallPayload: { isRecalling: boolean; elapsed: number; duration: number } | null = null;

  for (let i = 0; i < snapshotEntities.length; i++) {
    const rawSnap = snapshotEntities[i]!;
    if (rawSnap.entityType === 'projectile') {
      latestSnapshots.set(rawSnap.id, rawSnap);
      scratchActiveProjectiles.add(rawSnap.id);
      scratchProjPos.x = rawSnap.position.x;
      scratchProjPos.y = rawSnap.position.yVisual;
      scratchProjPos.z = rawSnap.position.z;
      projectileRenderer.updateProjectile(
        rawSnap.id,
        scratchProjPos,
        rawSnap.team,
        {
          spellId: rawSnap.spellId,
          sourceEntityId: rawSnap.sourceEntityId,
          sourceChampionId: rawSnap.sourceChampionId,
          minionType: rawSnap.minionType,
          monsterType: rawSnap.monsterType,
          isEmpowered: rawSnap.isEmpowered,
          targetEntityId: rawSnap.targetEntityId,
          direction: rawSnap.direction,
          entities,
        }
      );
      continue;
    }

    const recallPayload = syncSingleEntity(
      rawSnap,
      scratchActiveIds,
      scratchActiveRecalls,
      renderers,
      stateCtx,
      callbacks
    );
    if (recallPayload) localRecallPayload = recallPayload;
  }

  projectileRenderer.syncActiveProjectiles(scratchActiveProjectiles, entities);
  recallRenderer.syncActiveRecalls(scratchActiveRecalls);
  altarRenderer.pruneMissing(scratchActiveIds);
  relicRenderer.pruneMissing(scratchActiveIds);
  hudSync.emitRecall(localRecallPayload, onRecallUpdate);

  rebuildScoreboardCache(snapshotEntities, scoreboardKda, stateCtx, onScoreboardUpdate);

  if (state.inspectedEntityId !== null) {
    const inspectedSnap = latestSnapshots.get(state.inspectedEntityId) ?? null;
    if (!isSnapshotInspectable(inspectedSnap)) {
      state.inspectedEntityId = null;
      hudSync.emitInspectedUnit(null, onInspectedUnitUpdate);
    } else {
      hudSync.emitInspectedUnit(inspectedSnap, onInspectedUnitUpdate);
    }
  }

  pruneRemovedEntities(scratchActiveIds, renderers, entities);
}
