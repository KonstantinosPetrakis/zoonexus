import { describe, expect, it } from 'vitest';
import { HarvestValleyMapProvider } from '../../src/map/harvest_valley';
import {
  checkIsOnRamp,
  computeElevation,
  computeRampElevation,
  getPlayerLocationInfo,
} from '../../src/map/elevation';
import { isPointInPolygon2D } from '../../src/math/collision2d';
import { NavGrid } from '../../src/pathfinding/nav_grid';
import { Vector2D } from '../../src/math/vector2d';

describe('Map Elevation & Ramp Navigation', () => {
  const provider = new HarvestValleyMapProvider();

  it('calculates floor 1 elevation accurately', async () => {
    const map = await provider.loadMap('harvest_valley');
    // On Floor 1 center (0, 0)
    expect(computeElevation(0, 0, map)).toBe(0);
    expect(checkIsOnRamp(0, 0, map)).toBe(false);
  });

  it('calculates floor 2 elevation accurately', async () => {
    const map = await provider.loadMap('harvest_valley');
    // On Floor 2 Blue Base (-135, 0)
    expect(computeElevation(-135, 0, map)).toBe(3);
    expect(checkIsOnRamp(-135, 0, map)).toBe(false);
  });

  it('calculates floor 3 elevation accurately', async () => {
    const map = await provider.loadMap('harvest_valley');
    // On Floor 3 Blue Spawn (-162, 0)
    expect(computeElevation(-162, 0, map)).toBe(6);
    expect(checkIsOnRamp(-162, 0, map)).toBe(false);
  });

  it('interpolates ramp elevation between Floor 2 and Floor 3', async () => {
    const map = await provider.loadMap('harvest_valley');
    const ramp = map.ramps.find((r) => r.id === 'ramp_blue_top_3_2');
    expect(ramp).toBeDefined();
    if (!ramp) return;

    // Endpoints
    const startElevation = computeElevation(ramp.entryPointA.x, ramp.entryPointA.z, map);
    expect(startElevation).toBe(3);

    const endElevation = computeElevation(ramp.entryPointB.x, ramp.entryPointB.z, map);
    expect(endElevation).toBe(6);

    // Midpoint
    const midX = (ramp.entryPointA.x + ramp.entryPointB.x) / 2;
    const midZ = (ramp.entryPointA.z + ramp.entryPointB.z) / 2;
    expect(checkIsOnRamp(midX, midZ, map)).toBe(true);

    const midElevation = computeElevation(midX, midZ, map);
    expect(midElevation).toBeCloseTo(4.5, 1);
  });

  it('provides human-readable location captions', async () => {
    const map = await provider.loadMap('harvest_valley');

    const blueSpawnLoc = getPlayerLocationInfo(-162, 0, map);
    expect(blueSpawnLoc.areaName).toBe('Blue Spawn Fountain');
    expect(blueSpawnLoc.floor).toBe(3);

    const blueBaseLoc = getPlayerLocationInfo(-130, 0, map);
    expect(blueBaseLoc.areaName).toBe('Blue Base Courtyard');
    expect(blueBaseLoc.floor).toBe(2);

    const vilemawLoc = getPlayerLocationInfo(0, 60, map);
    expect(vilemawLoc.areaName).toBe("Vilemaw's Lair");
    expect(vilemawLoc.floor).toBe(1);

    const rampLoc = getPlayerLocationInfo(-155, 26, map);
    expect(rampLoc.isOnRamp).toBe(true);
    expect(rampLoc.areaName).toContain('Ramp');
  });

  it('keeps bottom lane elevation strictly at 0m without false Blue Base Courtyard elevation spikes', async () => {
    const map = await provider.loadMap('harvest_valley');

    // Bottom lane positions just outside ramp_blue_bot_2_1
    const botLanePoints = [
      { x: -115, z: -80 },
      { x: -110, z: -80 },
      { x: -100, z: -75 },
    ];

    for (const pt of botLanePoints) {
      const elev = computeElevation(pt.x, pt.z, map);
      const loc = getPlayerLocationInfo(pt.x, pt.z, map);
      expect(elev).toBe(0);
      expect(loc.floor).toBe(1);
      expect(loc.areaName).not.toBe('Blue Base Courtyard');
    }
  });

  it('keeps every ramp flush with start/end heights across full seam edges without corner bumps', async () => {
    const map = await provider.loadMap('harvest_valley');
    expect(map.ramps.length).toBe(8);

    for (const ramp of map.ramps) {
      const poly = ramp.polygon;
      expect(poly.length).toBe(4);

      let lowEdgeIdx = 0;
      let bestDistSq = Infinity;
      for (let i = 0; i < 4; i++) {
        const p0 = poly[i]!;
        const p1 = poly[(i + 1) % 4]!;
        const mx = (p0.x + p1.x) * 0.5;
        const mz = (p0.z + p1.z) * 0.5;
        const dSq = (mx - ramp.entryPointA.x) ** 2 + (mz - ramp.entryPointA.z) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          lowEdgeIdx = i;
        }
      }

      const a0 = poly[lowEdgeIdx]!;
      const a1 = poly[(lowEdgeIdx + 1) % 4]!;
      const b1 = poly[(lowEdgeIdx + 2) % 4]!;
      const b0 = poly[(lowEdgeIdx + 3) % 4]!;

      // Every point along the entire low edge must equal heightStart (zero end bumps)
      for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
        const lowPt = { x: a0.x + (a1.x - a0.x) * frac, z: a0.z + (a1.z - a0.z) * frac };
        expect(computeRampElevation(lowPt.x, lowPt.z, ramp)).toBeCloseTo(ramp.heightStart, 3);
        expect(computeElevation(lowPt.x, lowPt.z, map)).toBeCloseTo(ramp.heightStart, 2);

        const highPt = { x: b0.x + (b1.x - b0.x) * frac, z: b0.z + (b1.z - b0.z) * frac };
        expect(computeRampElevation(highPt.x, highPt.z, ramp)).toBeCloseTo(ramp.heightEnd, 3);
        expect(computeElevation(highPt.x, highPt.z, map)).toBeCloseTo(ramp.heightEnd, 2);
      }

      // Crossing from low edge to high edge must be strictly monotonic
      for (const u of [0.1, 0.5, 0.9]) {
        const start = { x: a0.x + (a1.x - a0.x) * u, z: a0.z + (a1.z - a0.z) * u };
        const end = { x: b0.x + (b1.x - b0.x) * u, z: b0.z + (b1.z - b0.z) * u };
        let prev = ramp.heightStart - 1e-4;
        for (let step = 0; step <= 10; step++) {
          const t = step / 10;
          const pt = { x: start.x + (end.x - start.x) * t, z: start.z + (end.z - start.z) * t };
          const h = computeRampElevation(pt.x, pt.z, ramp);
          expect(h).toBeGreaterThanOrEqual(prev - 1e-6);
          prev = h;
        }
      }
    }
  });

  it('eliminates elevation drop-off gaps around Blue and Red spawn walls', async () => {
    const map = await provider.loadMap('harvest_valley');
    const navGrid = new NavGrid(map);
    const isInsideObstacle = (pt: Vector2D) =>
      map.staticObstacles.some((obs) => obs.length >= 3 && isPointInPolygon2D(pt, obs, 0.02));

    for (const side of ['blue', 'red'] as const) {
      const spawnX = side === 'blue' ? -162 : 162;
      const wallCandidates = map.staticObstacles.filter((obs) => {
        if (obs.length < 10) return false;
        const avgX = obs.reduce((s, p) => s + p.x, 0) / obs.length;
        const avgZ = obs.reduce((s, p) => s + p.z, 0) / obs.length;
        return Math.hypot(avgX - spawnX, avgZ) < 25;
      });
      expect(wallCandidates.length).toBeGreaterThan(0);

      for (const wall of wallCandidates) {
        for (let i = 0; i < wall.length; i++) {
          const a = wall[i]!;
          const b = wall[(i + 1) % wall.length]!;
          const ex = b.x - a.x;
          const ez = b.z - a.z;
          const len = Math.hypot(ex, ez);
          if (len < 1e-3) continue;
          const nx = -ez / len;
          const nz = ex / len;

          for (const frac of [0.25, 0.5, 0.75]) {
            const edgePt = { x: a.x + ex * frac, z: a.z + ez * frac };
            for (const sign of [-1, 1]) {
              for (const offset of [0.35, 0.75, 1.4]) {
                const probe = { x: edgePt.x + sign * nx * offset, z: edgePt.z + sign * nz * offset };
                if (isInsideObstacle(probe) || !navGrid.isWalkable(probe.x, probe.z)) continue;
                // Every walkable point around the spawn wall must be on Floor 2 (>= 3m), ramp, or Floor 3 (6m)
                expect(computeElevation(probe.x, probe.z, map)).toBeGreaterThanOrEqual(3);
              }
            }
          }
        }
      }
    }
  });
});
