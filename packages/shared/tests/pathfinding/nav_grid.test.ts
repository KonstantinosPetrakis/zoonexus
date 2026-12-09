import { describe, expect, it } from 'vitest';
import { NavGrid } from '../../src/pathfinding/nav_grid';
import { MapDefinition } from '../../src/map/types';

describe('NavGrid', () => {
  const testMap: MapDefinition = {
    id: 'test_grid',
    name: 'Test Grid Map',
    bounds: {
      min: { x: -20, z: -20 },
      max: { x: 20, z: 20 },
    },
    platforms: [],
    ramps: [],
    staticObstacles: [
      // Wall polygon at x: [0, 4], z: [-5, 5]
      [
        { x: 0, z: -5 },
        { x: 4, z: -5 },
        { x: 4, z: 5 },
        { x: 0, z: 5 },
      ],
    ],
    spawns: [],
    landmarks: [
      {
        id: 'test_turret',
        name: 'Turret',
        type: 'turret',
        team: 'red',
        position: { x: 10, z: 0 },
        height: 0,
        radius: 2,
        colorHex: '#ff0000',
      },
      {
        id: 'test_bush',
        name: 'Bush',
        type: 'bush',
        team: 'neutral',
        position: { x: -10, z: 0 },
        height: 0,
        radius: 3,
        colorHex: '#00ff00',
      },
    ],
  };

  it('converts between world coordinates and grid cells correctly', () => {
    const grid = new NavGrid(testMap, { cellSize: 0.5, agentRadius: 0.8 });
    const cell = grid.worldToCell(0, 0);
    const world = grid.cellToWorld(cell.col, cell.row);

    expect(Math.abs(world.x - 0)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(world.z - 0)).toBeLessThanOrEqual(0.5);
  });

  it('marks cells inside and within clearance radius of obstacles as unwalkable', () => {
    const grid = new NavGrid(testMap, { cellSize: 0.5, agentRadius: 0.8 });

    // Inside obstacle: x=2, z=0
    expect(grid.isWalkable(2, 0)).toBe(false);

    // Near obstacle face within agentRadius (0.8m): x = -0.5, z = 0 (dist 0.5 <= 0.8)
    expect(grid.isWalkable(-0.5, 0)).toBe(false);

    // Far from obstacle: x = -10, z = 0
    expect(grid.isWalkable(-10, 0)).toBe(true);
  });

  it('blocks blocking landmarks (turrets) with clearance inflation', () => {
    const grid = new NavGrid(testMap, { cellSize: 0.5, agentRadius: 0.8 });

    // Turret at (10, 0) with radius 2 -> blocked up to radius 2.8
    expect(grid.isWalkable(10, 0)).toBe(false);
    expect(grid.isWalkable(11.5, 0)).toBe(false);

    // Outside turret influence: x = 15, z = 0
    expect(grid.isWalkable(15, 0)).toBe(true);

    // Bush at (-10, 0) is non-blocking
    expect(grid.isWalkable(-10, 0)).toBe(true);
  });

  it('snaps unwalkable points inside an obstacle to nearest walkable cell', () => {
    const grid = new NavGrid(testMap, { cellSize: 0.5, agentRadius: 0.8 });

    // Inside the center of the wall at (2, 0)
    const nearest = grid.findNearestWalkable({ x: 2, z: 0 });
    expect(grid.isWalkable(nearest.x, nearest.z)).toBe(true);
  });

  it('detects raycast line of sight across obstacles', () => {
    const grid = new NavGrid(testMap, { cellSize: 0.5, agentRadius: 0.8 });

    // Line from (-5, 0) to (10, 0) crosses the wall at x=[0, 4] -> blocked
    expect(grid.hasLineOfSight({ x: -5, z: 0 }, { x: 10, z: 0 })).toBe(false);

    // Line from (-5, 10) to (5, 10) is above the wall (wall ends at z=5) -> clear
    expect(grid.hasLineOfSight({ x: -5, z: 10 }, { x: 5, z: 10 })).toBe(true);
  });
});
