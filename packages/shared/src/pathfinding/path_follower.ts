import { Vector2D, distance2D } from '../math/vector2d';
import { MapDefinition } from '../map/types';
import { stepTowardsWithCollisions } from '../movement/movement2d';

export interface PathStepResult {
  nextPos: Vector2D;
  remainingPath: Vector2D[];
  arrived: boolean;
  facingAngleRad: number;
}

export function stepPath(
  current: Vector2D,
  path: Vector2D[],
  speed: number,
  dt: number,
  radius: number,
  map: MapDefinition
): PathStepResult {
  if (path.length === 0) {
    return {
      nextPos: current,
      remainingPath: [],
      arrived: true,
      facingAngleRad: 0,
    };
  }

  let remaining = [...path];
  let target = remaining[0]!;

  const getTolerance = (isFinal: boolean): number =>
    isFinal ? 0.3 : Math.max(0.9, radius * 1.5);

  // Advance past intermediate waypoints if already reached or passed
  while (remaining.length > 1) {
    target = remaining[0]!;
    const dist = distance2D(current, target);
    if (dist <= getTolerance(false)) {
      remaining.shift();
      continue;
    }

    // Directional plane overshoot: check if unit has already progressed past target towards nextTarget
    const nextTarget = remaining[1]!;
    const dxSegment = nextTarget.x - target.x;
    const dzSegment = nextTarget.z - target.z;
    const dotPassed = (current.x - target.x) * dxSegment + (current.z - target.z) * dzSegment;
    if (dotPassed > 0) {
      remaining.shift();
      continue;
    }

    break;
  }

  target = remaining[0]!;
  const isFinalWaypoint = remaining.length === 1;
  const tol = getTolerance(isFinalWaypoint);
  const distToTarget = distance2D(current, target);

  if (isFinalWaypoint && distToTarget <= tol) {
    return {
      nextPos: target,
      remainingPath: [],
      arrived: true,
      facingAngleRad: 0,
    };
  }

  const step = stepTowardsWithCollisions(current, target, speed, dt, radius, map);
  const stepDistRemaining = distance2D(step.nextPos, target);

  // If intermediate waypoint was reached on this step, advance
  if (remaining.length > 1) {
    const reachedIntermediate = stepDistRemaining <= getTolerance(false);
    const nextTarget = remaining[1]!;
    const dxSeg = nextTarget.x - target.x;
    const dzSeg = nextTarget.z - target.z;
    const dotPassed = (step.nextPos.x - target.x) * dxSeg + (step.nextPos.z - target.z) * dzSeg;

    if (reachedIntermediate || dotPassed > 0) {
      remaining.shift();
      return {
        nextPos: step.nextPos,
        remainingPath: remaining,
        arrived: false,
        facingAngleRad: step.facingAngleRad,
      };
    }
  }

  const arrivedFinal = remaining.length <= 1 && (stepDistRemaining <= 0.3 || step.arrived);
  return {
    nextPos: step.nextPos,
    remainingPath: arrivedFinal ? [] : remaining,
    arrived: arrivedFinal,
    facingAngleRad: step.facingAngleRad,
  };
}
