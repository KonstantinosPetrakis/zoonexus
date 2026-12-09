import { describe, expect, it } from 'vitest';
import { HARVEST_VALLEY_MAP } from '@zoonexus/shared';
import {
  computeMinimapProjection,
  fogMaskRowToWorldRow,
  minimapToWorld,
  worldToMinimap,
} from '../src/game/minimap_projection';

describe('minimap_projection', () => {
  it('preserves map orientation (+X right, +Z up) and aspect ratio', () => {
    const proj = computeMinimapProjection(HARVEST_VALLEY_MAP.bounds, 420, 192, 6);

    const westSouth = worldToMinimap(
      HARVEST_VALLEY_MAP.bounds.min.x,
      HARVEST_VALLEY_MAP.bounds.min.z,
      proj
    );
    const eastNorth = worldToMinimap(
      HARVEST_VALLEY_MAP.bounds.max.x,
      HARVEST_VALLEY_MAP.bounds.max.z,
      proj
    );

    expect(eastNorth.px).toBeGreaterThan(westSouth.px);
    expect(eastNorth.py).toBeLessThan(westSouth.py);
  });

  it('round-trips worldToMinimap -> minimapToWorld cleanly and clamps outside drags', () => {
    const proj = computeMinimapProjection(HARVEST_VALLEY_MAP.bounds, 420, 192, 6);
    const sample = { x: -64.14, z: 12.78 };
    const screenPt = worldToMinimap(sample.x, sample.z, proj);
    const inverted = minimapToWorld(screenPt.px, screenPt.py, proj);

    expect(inverted.x).toBeCloseTo(sample.x, 4);
    expect(inverted.z).toBeCloseTo(sample.z, 4);

    const clampedOut = minimapToWorld(-500, 9999, proj);
    expect(clampedOut.x).toBe(HARVEST_VALLEY_MAP.bounds.min.x);
    expect(clampedOut.z).toBe(HARVEST_VALLEY_MAP.bounds.min.z);
  });

  it('flips FoW mask rows cleanly between top-down canvas ImageData and world grid', () => {
    expect(fogMaskRowToWorldRow(0, 100)).toBe(99);
    expect(fogMaskRowToWorldRow(99, 100)).toBe(0);
    expect(fogMaskRowToWorldRow(25, 100)).toBe(74);
  });
});
