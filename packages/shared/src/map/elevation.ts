import { MapDefinition, MapPlatform, Polygon2D, RampDefinition } from './types';
import { Box2D, isPointInBox2D, isPointInPolygon2D } from '../math/collision2d';
import { Vector2D } from '../math/vector2d';
import { FOUNTAIN_AREA_FALLBACK_RADIUS_METERS } from '../config';

interface BoundedRegion<T> {
  region: T;
  bounds: Box2D;
}

interface MapElevationCache {
  ramps: BoundedRegion<RampDefinition>[];
  platformsDescending: BoundedRegion<MapPlatform>[];
  fountainPlatforms: Partial<Record<'blue' | 'red', BoundedRegion<MapPlatform>>>;
}

const elevationCache = new WeakMap<MapDefinition, MapElevationCache>();

function computePolyBounds(poly: Polygon2D): Box2D {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const pt of poly) {
    if (pt.x < minX) minX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z > maxZ) maxZ = pt.z;
  }
  return { min: { x: minX, z: minZ }, max: { x: maxX, z: maxZ } };
}

function getElevationCache(map: MapDefinition): MapElevationCache {
  let cached = elevationCache.get(map);
  if (cached) return cached;

  const ramps: BoundedRegion<RampDefinition>[] = map.ramps.map((region) => ({
    region,
    bounds: computePolyBounds(region.polygon),
  }));

  const platformsDescending: BoundedRegion<MapPlatform>[] = [...map.platforms]
    .sort((a, b) => b.floor - a.floor)
    .map((region) => ({
      region,
      bounds: computePolyBounds(region.polygon),
    }));

  const fountainPlatforms: Partial<Record<'blue' | 'red', BoundedRegion<MapPlatform>>> = {};
  for (const entry of platformsDescending) {
    if (entry.region.id === 'blue_spawn_l3') fountainPlatforms.blue = entry;
    else if (entry.region.id === 'red_spawn_l3') fountainPlatforms.red = entry;
  }

  cached = { ramps, platformsDescending, fountainPlatforms };
  elevationCache.set(map, cached);
  return cached;
}

export function checkIsOnRamp(x: number, z: number, map: MapDefinition): boolean {
  const pt = { x, z };
  const cache = getElevationCache(map);
  for (const entry of cache.ramps) {
    if (!isPointInBox2D(pt, entry.bounds)) continue;
    if (isPointInPolygon2D(pt, entry.region.polygon)) return true;
  }
  return false;
}

interface RampEdgeBasis {
  a0: Vector2D;
  nA: Vector2D;
  spanA: number;
  b0: Vector2D;
  nB: Vector2D;
  spanB: number;
}

const rampBasisCache = new WeakMap<RampDefinition, RampEdgeBasis | null>();

function buildRampEdgeBasis(ramp: RampDefinition): RampEdgeBasis | null {
  if (ramp.polygon.length !== 4) return null;

  const poly = ramp.polygon;
  let lowEdgeIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < 4; i++) {
    const p0 = poly[i]!;
    const p1 = poly[(i + 1) % 4]!;
    const midX = (p0.x + p1.x) * 0.5;
    const midZ = (p0.z + p1.z) * 0.5;
    const dx = midX - ramp.entryPointA.x;
    const dz = midZ - ramp.entryPointA.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      lowEdgeIdx = i;
    }
  }

  const a0 = poly[lowEdgeIdx]!;
  const a1 = poly[(lowEdgeIdx + 1) % 4]!;
  const b0 = poly[(lowEdgeIdx + 2) % 4]!;
  const b1 = poly[(lowEdgeIdx + 3) % 4]!;

  const abX = ramp.entryPointB.x - ramp.entryPointA.x;
  const abZ = ramp.entryPointB.z - ramp.entryPointA.z;

  const edgeAX = a1.x - a0.x;
  const edgeAZ = a1.z - a0.z;
  const lenA = Math.hypot(edgeAX, edgeAZ);
  if (lenA < 1e-6) return null;

  let nAX = -edgeAZ / lenA;
  let nAZ = edgeAX / lenA;
  if (nAX * abX + nAZ * abZ < 0) {
    nAX = -nAX;
    nAZ = -nAZ;
  }
  const spanA = (ramp.entryPointB.x - a0.x) * nAX + (ramp.entryPointB.z - a0.z) * nAZ;

  const edgeBX = b1.x - b0.x;
  const edgeBZ = b1.z - b0.z;
  const lenB = Math.hypot(edgeBX, edgeBZ);
  if (lenB < 1e-6) return null;

  let nBX = -edgeBZ / lenB;
  let nBZ = edgeBX / lenB;
  if (nBX * -abX + nBZ * -abZ < 0) {
    nBX = -nBX;
    nBZ = -nBZ;
  }
  const spanB = (ramp.entryPointA.x - b0.x) * nBX + (ramp.entryPointA.z - b0.z) * nBZ;

  if (spanA <= 1e-4 || spanB <= 1e-4) return null;

  return {
    a0,
    nA: { x: nAX, z: nAZ },
    spanA,
    b0,
    nB: { x: nBX, z: nBZ },
    spanB,
  };
}

