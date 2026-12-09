import { LandmarkDefinition, MapDefinition, Polygon2D } from '../map/types';
import {
  Box2D,
  doesSegmentIntersectPolygon2D,
  doesSegmentIntersectPolygonEdges2D,
  isPointInBox2D,
  isPointInPolygon2D,
} from '../math/collision2d';
import { Vector2D, distanceSq2D } from '../math/vector2d';

export interface IndexedPolygon {
  id: string;
  polygon: Polygon2D;
  bounds: Box2D;
  stamp: number;
}

export interface SpatialPolygonGrid {
  minX: number;
  minZ: number;
  cellSize: number;
  cols: number;
  rows: number;
  cells: IndexedPolygon[][];
}

export interface VisionMapIndex {
  walls: IndexedPolygon[];
  bushes: IndexedPolygon[];
  wallGrid: SpatialPolygonGrid;
  bushGrid: SpatialPolygonGrid;
}

export interface VisionObserver {
  position: Vector2D;
  visionRadius: number;
  trueSightRadius?: number;
  observerBushId?: string | null;
}

export interface VisionRevealZone {
  x: number;
  z: number;
  radius: number;
}

const WALL_ENDPOINT_TOLERANCE = 1e-4;
const BUSH_CONTAINMENT_TOLERANCE = 0.02;
const SPATIAL_GRID_CELL_SIZE = 10;

let spatialQueryEpoch = 0;

function resetPolygonStamps(polygons: readonly IndexedPolygon[]): void {
  for (const poly of polygons) {
    poly.stamp = 0;
  }
}

function nextQueryEpoch(polygons: readonly IndexedPolygon[]): number {
  spatialQueryEpoch += 1;
  if (spatialQueryEpoch >= 1_000_000_000) {
    resetPolygonStamps(polygons);
    spatialQueryEpoch = 1;
  }
  return spatialQueryEpoch;
}

function buildSpatialPolygonGrid(
  polygons: readonly IndexedPolygon[],
  cellSize: number = SPATIAL_GRID_CELL_SIZE
): SpatialPolygonGrid {
  if (polygons.length === 0) {
    return { minX: 0, minZ: 0, cellSize, cols: 0, rows: 0, cells: [] };
  }

  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const entry of polygons) {
    if (entry.bounds.min.x < minX) minX = entry.bounds.min.x;
    if (entry.bounds.min.z < minZ) minZ = entry.bounds.min.z;
    if (entry.bounds.max.x > maxX) maxX = entry.bounds.max.x;
    if (entry.bounds.max.z > maxZ) maxZ = entry.bounds.max.z;
  }

  const cols = Math.max(1, Math.ceil((maxX - minX) / cellSize) + 1);
  const rows = Math.max(1, Math.ceil((maxZ - minZ) / cellSize) + 1);
  const cells: IndexedPolygon[][] = Array.from({ length: cols * rows }, () => []);

  for (const entry of polygons) {
    const c0 = Math.max(0, Math.floor((entry.bounds.min.x - minX) / cellSize));
    const c1 = Math.min(cols - 1, Math.floor((entry.bounds.max.x - minX) / cellSize));
    const r0 = Math.max(0, Math.floor((entry.bounds.min.z - minZ) / cellSize));
    const r1 = Math.min(rows - 1, Math.floor((entry.bounds.max.z - minZ) / cellSize));

    for (let r = r0; r <= r1; r++) {
      const rowOffset = r * cols;
      for (let c = c0; c <= c1; c++) {
        cells[rowOffset + c]!.push(entry);
      }
    }
  }

  return { minX, minZ, cellSize, cols, rows, cells };
}

function computePolygonBounds(polygon: Polygon2D): Box2D {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;

  for (const pt of polygon) {
    if (pt.x < minX) minX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z > maxZ) maxZ = pt.z;
  }

  return {
    min: { x: minX, z: minZ },
    max: { x: maxX, z: maxZ },
  };
}

