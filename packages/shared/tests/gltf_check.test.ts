import { describe, expect, it } from 'vitest';
import { HarvestValleyMapProvider } from '../src/map/harvest_valley';

describe('Harvest Valley Map Alignment & Collision Bounds', () => {
  const provider = new HarvestValleyMapProvider();

  it('aligns cardinal landmarks correctly', async () => {
    const map = await provider.loadMap('harvest_valley');

    // Blue spawn must be in the West (x < 0)
    const blueSpawn = map.spawns.find((s) => s.team === 'blue');
    expect(blueSpawn).toBeDefined();
    expect(blueSpawn!.position.x).toBeLessThan(-100);

    // Red spawn must be in the East (x > 0)
    const redSpawn = map.spawns.find((s) => s.team === 'red');
    expect(redSpawn).toBeDefined();
    expect(redSpawn!.position.x).toBeGreaterThan(100);

    // Vilemaw must be in the North (z > 0)
    const vilemaw = map.landmarks.find((l) => l.type === 'vilemaw');
    expect(vilemaw).toBeDefined();
    expect(vilemaw!.position.z).toBeGreaterThan(40);
  });

  it('ensures all static obstacles are valid polygons with at least 3 vertices', async () => {
    const map = await provider.loadMap('harvest_valley');
    expect(map.staticObstacles.length).toBeGreaterThan(0);

    for (const poly of map.staticObstacles) {
      expect(poly.length).toBeGreaterThanOrEqual(3);
    }
  });
});