function getRampEdgeBasis(ramp: RampDefinition): RampEdgeBasis | null {
  const cached = rampBasisCache.get(ramp);
  if (cached !== undefined) return cached;
  const basis = buildRampEdgeBasis(ramp);
  rampBasisCache.set(ramp, basis);
  return basis;
}

/**
 * Computes smooth elevation along a ramp, matching exact start/end heights along both seam edges.
 */
export function computeRampElevation(x: number, z: number, ramp: RampDefinition): number {
  const basis = getRampEdgeBasis(ramp);
  if (basis) {
    const uA = Math.max(
      0,
      ((x - basis.a0.x) * basis.nA.x + (z - basis.a0.z) * basis.nA.z) / basis.spanA
    );
    const uB = Math.max(
      0,
      ((x - basis.b0.x) * basis.nB.x + (z - basis.b0.z) * basis.nB.z) / basis.spanB
    );
    const denom = uA + uB;
    const t = denom > 1e-6 ? Math.max(0, Math.min(1, uA / denom)) : 0;
    return ramp.heightStart + (ramp.heightEnd - ramp.heightStart) * t;
  }

  const abX = ramp.entryPointB.x - ramp.entryPointA.x;
  const abZ = ramp.entryPointB.z - ramp.entryPointA.z;
  const abLenSq = abX * abX + abZ * abZ;
  if (abLenSq === 0) return ramp.heightStart;

  const apX = x - ramp.entryPointA.x;
  const apZ = z - ramp.entryPointA.z;
  const clampedT = Math.max(0, Math.min(1, (apX * abX + apZ * abZ) / abLenSq));
  return ramp.heightStart + (ramp.heightEnd - ramp.heightStart) * clampedT;
}

export function computeElevation(x: number, z: number, map: MapDefinition): number {
  const pt = { x, z };
  const cache = getElevationCache(map);

  // Check ramps first
  for (const entry of cache.ramps) {
    if (!isPointInBox2D(pt, entry.bounds)) continue;
    const ramp = entry.region;
    if (isPointInPolygon2D(pt, ramp.polygon)) {
      return computeRampElevation(x, z, ramp);
    }
  }

  // Check platforms: pick the highest elevation platform containing the point
  let maxPlatformElevation = 0;
  for (const entry of cache.platformsDescending) {
    if (entry.region.height <= maxPlatformElevation) continue;
    if (!isPointInBox2D(pt, entry.bounds)) continue;
    if (isPointInPolygon2D(pt, entry.region.polygon)) {
      maxPlatformElevation = entry.region.height;
    }
  }

  return maxPlatformElevation;
}

export interface PlayerLocationInfo {
  areaName: string;
  floor: number;
  elevation: number;
  isOnRamp: boolean;
}

