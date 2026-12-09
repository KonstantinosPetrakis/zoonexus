import { describe, expect, it } from 'vitest';
import {
  getLanePath,
  getNearestWaypointIndex,
  getNearestForwardWaypointIndex,
  isCellBlacklistedForLane,
  createLaneTransitionValidator,
  generateLaneCenterlines,
  HarvestValleyMapProvider,
  NavGrid,
  AStarPathfinder,
} from '../../src';

describe('Minion Lane Paths & Pure Logic Centerlines', () => {
  it('procedurally generates symmetrical lane centerlines on NavGrid', async () => {
    const provider = new HarvestValleyMapProvider();
    const map = await provider.loadMap('harvest_valley');
    const navGrid = new NavGrid(map);

    const centerlines = generateLaneCenterlines(navGrid);

    expect(centerlines.top.blue.length).toBeGreaterThan(5);
    expect(centerlines.top.red.length).toBeGreaterThan(5);
    expect(centerlines.bot.blue.length).toBeGreaterThan(5);
    expect(centerlines.bot.red.length).toBeGreaterThan(5);

    // Blue paths lead toward positive X (Red base)
    const blueTopEnd = centerlines.top.blue[centerlines.top.blue.length - 1]!;
    expect(blueTopEnd.x).toBeGreaterThan(100);

    const blueBotEnd = centerlines.bot.blue[centerlines.bot.blue.length - 1]!;
    expect(blueBotEnd.x).toBeGreaterThan(100);

    // Red paths lead toward negative X (Blue base)
    const redTopEnd = centerlines.top.red[centerlines.top.red.length - 1]!;
    expect(redTopEnd.x).toBeLessThan(-100);

    const redBotEnd = centerlines.bot.red[centerlines.bot.red.length - 1]!;
    expect(redBotEnd.x).toBeLessThan(-100);
  });

  it('correctly maps getLanePath by team and lane after initialization', () => {
    expect(getLanePath('top', 'blue').length).toBeGreaterThan(0);
    expect(getLanePath('top', 'red').length).toBeGreaterThan(0);
    expect(getLanePath('bot', 'blue').length).toBeGreaterThan(0);
    expect(getLanePath('bot', 'red').length).toBeGreaterThan(0);
  });

  it('finds nearest waypoint index accurately', () => {
    const path = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 20, z: 0 },
      { x: 30, z: 0 },
    ];

    expect(getNearestWaypointIndex({ x: 1, z: 1 }, path)).toBe(0);
    expect(getNearestWaypointIndex({ x: 11, z: -1 }, path)).toBe(1);
    expect(getNearestWaypointIndex({ x: 28, z: 0 }, path)).toBe(3);
  });

  it('enforces forward-only waypoint selection without backtracking', () => {
    const path = [
      { x: -50, z: 55 },
      { x: -20, z: 57 },
      { x: 10, z: 57 },
      { x: 40, z: 57 },
      { x: 80, z: 55 },
    ];

    // For blue team (moving towards +X):
    const blueForwardIdx = getNearestForwardWaypointIndex({ x: 12, z: 57 }, path, 'blue');
    expect(blueForwardIdx).toBeGreaterThanOrEqual(2);
    expect(path[blueForwardIdx]!.x).toBeGreaterThanOrEqual(10);

    // For red team (moving towards -X):
    const redForwardIdx = getNearestForwardWaypointIndex({ x: 5, z: 57 }, path, 'red');
    expect(redForwardIdx).toBeLessThanOrEqual(2);
    expect(path[redForwardIdx]!.x).toBeLessThanOrEqual(10);
  });

  it('correctly classifies blacklisted areas for Top and Bot lanes', () => {
    // In Top lane:
    expect(isCellBlacklistedForLane({ x: 0, z: 20 }, 'top')).toBe(false); // Top lane center road
    expect(isCellBlacklistedForLane({ x: 0, z: 0 }, 'top')).toBe(true);  // Jungle center
    expect(isCellBlacklistedForLane({ x: 0, z: -63.5 }, 'top')).toBe(true); // Bot lane center

    // In Bot lane:
    expect(isCellBlacklistedForLane({ x: 0, z: -63.5 }, 'bot')).toBe(false); // Bot lane center
    expect(isCellBlacklistedForLane({ x: 0, z: 0 }, 'bot')).toBe(true);   // Jungle center
    expect(isCellBlacklistedForLane({ x: 0, z: 20 }, 'bot')).toBe(true);  // Top lane center
  });

  it('procedurally generates walkable centerlines and supports jungle-to-centerline escape', async () => {
    const provider = new HarvestValleyMapProvider();
    const map = await provider.loadMap('harvest_valley');
    const navGrid = new NavGrid(map);

    const centerlines = generateLaneCenterlines(navGrid);

    // Verify all generated centerline points are on or immediately adjacent to walkable cells
    for (const pt of centerlines.top.blue) {
      const nearest = navGrid.findNearestWalkable(pt);
      expect(Math.hypot(pt.x - nearest.x, pt.z - nearest.z)).toBeLessThan(1.5);
    }
    for (const pt of centerlines.bot.blue) {
      const nearest = navGrid.findNearestWalkable(pt);
      expect(Math.hypot(pt.x - nearest.x, pt.z - nearest.z)).toBeLessThan(1.5);
    }

    // Verify vertical centering in lane corridors
    const topCorridorPoints = centerlines.top.blue.filter((p) => p.x >= -50 && p.x <= 50);
    expect(topCorridorPoints.length).toBeGreaterThan(0);
    for (const p of topCorridorPoints) {
      expect(p.z).toBeGreaterThanOrEqual(16);
      expect(p.z).toBeLessThanOrEqual(55);
    }

    const botCorridorPoints = centerlines.bot.blue.filter((p) => p.x >= -50 && p.x <= 50);
    expect(botCorridorPoints.length).toBeGreaterThan(0);
    for (const p of botCorridorPoints) {
      expect(p.z).toBeGreaterThanOrEqual(-68);
      expect(p.z).toBeLessThanOrEqual(-58);
    }

    // Simulate minion dragged into jungle at (x: 0, z: 0)
    const pathfinder = new AStarPathfinder(navGrid);
    const targetCenterlinePoint = centerlines.top.blue.find((p) => p.x >= 0 && p.z > 15)!;

    const escapePath = pathfinder.findPath(
      { x: 0, z: 0 },
      targetCenterlinePoint,
      {
        isTransitionAllowed: createLaneTransitionValidator('top'),
        costModifier: (pos) => (isCellBlacklistedForLane(pos, 'top') ? 3 : 1),
      }
    );

    expect(escapePath.length).toBeGreaterThan(0);
    const finalDest = escapePath[escapePath.length - 1]!;
    // Final destination reaches the lane centerline (z > 15)
    expect(finalDest.z).toBeGreaterThan(15);
  });

  it('verifies lane polylines clear all lane turret collision boundaries while staying within 9m acquisition range', async () => {
    const { findNearestPolylineSegment, TOP_LANE_POLYLINE, BOT_LANE_POLYLINE, MINION_ACQUISITION_RANGE } = await import('../../src');
    const provider = new HarvestValleyMapProvider();
    const map = await provider.loadMap('harvest_valley');

    const laneTurretIds = ['blue_top_turret', 'red_top_turret', 'blue_bot_turret', 'red_bot_turret'];
    const laneTurrets = map.landmarks.filter((l) => laneTurretIds.includes(l.id));

    for (const turret of laneTurrets) {
      const isTop = turret.id.includes('top');
      const polyline = isTop ? TOP_LANE_POLYLINE : BOT_LANE_POLYLINE;
      const { distance } = findNearestPolylineSegment(turret.position, polyline);

      // Clearance: Must not collide into the turret's physical radius (~4.69m)
      expect(distance).toBeGreaterThanOrEqual(4.69);
      // Aggro: Must be well within the 9.0m acquisition range to effortlessly target it
      expect(distance).toBeLessThanOrEqual(MINION_ACQUISITION_RANGE);
    }
  });
});
