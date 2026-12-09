import { describe, expect, it } from 'vitest';
import {
  MapDefinition,
  VisionObserver,
  buildVisionMapIndex,
  canObserverSeePoint,
  computeVisibilityMaskGrid,
  findContainingBushId,
  isPointVisibleToTeam,
} from '../../src';

function createVisionTestMap(): MapDefinition {
  return {
    id: 'vision_test_map',
    name: 'Vision Test Arena',
    bounds: { min: { x: -30, z: -30 }, max: { x: 30, z: 30 } },
    platforms: [],
    ramps: [],
    staticObstacles: [
      // Vertical wall blocking x in [4, 6], z in [-6, 6]
      [
        { x: 4, z: -6 },
        { x: 6, z: -6 },
        { x: 6, z: 6 },
        { x: 4, z: 6 },
      ],
    ],
    spawns: [],
    landmarks: [
      {
        id: 'test_bush_a',
        name: 'Test Bush A',
        type: 'bush',
        team: 'neutral',
        position: { x: -10, z: 0 },
        height: 0,
        radius: 3,
        colorHex: '#1e8e3e',
        polygon: [
          { x: -12, z: -2 },
          { x: -8, z: -2 },
          { x: -8, z: 2 },
          { x: -12, z: 2 },
        ],
      },
      {
        id: 'test_bush_b',
        name: 'Test Bush B',
        type: 'bush',
        team: 'neutral',
        position: { x: -18, z: 0 },
        height: 0,
        radius: 2,
        colorHex: '#1e8e3e',
        polygon: [
          { x: -20, z: -2 },
          { x: -16, z: -2 },
          { x: -16, z: 2 },
          { x: -20, z: 2 },
        ],
      },
    ],
  };
}

describe('Shared 2D Vision & Line-of-Sight System', () => {
  const map = createVisionTestMap();
  const index = buildVisionMapIndex(map);

  it('blocks line of sight across walls while allowing unobstructed angles', () => {
    const observer: VisionObserver = { position: { x: 0, z: 0 }, visionRadius: 24.3 };

    // Directly behind wall at (10, 0) -> blocked
    expect(canObserverSeePoint(index, observer, { x: 10, z: 0 })).toBe(false);
    // Clear path around north end of wall at (10, 16) -> z=6.4 at x=4, distance ~18.87m -> visible
    expect(canObserverSeePoint(index, observer, { x: 10, z: 16 })).toBe(true);
    // Out of vision radius -> false
    expect(canObserverSeePoint(index, observer, { x: 0, z: 25 })).toBe(false);
  });

  it('enforces all four bush LoS rules (outside->in, outside->through, inside->out, same bush)', () => {
    const outsideObs: VisionObserver = { position: { x: -5, z: 0 }, visionRadius: 24.3 };
    const insideBushAObs: VisionObserver = { position: { x: -10, z: 0 }, visionRadius: 24.3 };

    expect(findContainingBushId(index, outsideObs.position)).toBeNull();
    expect(findContainingBushId(index, insideBushAObs.position)).toBe('test_bush_a');

    // 1. Outside -> inside bush A: blocked
    expect(canObserverSeePoint(index, outsideObs, { x: -10, z: 0.5 })).toBe(false);
    // 2. Outside -> outside on far side through bush A: blocked
    expect(canObserverSeePoint(index, outsideObs, { x: -14, z: 0 })).toBe(false);
    // 3. Inside bush A -> outside on open terrain: visible
    expect(canObserverSeePoint(index, insideBushAObs, { x: -5, z: 0 })).toBe(true);
    // 4. Inside bush A -> another point inside bush A: visible
    expect(canObserverSeePoint(index, insideBushAObs, { x: -11, z: -1 })).toBe(true);
    // 5. Inside bush A -> inside separate bush B: blocked
    expect(canObserverSeePoint(index, insideBushAObs, { x: -18, z: 0 })).toBe(false);
  });

  it('grants Turret True Sight into nearby bushes while still blocked by walls', () => {
    const turretNearBush: VisionObserver = {
      position: { x: -5, z: 0 },
      visionRadius: 24.3,
      trueSightRadius: 19.8,
    };
    const turretBehindWall: VisionObserver = {
      position: { x: 0, z: 0 },
      visionRadius: 24.3,
      trueSightRadius: 19.8,
    };

    // Turret True Sight reveals inside bush A (distance 5m <= 19.8m)
    expect(canObserverSeePoint(index, turretNearBush, { x: -10, z: 0 })).toBe(true);
    // Turret True Sight still respects walls (segment intersects wall [4,6]x[-6,6])
    expect(canObserverSeePoint(index, turretBehindWall, { x: 10, z: 0 })).toBe(false);
  });

  it('unions allied observers and temporary reveal zones in both point queries and grid masks', () => {
    const observers: VisionObserver[] = [{ position: { x: 0, z: 0 }, visionRadius: 15 }];
    const revealZones = [{ x: 10, z: 0, radius: 7.2 }];

    // Point behind wall is visible because of revealZone
    expect(isPointVisibleToTeam(index, observers, revealZones, { x: 10, z: 0 })).toBe(true);

    const cols = 40;
    const rows = 40;
    const cellSize = 1.5;
    const mask = new Uint8Array(cols * rows);
    computeVisibilityMaskGrid(index, map.bounds, cellSize, cols, rows, observers, revealZones, mask);

    const colAt = (x: number) => Math.floor((x - map.bounds.min.x) / cellSize);
    const rowAt = (z: number) => Math.floor((z - map.bounds.min.z) / cellSize);

    expect(mask[rowAt(0) * cols + colAt(0)]).toBe(255);
    expect(mask[rowAt(0) * cols + colAt(10)]).toBe(255);
    expect(mask[rowAt(0) * cols + colAt(-10)]).toBe(0); // inside bush A stays dark
    expect(mask[rowAt(0) * cols + colAt(-14)]).toBe(0); // behind bush A stays dark
  });

  it('produces identical visibility masks when combining a pre-baked static baseMask with mobile observers', () => {
    const staticObs: VisionObserver[] = [{ position: { x: -5, z: 0 }, visionRadius: 12, trueSightRadius: 8 }];
    const mobileObs: VisionObserver[] = [{ position: { x: 10, z: 10 }, visionRadius: 15 }];
    const revealZones = [{ x: -18, z: 0, radius: 4 }];

    const cols = 40;
    const rows = 40;
    const cellSize = 1.5;

    const fullMask = new Uint8Array(cols * rows);
    computeVisibilityMaskGrid(
      index,
      map.bounds,
      cellSize,
      cols,
      rows,
      [...staticObs, ...mobileObs],
      revealZones,
      fullMask
    );

    const staticMask = new Uint8Array(cols * rows);
    computeVisibilityMaskGrid(index, map.bounds, cellSize, cols, rows, staticObs, [], staticMask);

    const combinedMask = new Uint8Array(cols * rows);
    computeVisibilityMaskGrid(
      index,
      map.bounds,
      cellSize,
      cols,
      rows,
      mobileObs,
      revealZones,
      combinedMask,
      staticMask
    );

    expect(Array.from(combinedMask)).toEqual(Array.from(fullMask));
  });
});
