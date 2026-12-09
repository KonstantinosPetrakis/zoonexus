import { Vector2D } from '../math/vector2d';
import { Lane } from '../combat/types';
import { NavGrid } from '../pathfinding/nav_grid';

// Base Spawns & Nexuses
export const BLUE_SPAWN_TOP: Vector2D = { x: -125.38, z: 3.92 };
export const BLUE_SPAWN_BOT: Vector2D = { x: -124.41, z: -11.45 };
export const RED_NEXUS_TARGET: Vector2D = { x: 126.92, z: -9.39 };

export const RED_SPAWN_TOP: Vector2D = { x: 125.99, z: 1.61 };
export const RED_SPAWN_BOT: Vector2D = { x: 126.92, z: -9.39 };
export const BLUE_NEXUS_TARGET: Vector2D = { x: -125.38, z: 3.92 };

// Symmetrical Hand-Crafted Polylines
export const BOT_LANE_POLYLINE: Vector2D[] = [
  { x: -124.41, z: -11.45 },
  { x: -137.36, z: -68 },
  { x: -115.6, z: -79.15 },
  { x: -73.47, z: -67.43 },
  { x: -63.84, z: -74.79 },
  { x: 0.44, z: -62.06 },
  { x: 70.04, z: -75.3 },
  { x: 85.12, z: -68.29 },
  { x: 93.08, z: -79.67 },
  { x: 137.49, z: -66.6 },
  { x: 126.92, z: -9.39 },
];

export const TOP_LANE_POLYLINE: Vector2D[] = [
  { x: -125.38, z: 3.92 },
  { x: -124.86, z: 54.94 },
  { x: -108.45, z: 61.61 },
  { x: -85.31, z: 59.1 },
  { x: -80.95, z: 49.45 },
  { x: -68.03, z: 49.74 },
  { x: -39.9, z: 33.43 },
  { x: -12.87, z: 23.39 },
  { x: -1.08, z: 23.21 },
  { x: 21.36, z: 26.09 },
  { x: 70.95, z: 52.45 },
  { x: 81.08, z: 50.68 },
  { x: 86.69, z: 57.94 },
  { x: 123.55, z: 54.15 },
  { x: 125.99, z: 1.61 },
];

export const STATIC_LANE_PATHS: LanePathsCollection = {
  top: {
    blue: [...TOP_LANE_POLYLINE],
    red: [...TOP_LANE_POLYLINE].reverse(),
  },
  bot: {
    blue: [...BOT_LANE_POLYLINE],
    red: [...BOT_LANE_POLYLINE].reverse(),
  },
};

export interface LanePathsCollection {
  top: {
    blue: Vector2D[];
    red: Vector2D[];
  };
  bot: {
    blue: Vector2D[];
    red: Vector2D[];
  };
}

let cachedLanePaths: LanePathsCollection | null = null;

export function setCachedLanePaths(paths: LanePathsCollection): void {
  cachedLanePaths = paths;
}

export function getCachedLanePaths(): LanePathsCollection | null {
  return cachedLanePaths;
}

/**
 * Checks if a given position is in the blacklisted territory (e.g. jungle or opposite lane) for a lane.
 */
export function isCellBlacklistedForLane(pos: Vector2D, lane: Lane): boolean {
  if (lane === 'top') {
    if (pos.x < -105 || pos.x > 105) {
      return pos.z < -10;
    }
    return pos.z < 10;
  } else {
    if (pos.x < -105 || pos.x > 105) {
      return pos.z > 10;
    }
    return pos.z > -50;
  }
}

/**
 * Creates a directional transition validator for A*:
 * - Moving from lane (non-blacklisted) to jungle (blacklisted) is forbidden.
 * - Moving from jungle to jungle is allowed (for navigation out).
 * - Moving from jungle to lane is allowed (escaping to lane centerline).
 */
export function createLaneTransitionValidator(lane: Lane): (from: Vector2D, to: Vector2D) => boolean {
  return (from: Vector2D, to: Vector2D): boolean => {
    const fromBlacklisted = isCellBlacklistedForLane(from, lane);
    const toBlacklisted = isCellBlacklistedForLane(to, lane);
    if (!fromBlacklisted && toBlacklisted) {
      return false;
    }
    return true;
  };
}

/**
 * Returns the symmetrical lane centerlines using the high-precision lane polylines.
 */
export function generateLaneCenterlines(_navGrid?: NavGrid): LanePathsCollection {
  setCachedLanePaths(STATIC_LANE_PATHS);
  return STATIC_LANE_PATHS;
}

export function getLanePath(lane: Lane, team: 'blue' | 'red'): Vector2D[] {
  const paths = cachedLanePaths ?? STATIC_LANE_PATHS;
  return paths[lane][team];
}

/**
 * Finds the nearest polyline segment to a given position and projects the point onto the segment.
 */
export function findNearestPolylineSegment(
  pos: Vector2D,
  polyline: Vector2D[]
): { segmentIndex: number; projectedPoint: Vector2D; distance: number } {
  if (polyline.length === 0) {
    return { segmentIndex: 0, projectedPoint: pos, distance: 0 };
  }
  if (polyline.length === 1) {
    const pt = polyline[0]!;
    const dist = Math.hypot(pos.x - pt.x, pos.z - pt.z);
    return { segmentIndex: 0, projectedPoint: pt, distance: dist };
  }

  let bestSeg = 0;
  let bestDistSq = Infinity;
  let bestProj: Vector2D = polyline[0]!;

  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i]!;
    const b = polyline[i + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segLenSq = dx * dx + dz * dz;

    let t = 0;
    if (segLenSq > 1e-6) {
      t = Math.max(0, Math.min(1, ((pos.x - a.x) * dx + (pos.z - a.z) * dz) / segLenSq));
    }
    const projX = a.x + t * dx;
    const projZ = a.z + t * dz;
    const distSq = (pos.x - projX) ** 2 + (pos.z - projZ) ** 2;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestSeg = i;
      bestProj = { x: projX, z: projZ };
    }
  }

  return {
    segmentIndex: bestSeg,
    projectedPoint: bestProj,
    distance: Math.sqrt(bestDistSq),
  };
}

/**
 * Finds the index of the nearest waypoint in the path.
 */
export function getNearestWaypointIndex(currentPos: Vector2D, path: Vector2D[]): number {
  if (path.length === 0) return 0;

  let bestIndex = 0;
  let bestDistSq = Infinity;

  for (let i = 0; i < path.length; i++) {
    const pt = path[i]!;
    const distSq = (pt.x - currentPos.x) ** 2 + (pt.z - currentPos.z) ** 2;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIndex = i;
    }
  }

  return bestIndex;
}

/**
 * Finds the index of the nearest forward waypoint along the lane polyline,
 * preventing any backward marching towards own base.
 */
export function getNearestForwardWaypointIndex(
  currentPos: Vector2D,
  path: Vector2D[],
  _team?: 'blue' | 'red'
): number {
  if (path.length <= 1) return 0;
  const { segmentIndex } = findNearestPolylineSegment(currentPos, path);

  const nextWp = path[segmentIndex + 1]!;
  const distToNext = Math.hypot(currentPos.x - nextWp.x, currentPos.z - nextWp.z);
  if (distToNext <= 1.0 && segmentIndex + 2 < path.length) {
    return segmentIndex + 2;
  }

  return Math.min(path.length - 1, segmentIndex + 1);
}