function buildBushFallbackPolygon(lm: LandmarkDefinition): Polygon2D {
  const poly: Polygon2D = [];
  const sides = 8;
  for (let i = 0; i < sides; i++) {
    const angle = (Math.PI * 2 * i) / sides;
    poly.push({
      x: lm.position.x + Math.cos(angle) * lm.radius,
      z: lm.position.z + Math.sin(angle) * lm.radius,
    });
  }
  return poly;
}

function boxesOverlap(a: Box2D, b: Box2D): boolean {
  return (
    a.min.x <= b.max.x &&
    a.max.x >= b.min.x &&
    a.min.z <= b.max.z &&
    a.max.z >= b.min.z
  );
}

function segmentOverlapsBox(a: Vector2D, b: Vector2D, box: Box2D): boolean {
  const segMinX = a.x < b.x ? a.x : b.x;
  const segMaxX = a.x > b.x ? a.x : b.x;
  if (segMaxX < box.min.x || segMinX > box.max.x) return false;

  const segMinZ = a.z < b.z ? a.z : b.z;
  const segMaxZ = a.z > b.z ? a.z : b.z;
  return segMaxZ >= box.min.z && segMinZ <= box.max.z;
}

function isSegmentBlockedByPolygons(
  start: Vector2D,
  end: Vector2D,
  polygons: readonly IndexedPolygon[],
  tolerance: number
): boolean {
  for (let i = 0; i < polygons.length; i++) {
    const entry = polygons[i]!;
    if (!segmentOverlapsBox(start, end, entry.bounds)) continue;
    if (doesSegmentIntersectPolygon2D(start, end, entry.polygon, tolerance, entry.bounds)) {
      return true;
    }
  }
  return false;
}