export function getPlayerLocationInfo(x: number, z: number, map: MapDefinition): PlayerLocationInfo {
  const pt = { x, z };
  const cache = getElevationCache(map);
  const elevation = computeElevation(x, z, map);

  // Check if on ramp
  for (const entry of cache.ramps) {
    if (!isPointInBox2D(pt, entry.bounds)) continue;
    const ramp = entry.region;
    if (isPointInPolygon2D(pt, ramp.polygon)) {
      const isSpawnRamp = ramp.id.includes('spawn') || ramp.id.includes('3_2');
      const rampName = isSpawnRamp
        ? (x < 0 ? 'Blue Spawn Ramp (Floor 2 ⇄ 3)' : 'Red Spawn Ramp (Floor 2 ⇄ 3)')
        : (x < 0 ? 'Blue Lane Ramp (Floor 1 ⇄ 2)' : 'Red Lane Ramp (Floor 1 ⇄ 2)');
      const currentFloor = elevation >= 4.5 ? 3 : elevation >= 1.5 ? 2 : 1;
      return {
        areaName: rampName,
        floor: currentFloor,
        elevation,
        isOnRamp: true,
      };
    }
  }

  // Check platforms: highest floor first (Floor 3 over Floor 2)
  for (const entry of cache.platformsDescending) {
    const plat = entry.region;
    if (plat.floor <= 1) break;
    if (!isPointInBox2D(pt, entry.bounds)) continue;
    if (isPointInPolygon2D(pt, plat.polygon)) {
      if (plat.id === 'blue_spawn_l3') {
        return { areaName: 'Blue Spawn Fountain', floor: 3, elevation: 6, isOnRamp: false };
      }
      if (plat.id === 'red_spawn_l3') {
        return { areaName: 'Red Spawn Fountain', floor: 3, elevation: 6, isOnRamp: false };
      }
      if (plat.id === 'blue_base_l2') {
        return { areaName: 'Blue Base Courtyard', floor: 2, elevation: 3, isOnRamp: false };
      }
      if (plat.id === 'red_base_l2') {
        return { areaName: 'Red Base Courtyard', floor: 2, elevation: 3, isOnRamp: false };
      }
    }
  }

  // Floor 1 regions
  let areaName = 'Combat Ground';
  if (z > 45 && Math.abs(x) < 25) {
    areaName = "Vilemaw's Lair";
  } else if (z > 35) {
    areaName = x < -20 ? 'Top Lane (West)' : x > 20 ? 'Top Lane (East)' : 'Top Lane (River)';
  } else if (z < -45) {
    areaName = x < -20 ? 'Bottom Lane (West)' : x > 20 ? 'Bottom Lane (East)' : 'Bottom Lane (Center)';
  } else if (Math.abs(x) < 20 && z >= -35 && z <= 15) {
    areaName = 'Center Health Relic Shrine';
  } else if (x < -20) {
    areaName = 'West Jungle (Altar Territory)';
  } else if (x > 20) {
    areaName = 'East Jungle (Altar Territory)';
  }

  return {
    areaName,
    floor: 1,
    elevation: 0,
    isOnRamp: false,
  };
}

/**
 * Determines whether a given 2D coordinate is located within the allied team's fountain/spawn platform.
 */
export function isPointOnAlliedFountain(
  pt: Vector2D,
  team: 'blue' | 'red',
  map: MapDefinition
): boolean {
  const entry = getElevationCache(map).fountainPlatforms[team];
  if (entry && entry.region.polygon.length >= 3) {
    if (isPointInBox2D(pt, entry.bounds) && isPointInPolygon2D(pt, entry.region.polygon)) {
      return true;
    }
  }

  // Fallback: check distance to spawn point or fountain landmark
  const spawn = map.spawns.find((s) => s.team === team);
  if (spawn) {
    const distSq = (pt.x - spawn.position.x) ** 2 + (pt.z - spawn.position.z) ** 2;
    if (distSq <= FOUNTAIN_AREA_FALLBACK_RADIUS_METERS ** 2) {
      return true;
    }
  }

  return false;
}

