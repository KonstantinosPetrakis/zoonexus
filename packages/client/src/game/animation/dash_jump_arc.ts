import { computeElevation, EntityAnimationTrigger, MapDefinition, Vector2D } from '@zoonexus/shared';

export interface DashMotionState {
  startPos: Vector2D;
  targetPos: Vector2D;
  speed: number;
  startElevation: number;
  endElevation: number;
  totalDist: number;
  animTrigger?: EntityAnimationTrigger;
}

export interface DashStepResult {
  arrived: boolean;
  x: number;
  y: number;
  z: number;
  yawRad?: number;
}

const MIN_ARC_DIST_METERS = 0.5;
const ARC_HEIGHT_PER_METER = 0.22;
const MIN_PEAK_HEIGHT_METERS = 0.45;
const MAX_PEAK_HEIGHT_METERS = 3.5;
const MIN_TOTAL_DASH_DIST_METERS = 0.05;
const MIN_YAW_DELTA_METERS = 0.05;
const DASH_ARRIVAL_STEP_MIN_METERS = 0.2;

/**
 * Computes facing yaw (radians around Y) from a 2D delta if non-trivial, else undefined.
 */
export function computeYawFromDelta(dx: number, dz: number): number | undefined {
  return Math.hypot(dx, dz) > MIN_YAW_DELTA_METERS ? Math.atan2(dx, dz) : undefined;
}

/**
 * Captures takeoff/landing positions and terrain elevations for a dash arc.
 */
export function createDashMotionState(
  startPos: Vector2D,
  targetPos: Vector2D,
  speed: number,
  mapData?: MapDefinition | null,
  animTrigger?: EntityAnimationTrigger
): DashMotionState {
  const totalDist = Math.hypot(targetPos.x - startPos.x, targetPos.z - startPos.z);
  const startElevation = mapData ? computeElevation(startPos.x, startPos.z, mapData) : 0;
  const endElevation = mapData ? computeElevation(targetPos.x, targetPos.z, mapData) : 0;
  return {
    startPos: { x: startPos.x, z: startPos.z },
    targetPos: { x: targetPos.x, z: targetPos.z },
    speed,
    startElevation,
    endElevation,
    totalDist,
    animTrigger,
  };
}

/**
 * Computes world-space mesh center Y along a parabolic jump trajectory:
 * grounded at start (t = 0), peaking at mid-dash (t = 0.5), and landing at impact (t = 1).
 */
export function computeDashJumpWorldY(
  dash: DashMotionState,
  currentX: number,
  currentZ: number,
  yOffset: number
): number {
  if (dash.totalDist <= MIN_TOTAL_DASH_DIST_METERS) {
    return dash.endElevation + yOffset;
  }
  const remaining = Math.hypot(dash.targetPos.x - currentX, dash.targetPos.z - currentZ);
  const progress = Math.max(0, Math.min(1, 1 - remaining / dash.totalDist));
  const peakHeight =
    dash.totalDist > MIN_ARC_DIST_METERS
      ? Math.min(MAX_PEAK_HEIGHT_METERS, Math.max(MIN_PEAK_HEIGHT_METERS, dash.totalDist * ARC_HEIGHT_PER_METER))
      : 0;
  const groundY = dash.startElevation + (dash.endElevation - dash.startElevation) * progress;
  const arcY = 4 * peakHeight * progress * (1 - progress);
  return groundY + arcY + yOffset;
}

/**
 * Advances a dashing entity one render frame and evaluates its parabolic jump elevation.
 */
export function stepDashMotion(
  dash: DashMotionState,
  currentX: number,
  currentZ: number,
  yOffset: number,
  gameSpeedMultiplier: number,
  dt: number
): DashStepResult {
  const dx = dash.targetPos.x - currentX;
  const dz = dash.targetPos.z - currentZ;
  const dist = Math.hypot(dx, dz);
  const step = dash.speed * gameSpeedMultiplier * dt;

  if (!Number.isFinite(dist) || dash.speed <= 0 || dist <= Math.max(DASH_ARRIVAL_STEP_MIN_METERS, step)) {
    return {
      arrived: true,
      x: dash.targetPos.x,
      y: dash.endElevation + yOffset,
      z: dash.targetPos.z,
      yawRad: computeYawFromDelta(dx, dz),
    };
  }

  const nextX = currentX + (dx / dist) * step;
  const nextZ = currentZ + (dz / dist) * step;
  return {
    arrived: false,
    x: nextX,
    y: computeDashJumpWorldY(dash, nextX, nextZ, yOffset),
    z: nextZ,
    yawRad: computeYawFromDelta(dx, dz),
  };
}
