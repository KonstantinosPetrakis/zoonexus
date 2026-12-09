import { describe, expect, it } from 'vitest';
import { NavGrid } from '../../src/pathfinding/nav_grid';
import { AStarPathfinder } from '../../src/pathfinding/astar';
import { MapDefinition } from '../../src/map/types';

describe('AStarPathfinder', () => {
  const wallMap: MapDefinition = {
    id: 'test_astar_wall',
    name: 'AStar Test Map',
    bounds: {
      min: { x: -20, z: -20 },
      max: { x: 20, z: 20 },
    },
    platforms: [],
    ramps: [],
    staticObstacles: [
      // Wall barrier from z = -6 to z = 6 at x between -1 and 1
      [
        { x: -1, z: -6 },
        { x: 1, z: -6 },
        { x: 1, z: 6 },
        { x: -1, z: 6 },
      ],
    ],
    spawns: [],
    landmarks: [],
  };

  it('returns direct single waypoint when line of sight is clear', () => {
    const grid = new NavGrid(wallMap, { cellSize: 0.5, agentRadius: 0.8 });
    const pathfinder = new AStarPathfinder(grid);

    // Both on same side of wall: (-10, 0) to (-5, 0)
    const path = pathfinder.findPath({ x: -10, z: 0 }, { x: -5, z: 0 });

    expect(path.length).toBe(1);
    expect(path[0]!.x).toBe(-5);
    expect(path[0]!.z).toBe(0);
  });

  it('finds path around a wall when direct path is blocked', () => {
    const grid = new NavGrid(wallMap, { cellSize: 0.5, agentRadius: 0.8 });
    const pathfinder = new AStarPathfinder(grid);

    // Start at (-5, 0), Target at (5, 0). Wall blocks x in [-1, 1] from z in [-6, 6].
    const path = pathfinder.findPath({ x: -5, z: 0 }, { x: 5, z: 0 });

    expect(path.length).toBeGreaterThanOrEqual(2);
    // Must reach destination
    const finalPt = path[path.length - 1]!;
    expect(finalPt.x).toBeCloseTo(5, 1);
    expect(finalPt.z).toBeCloseTo(0, 1);

    // Intermediate waypoint must bypass the wall (|z| > 6)
    const bypassed = path.some((pt) => Math.abs(pt.z) >= 5.5);
    expect(bypassed).toBe(true);

    // Every waypoint must be walkable
    for (const pt of path) {
      expect(grid.isWalkable(pt.x, pt.z)).toBe(true);
    }
  });

  it('handles target clicked inside an obstacle by routing to nearest boundary', () => {
    const grid = new NavGrid(wallMap, { cellSize: 0.5, agentRadius: 0.8 });
    const pathfinder = new AStarPathfinder(grid);

    // Start at (-5, 0), Target at (0, 0) which is inside the wall
    const path = pathfinder.findPath({ x: -5, z: 0 }, { x: 0, z: 0 });

    expect(path.length).toBeGreaterThanOrEqual(1);
    const endPt = path[path.length - 1]!;
    expect(grid.isWalkable(endPt.x, endPt.z)).toBe(true);
  });

  it('navigates the full Harvest Valley map efficiently across large distances', async () => {
    const { HARVEST_VALLEY_MAP } = await import('../../src/map/harvest_valley');
    const grid = new NavGrid(HARVEST_VALLEY_MAP);
    const pathfinder = new AStarPathfinder(grid);

    // Blue spawn fountain to Red spawn fountain across the entire map (~280m)
    const t0 = performance.now();
    const path = pathfinder.findPath({ x: -140, z: 0 }, { x: 140, z: 0 });
    const elapsed = performance.now() - t0;

    expect(path.length).toBeGreaterThan(0);
    // Must successfully reach destination across the map
    expect(path[path.length - 1]!.x).toBeCloseTo(140, 1);
    expect(path[path.length - 1]!.z).toBeCloseTo(0, 1);
    expect(elapsed).toBeLessThan(100);

    // Every waypoint must be walkable
    for (const pt of path) {
      expect(grid.isWalkable(pt.x, pt.z)).toBe(true);
    }
  });

  it('navigates across lanes and around central jungle walls without getting stuck', async () => {
    const { HARVEST_VALLEY_MAP } = await import('../../src/map/harvest_valley');
    const grid = new NavGrid(HARVEST_VALLEY_MAP);
    const pathfinder = new AStarPathfinder(grid);

    // From Blue Bot lane to Red Top lane across the central jungle
    const path = pathfinder.findPath({ x: -100, z: -50 }, { x: 80, z: 25 });
    expect(path.length).toBeGreaterThan(0);
    expect(path[path.length - 1]!.x).toBeCloseTo(80, 1);
    expect(path[path.length - 1]!.z).toBeCloseTo(25, 1);

    for (const pt of path) {
      expect(grid.isWalkable(pt.x, pt.z)).toBe(true);
    }
  });
});
