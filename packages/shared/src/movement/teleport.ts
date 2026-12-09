import { distance2D, Vector2D } from '../math/vector2d';
import { clampToRange } from '../spells/spell_math';
import { checkCirclePolygonCollision, isPointInPolygon2D } from '../math/collision2d';
import { MapDefinition } from '../map/types';
import { NavGrid } from '../pathfinding/nav_grid';
import { resolveMovementCollision } from './movement2d';

const cachedNavGrids = new WeakMap<MapDefinition, NavGrid>();

function getNavGridForMap(map: MapDefinition, provided?: NavGrid | null): NavGrid {
  if (provided) return provided;
  let cached = cachedNavGrids.get(map);
  if (!cached) {
    cached = new NavGrid(map);
    cachedNavGrids.set(map, cached);
  }
  return cached;
}

export function clampToMapBounds(pos: Vector2D, map: MapDefinition, padding = 0.95): Vector2D {
  const minX = map.bounds.min.x + padding;
  const maxX = map.bounds.max.x - padding;
  const minZ = map.bounds.min.z + padding;
  const maxZ = map.bounds.max.z - padding;
  return {
    x: minX <= maxX ? Math.max(minX, Math.min(maxX, pos.x)) : (map.bounds.min.x + map.bounds.max.x) / 2,
    z: minZ <= maxZ ? Math.max(minZ, Math.min(maxZ, pos.z)) : (map.bounds.min.z + map.bounds.max.z) / 2,
  };
}

export function isOnWalkableSurface(pos: Vector2D, map: MapDefinition): boolean {
  if (map.platforms.length === 0 && map.ramps.length === 0) return true;
  for (const plat of map.platforms) {
    if (isPointInPolygon2D(pos, plat.polygon, 0)) return true;
  }
  for (const ramp of map.ramps) {
    if (isPointInPolygon2D(pos, ramp.polygon, 0)) return true;
  }
  return false;
}

/**
 * Resolves a blink or dash destination so it can never land out of bounds,
 * in exterior void, or trapped inside unwalkable geometry / obstacles.
 */
export function resolveTeleportDestination(
  origin: Vector2D,
  target: Vector2D,
  maxRangeMeters: number,
  map: MapDefinition,
  navGrid?: NavGrid | null,
  radius = 0.55
): Vector2D {
  const pad = Math.max(radius, 0.95);
  if (!Number.isFinite(target.x) || !Number.isFinite(target.z)) {
    return clampToMapBounds(origin, map, pad);
  }

  const rangeClamped = clampToRange(origin, target, maxRangeMeters);
  const bounded = clampToMapBounds(rangeClamped, map, pad);

  if (map.platforms.length === 0 && map.ramps.length === 0) {
    const resolved = resolveMovementCollision(origin, bounded, radius, map);
    return clampToMapBounds(resolved, map, radius);
  }

  const isClearOfWalls = (pt: Vector2D): boolean => {
    const circle = { center: pt, radius };
    return !map.staticObstacles.some((obs) => checkCirclePolygonCollision(circle, obs));
  };

  const grid = getNavGridForMap(map, navGrid);
  if (grid.isWalkable(bounded.x, bounded.z) && isOnWalkableSurface(bounded, map) && isClearOfWalls(bounded)) {
    return bounded;
  }

  // Interior obstacle / wall-hop: snap to nearest walkable ground cell (LoL Flash rule)
  if (isOnWalkableSurface(bounded, map)) {
    const nearest = grid.findNearestWalkable(bounded, Math.max(6, maxRangeMeters));
    if (
      grid.isWalkable(nearest.x, nearest.z) &&
      isOnWalkableSurface(nearest, map) &&
      isClearOfWalls(nearest) &&
      distance2D(origin, nearest) <= maxRangeMeters + 3.0
    ) {
      return nearest;
    }
  }

  // Aimed out into exterior void / off-platform or invalid cliff: walk back along ray to keep on current ground
  const steps = Math.max(8, Math.ceil(distance2D(origin, bounded) / 0.4));
  for (let i = steps - 1; i >= 1; i--) {
    const t = i / steps;
    const sample = {
      x: origin.x + (bounded.x - origin.x) * t,
      z: origin.z + (bounded.z - origin.z) * t,
    };
    if (grid.isWalkable(sample.x, sample.z) && isOnWalkableSurface(sample, map) && isClearOfWalls(sample)) {
      return sample;
    }
  }

  if (grid.isWalkable(origin.x, origin.z) && isOnWalkableSurface(origin, map) && isClearOfWalls(origin)) {
    return { x: origin.x, z: origin.z };
  }

  const fallback = grid.findNearestWalkable(origin, 6);
  return grid.isWalkable(fallback.x, fallback.z) ? fallback : clampToMapBounds(origin, map, pad);
}
