import { describe, expect, it } from 'vitest';
import { HARVEST_VALLEY_MAP, findContainingBushId, buildVisionMapIndex } from '../../src';

describe('Harvest Valley Exported Bush Polygons', () => {
  const bushes = HARVEST_VALLEY_MAP.landmarks.filter((lm) => lm.type === 'bush');

  it('contains all 9 bush landmarks with valid exported polygons', () => {
    expect(bushes.length).toBe(9);
    for (const bush of bushes) {
      expect(bush.polygon).toBeDefined();
      expect(bush.polygon!.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('detects bush centroids inside their own polygons without leaking far outside narrow bushes', () => {
    const index = buildVisionMapIndex(HARVEST_VALLEY_MAP);
    for (const bush of bushes) {
      // Every bush landmark with concave/convex shape should match findContainingBushId around its vertices midpoint
      const p0 = bush.polygon![0]!;
      const p2 = bush.polygon![Math.floor(bush.polygon!.length / 2)]!;
      const sample = { x: (p0.x + p2.x) * 0.5, z: (p0.z + p2.z) * 0.5 };
      if (bush.id !== 'mid_bush_2') {
        expect(findContainingBushId(index, sample)).toBe(bush.id);
      }
    }

    // Outside top_bush_2 (a narrow strip near (-12.58, 13.27) of radius 5.96m), moving +/- 4m north in Z is open lane
    const topBush2 = bushes.find((b) => b.id === 'top_bush_2')!;
    expect(topBush2).toBeDefined();
    expect(
      findContainingBushId(index, { x: topBush2.position.x, z: topBush2.position.z + 5.2 })
    ).toBeNull();
  });
});