function isSegmentBlockedByGrid(
  start: Vector2D,
  end: Vector2D,
  grid: SpatialPolygonGrid,
  allPolygons: readonly IndexedPolygon[],
  tolerance: number,
  excludeId?: string | null
): boolean {
  if (grid.cols === 0 || grid.rows === 0) return false;

  const segMinX = start.x < end.x ? start.x : end.x;
  const segMaxX = start.x > end.x ? start.x : end.x;
  const segMinZ = start.z < end.z ? start.z : end.z;
  const segMaxZ = start.z > end.z ? start.z : end.z;

  const c0 = Math.max(0, Math.floor((segMinX - grid.minX) / grid.cellSize));
  const c1 = Math.min(grid.cols - 1, Math.floor((segMaxX - grid.minX) / grid.cellSize));
  if (c0 > c1) return false;

  const r0 = Math.max(0, Math.floor((segMinZ - grid.minZ) / grid.cellSize));
  const r1 = Math.min(grid.rows - 1, Math.floor((segMaxZ - grid.minZ) / grid.cellSize));
  if (r0 > r1) return false;

  const epoch = nextQueryEpoch(allPolygons);

  for (let r = r0; r <= r1; r++) {
    const rowOffset = r * grid.cols;
    for (let c = c0; c <= c1; c++) {
      const bucket = grid.cells[rowOffset + c]!;
      for (let i = 0; i < bucket.length; i++) {
        const entry = bucket[i]!;
        if (entry.stamp === epoch) continue;
        entry.stamp = epoch;
        if (excludeId && entry.id === excludeId) continue;
        if (!segmentOverlapsBox(start, end, entry.bounds)) continue;
        if (doesSegmentIntersectPolygon2D(start, end, entry.polygon, tolerance, entry.bounds)) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Builds an indexed 2D spatial representation of walls and bushes from MapDefinition.
 */
export function buildVisionMapIndex(map: MapDefinition): VisionMapIndex {
  const walls: IndexedPolygon[] = [];
  for (let i = 0; i < map.staticObstacles.length; i++) {
    const poly = map.staticObstacles[i]!;
    if (poly.length < 3) continue;
    walls.push({
      id: `wall_${i}`,
      polygon: poly,
      bounds: computePolygonBounds(poly),
      stamp: 0,
    });
  }

  const bushes: IndexedPolygon[] = [];
  for (const lm of map.landmarks) {
    if (lm.type !== 'bush') continue;
    const polygon = lm.polygon && lm.polygon.length >= 3 ? lm.polygon : buildBushFallbackPolygon(lm);
    bushes.push({
      id: lm.id,
      polygon,
      bounds: computePolygonBounds(polygon),
      stamp: 0,
    });
  }

  return {
    walls,
    bushes,
    wallGrid: buildSpatialPolygonGrid(walls),
    bushGrid: buildSpatialPolygonGrid(bushes),
  };
}

/**
 * Returns the ID of the bush polygon containing pos, or null if not inside any bush.
 */
export function findContainingBushId(
  index: VisionMapIndex,
  pos: Vector2D
): string | null {
  const grid = index.bushGrid;
  if (grid.cols === 0 || grid.rows === 0) return null;

  const c = Math.floor((pos.x - grid.minX) / grid.cellSize);
  const r = Math.floor((pos.z - grid.minZ) / grid.cellSize);
  if (c < 0 || c >= grid.cols || r < 0 || r >= grid.rows) return null;

  const bucket = grid.cells[r * grid.cols + c]!;
  for (let i = 0; i < bucket.length; i++) {
    const bush = bucket[i]!;
    if (!isPointInBox2D(pos, bush.bounds)) continue;
    if (isPointInPolygon2D(pos, bush.polygon, BUSH_CONTAINMENT_TOLERANCE)) {
      return bush.id;
    }
  }
  return null;
}

function isPointBlockedByBushes(
  observerPos: Vector2D,
  observerBushId: string | null,
  target: Vector2D,
  bushes: readonly IndexedPolygon[]
): boolean {
  for (let i = 0; i < bushes.length; i++) {
    const bush = bushes[i]!;
    // An observer standing inside bush B can look out of B and see everything inside B
    if (bush.id === observerBushId) continue;
    if (!segmentOverlapsBox(observerPos, target, bush.bounds)) continue;
    if (doesSegmentIntersectPolygon2D(observerPos, target, bush.polygon, BUSH_CONTAINMENT_TOLERANCE, bush.bounds)) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether a single observer has unoccluded line of sight to target.
 */
export function canObserverSeePoint(
  index: VisionMapIndex,
  observer: VisionObserver,
  target: Vector2D,
  observerBushId?: string | null,
  wallsSubset?: readonly IndexedPolygon[],
  bushesSubset?: readonly IndexedPolygon[]
): boolean {
  const trueSightRadius = observer.trueSightRadius ?? 0;
  const maxRadius = Math.max(observer.visionRadius, trueSightRadius);
  if (maxRadius <= 0) return false;

  const distSq = distanceSq2D(observer.position, target);
  if (distSq > maxRadius * maxRadius) return false;
  if (distSq <= 1e-6) return true;

  const blockedByWall = wallsSubset
    ? isSegmentBlockedByPolygons(observer.position, target, wallsSubset, WALL_ENDPOINT_TOLERANCE)
    : isSegmentBlockedByGrid(observer.position, target, index.wallGrid, index.walls, WALL_ENDPOINT_TOLERANCE);
  if (blockedByWall) {
    return false;
  }

  if (trueSightRadius > 0 && distSq <= trueSightRadius * trueSightRadius) {
    return true;
  }

  if (distSq > observer.visionRadius * observer.visionRadius) {
    return false;
  }

  const resolvedObsBush =
    observerBushId !== undefined
      ? observerBushId
      : observer.observerBushId !== undefined
        ? observer.observerBushId
        : findContainingBushId(index, observer.position);

  if (bushesSubset) {
    return !isPointBlockedByBushes(observer.position, resolvedObsBush, target, bushesSubset);
  }
  return !isSegmentBlockedByGrid(
    observer.position,
    target,
    index.bushGrid,
    index.bushes,
    BUSH_CONTAINMENT_TOLERANCE,
    resolvedObsBush
  );
}

/**
 * Returns true if any allied observer or active reveal zone grants sight of target point.
 */
export function isPointVisibleToTeam(
  index: VisionMapIndex,
  observers: readonly VisionObserver[],
  revealZones: readonly VisionRevealZone[],
  target: Vector2D
): boolean {
  for (const zone of revealZones) {
    if (distanceSq2D(zone, target) <= zone.radius * zone.radius) {
      return true;
    }
  }

  for (const obs of observers) {
    if (canObserverSeePoint(index, obs, target)) {
      return true;
    }
  }

  return false;
}

/**
 * Returns true if any allied observer with trueSightRadius sees target without wall occlusion.
 */
export function isPointTrueSeenByTeam(
  index: VisionMapIndex,
  observers: readonly VisionObserver[],
  target: Vector2D
): boolean {
  for (const obs of observers) {
    const ts = obs.trueSightRadius ?? 0;
    if (ts <= 0) continue;
    const distSq = distanceSq2D(obs.position, target);
    if (distSq > ts * ts) continue;
    if (distSq <= 1e-6) return true;
    if (!isSegmentBlockedByGrid(obs.position, target, index.wallGrid, index.walls, WALL_ENDPOINT_TOLERANCE)) {
      return true;
    }
  }
  return false;
}

interface StaticGridMaskCache {
  key: string;
  cellInWall: Uint8Array;
}

const staticGridMaskCache = new WeakMap<VisionMapIndex, StaticGridMaskCache>();

function getStaticGridWallMask(
  index: VisionMapIndex,
  bounds: Box2D,
  cellSize: number,
  cols: number,
  rows: number
): Uint8Array {
  const key = `${cols}x${rows}:${cellSize}:${bounds.min.x}:${bounds.min.z}`;
  const cached = staticGridMaskCache.get(index);
  if (cached && cached.key === key) {
    return cached.cellInWall;
  }

  const cellInWall = new Uint8Array(cols * rows);
  const pt: Vector2D = { x: 0, z: 0 };

  for (const wall of index.walls) {
    const minCol = Math.max(0, Math.floor((wall.bounds.min.x - WALL_ENDPOINT_TOLERANCE - bounds.min.x) / cellSize));
    const maxCol = Math.min(cols - 1, Math.floor((wall.bounds.max.x + WALL_ENDPOINT_TOLERANCE - bounds.min.x) / cellSize));
    const minRow = Math.max(0, Math.floor((wall.bounds.min.z - WALL_ENDPOINT_TOLERANCE - bounds.min.z) / cellSize));
    const maxRow = Math.min(rows - 1, Math.floor((wall.bounds.max.z + WALL_ENDPOINT_TOLERANCE - bounds.min.z) / cellSize));

    for (let iz = minRow; iz <= maxRow; iz++) {
      pt.z = bounds.min.z + (iz + 0.5) * cellSize;
      const rowOffset = iz * cols;
      for (let ix = minCol; ix <= maxCol; ix++) {
        const idx = rowOffset + ix;
        if (cellInWall[idx] === 1) continue;
        pt.x = bounds.min.x + (ix + 0.5) * cellSize;
        if (isPointInPolygon2D(pt, wall.polygon, WALL_ENDPOINT_TOLERANCE)) {
          cellInWall[idx] = 1;
        }
      }
    }
  }

  staticGridMaskCache.set(index, { key, cellInWall });
  return cellInWall;
}

const scratchStepPoint: Vector2D = { x: 0, z: 0 };
const scratchObsBox: Box2D = { min: { x: 0, z: 0 }, max: { x: 0, z: 0 } };
const scratchNearbyWalls: IndexedPolygon[] = [];
const scratchNearbyBushes: IndexedPolygon[] = [];
const scratchAcceptedX: number[] = [];
const scratchAcceptedZ: number[] = [];
const scratchAcceptedR: number[] = [];
const scratchAcceptedTs: number[] = [];
const scratchAcceptedBush: Array<string | null> = [];
const DEFAULT_OBSERVER_DEDUP_DIST = 0.5; // 0.5m clustering for stacked minion waves

function isPointInBoxWithTolerance(p: Vector2D, box: Box2D, tol: number): boolean {
  return (
    p.x >= box.min.x - tol &&
    p.x <= box.max.x + tol &&
    p.z >= box.min.z - tol &&
    p.z <= box.max.z + tol
  );
}

/**
 * Fills outMask (size cols * rows, row-major [iz * cols + ix]) with 255 for visible
 * cells and 0 for fogged cells across the given world bounds.
 */
export function computeVisibilityMaskGrid(
  index: VisionMapIndex,
  bounds: Box2D,
  cellSize: number,
  cols: number,
  rows: number,
  observers: readonly VisionObserver[],
  revealZones: readonly VisionRevealZone[],
  outMask: Uint8Array,
  baseMask?: Uint8Array,
  observerClusterDistMeters = DEFAULT_OBSERVER_DEDUP_DIST
): void {
  if (baseMask && baseMask.length === outMask.length) {
    outMask.set(baseMask);
  } else {
    outMask.fill(0);
  }

  const cellInWall = getStaticGridWallMask(index, bounds, cellSize, cols, rows);
  const stepPoint = scratchStepPoint;
  const obsBox = scratchObsBox;
  const nearbyWalls = scratchNearbyWalls;
  const nearbyBushes = scratchNearbyBushes;
  const walls = index.walls;
  const bushes = index.bushes;
  const dedupDistSq = observerClusterDistMeters * observerClusterDistMeters;
  let acceptedCount = 0;

  for (let oIdx = 0; oIdx < observers.length; oIdx++) {
    const obs = observers[oIdx]!;
    const ts = obs.trueSightRadius ?? 0;
    const vr = obs.visionRadius;
    const r = vr > ts ? vr : ts;
    if (r <= 0) continue;

    const ox = obs.position.x;
    const oz = obs.position.z;
    const obsBushId =
      obs.observerBushId !== undefined
        ? obs.observerBushId
        : findContainingBushId(index, obs.position);

    // Skip observers tightly stacked on an already-evaluated equal-or-larger observer in the same bush.
    let duplicate = false;
    for (let a = 0; a < acceptedCount; a++) {
      const dx = ox - scratchAcceptedX[a]!;
      const dz = oz - scratchAcceptedZ[a]!;
      if (
        dx * dx + dz * dz <= dedupDistSq &&
        scratchAcceptedBush[a] === obsBushId &&
        scratchAcceptedR[a]! >= vr &&
        scratchAcceptedTs[a]! >= ts
      ) {
        duplicate = true;
        break;
      }
    }
    if (duplicate) continue;

    scratchAcceptedX[acceptedCount] = ox;
    scratchAcceptedZ[acceptedCount] = oz;
    scratchAcceptedR[acceptedCount] = vr;
    scratchAcceptedTs[acceptedCount] = ts;
    scratchAcceptedBush[acceptedCount] = obsBushId;
    acceptedCount++;

    const rSq = r * r;
    const vrSq = vr * vr;
    const tsSq = ts * ts;
    obsBox.min.x = ox - r;
    obsBox.min.z = oz - r;
    obsBox.max.x = ox + r;
    obsBox.max.z = oz + r;

    nearbyWalls.length = 0;
    let obsInsideWall = false;
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i]!;
      if (!boxesOverlap(obsBox, w.bounds)) continue;
      nearbyWalls.push(w);
      if (
        !obsInsideWall &&
        isPointInBoxWithTolerance(obs.position, w.bounds, WALL_ENDPOINT_TOLERANCE) &&
        isPointInPolygon2D(obs.position, w.polygon, WALL_ENDPOINT_TOLERANCE)
      ) {
        obsInsideWall = true;
      }
    }
    nearbyBushes.length = 0;
    for (let i = 0; i < bushes.length; i++) {
      const b = bushes[i]!;
      if (b.id !== obsBushId && boxesOverlap(obsBox, b.bounds)) nearbyBushes.push(b);
    }

    const minCol = Math.max(0, Math.floor((obsBox.min.x - bounds.min.x) / cellSize));
    const maxCol = Math.min(cols - 1, Math.floor((obsBox.max.x - bounds.min.x) / cellSize));
    const minRow = Math.max(0, Math.floor((obsBox.min.z - bounds.min.z) / cellSize));
    const maxRow = Math.min(rows - 1, Math.floor((obsBox.max.z - bounds.min.z) / cellSize));
    const wallCount = nearbyWalls.length;
    const bushCount = nearbyBushes.length;
    const openField = wallCount === 0 && bushCount === 0;

    for (let iz = minRow; iz <= maxRow; iz++) {
      stepPoint.z = bounds.min.z + (iz + 0.5) * cellSize;
      const dz = stepPoint.z - oz;
      const dzSq = dz * dz;
      const rowOffset = iz * cols;

      for (let ix = minCol; ix <= maxCol; ix++) {
        const idx = rowOffset + ix;
        if (outMask[idx] === 255) continue;

        stepPoint.x = bounds.min.x + (ix + 0.5) * cellSize;
        const dx = stepPoint.x - ox;
        const distSq = dx * dx + dzSq;
        if (distSq > rSq) continue;

        if (distSq <= 1e-6) {
          outMask[idx] = 255;
          continue;
        }
        if (obsInsideWall || cellInWall[idx] === 1) continue;

        if (openField) {
          outMask[idx] = 255;
          continue;
        }

        // Both obs.position and stepPoint are known outside every wall, so wall LOS only needs edge tests.
        let blocked = false;
        for (let wIdx = 0; wIdx < wallCount; wIdx++) {
          const w = nearbyWalls[wIdx]!;
          if (!segmentOverlapsBox(obs.position, stepPoint, w.bounds)) continue;
          if (doesSegmentIntersectPolygonEdges2D(obs.position, stepPoint, w.polygon)) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        if (ts > 0 && distSq <= tsSq) {
          outMask[idx] = 255;
          continue;
        }
        if (distSq > vrSq) continue;

        // obs.position is outside every bush in nearbyBushes (obsBushId already excluded).
        for (let bIdx = 0; bIdx < bushCount; bIdx++) {
          const b = nearbyBushes[bIdx]!;
          if (!segmentOverlapsBox(obs.position, stepPoint, b.bounds)) continue;
          if (
            (isPointInBoxWithTolerance(stepPoint, b.bounds, BUSH_CONTAINMENT_TOLERANCE) &&
              isPointInPolygon2D(stepPoint, b.polygon, BUSH_CONTAINMENT_TOLERANCE)) ||
            doesSegmentIntersectPolygonEdges2D(obs.position, stepPoint, b.polygon)
          ) {
            blocked = true;
            break;
          }
        }
        if (!blocked) {
          outMask[idx] = 255;
        }
      }
    }
  }

  for (let zIdx = 0; zIdx < revealZones.length; zIdx++) {
    const zone = revealZones[zIdx]!;
    if (zone.radius <= 0) continue;
    const rSq = zone.radius * zone.radius;
    const minCol = Math.max(0, Math.floor((zone.x - zone.radius - bounds.min.x) / cellSize));
    const maxCol = Math.min(cols - 1, Math.floor((zone.x + zone.radius - bounds.min.x) / cellSize));
    const minRow = Math.max(0, Math.floor((zone.z - zone.radius - bounds.min.z) / cellSize));
    const maxRow = Math.min(rows - 1, Math.floor((zone.z + zone.radius - bounds.min.z) / cellSize));

    for (let iz = minRow; iz <= maxRow; iz++) {
      stepPoint.z = bounds.min.z + (iz + 0.5) * cellSize;
      const rowOffset = iz * cols;

      for (let ix = minCol; ix <= maxCol; ix++) {
        const idx = rowOffset + ix;
        if (outMask[idx] === 255) continue;

        stepPoint.x = bounds.min.x + (ix + 0.5) * cellSize;
        if (distanceSq2D(zone, stepPoint) <= rSq) {
          outMask[idx] = 255;
        }
      }
    }
  }
}
