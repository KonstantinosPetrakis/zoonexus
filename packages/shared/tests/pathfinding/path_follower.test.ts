import { describe, expect, it } from 'vitest';
import { stepPath } from '../../src/pathfinding/path_follower';
import { MapDefinition } from '../../src/map/types';

describe('PathFollower stepPath', () => {
  const openMap: MapDefinition = {
    id: 'test_open',
    name: 'Open Test',
    bounds: { min: { x: -100, z: -100 }, max: { x: 100, z: 100 } },
    platforms: [],
    ramps: [],
    staticObstacles: [],
    spawns: [],
    landmarks: [],
  };

  it('steps along waypoints sequentially and arrives at final target', () => {
    const waypoints = [
      { x: 5, z: 0 },
      { x: 10, z: 0 },
    ];
    let pos = { x: 0, z: 0 };
    let path = [...waypoints];
    const speed = 5;
    const dt = 1.0; // moves 5 units per step

    // Step 1: moves to (5, 0) and reaches waypoint 1
    const res1 = stepPath(pos, path, speed, dt, 0.8, openMap);
    expect(res1.nextPos.x).toBeCloseTo(5, 2);
    expect(res1.remainingPath.length).toBe(1);
    expect(res1.arrived).toBe(false);

    pos = res1.nextPos;
    path = res1.remainingPath;

    // Step 2: moves to (10, 0) and reaches final waypoint
    const res2 = stepPath(pos, path, speed, dt, 0.8, openMap);
    expect(res2.nextPos.x).toBeCloseTo(10, 2);
    expect(res2.remainingPath.length).toBe(0);
    expect(res2.arrived).toBe(true);
  });

  it('handles empty path with immediate arrived status', () => {
    const res = stepPath({ x: 3, z: 3 }, [], 5, 0.1, 0.8, openMap);
    expect(res.arrived).toBe(true);
    expect(res.nextPos.x).toBe(3);
    expect(res.nextPos.z).toBe(3);
  });

  it('does not discard remaining waypoints when colliding with an obstacle on intermediate step', () => {
    const obstacleMap: MapDefinition = {
      id: 'test_obs',
      name: 'Obstacle Test',
      bounds: { min: { x: -100, z: -100 }, max: { x: 100, z: 100 } },
      platforms: [],
      ramps: [],
      staticObstacles: [
        // Wall at x: [4, 6], z: [-10, 10]
        [
          { x: 4, z: -10 },
          { x: 6, z: -10 },
          { x: 6, z: 10 },
          { x: 4, z: 10 },
        ],
      ],
      spawns: [],
      landmarks: [],
    };

    // Path wants to go to (5, 0) then (15, 0)
    const waypoints = [
      { x: 5, z: 0 },
      { x: 15, z: 0 },
    ];
    const pos = { x: 0, z: 0 };
    const speed = 10;
    const dt = 1.0;

    // Entity moves towards (5, 0) but collides with wall at x=4 (radius 0.8 -> stops around 3.2)
    const res = stepPath(pos, waypoints, speed, dt, 0.8, obstacleMap);

    // Entity is stopped near wall
    expect(res.nextPos.x).toBeLessThanOrEqual(3.2);
    // Crucially: waypoint (5, 0) is NOT reached, so the remaining waypoints must NOT be discarded
    expect(res.arrived).toBe(false);
    expect(res.remainingPath.length).toBe(2);
  });
});
