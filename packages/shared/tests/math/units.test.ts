import { describe, expect, it } from 'vitest';
import { MOBA_UNIT_SCALE, metersToMoba, mobaToMeters } from '../../src/config';
import { getMinionWorldStats, MINION_DEFINITIONS } from '../../src/minions/minion_definitions';

describe('MOBA Unit Scaling', () => {
  it('converts MOBA movement speed (335) to world meters/sec', () => {
    const metersPerSec = mobaToMeters(335);
    expect(metersPerSec).toBeCloseTo(6.03, 3);
  });

  it('converts MOBA attack range (550) to world meters', () => {
    const meters = mobaToMeters(550);
    expect(meters).toBeCloseTo(9.9, 2);
  });

  it('converts meters back to MOBA units accurately', () => {
    const originalMoba = 650;
    const meters = mobaToMeters(originalMoba);
    const convertedBack = metersToMoba(meters);
    expect(convertedBack).toBeCloseTo(originalMoba, 4);
  });

  it('preserves zero value', () => {
    expect(mobaToMeters(0)).toBe(0);
    expect(metersToMoba(0)).toBe(0);
  });

  it('populates and caches getMinionWorldStats correctly in world meters', () => {
    const meleeWorld = getMinionWorldStats('melee');
    expect(meleeWorld.attackRange).toBeCloseTo(mobaToMeters(MINION_DEFINITIONS.melee.attackRange), 3);
    expect(meleeWorld.moveSpeed).toBeCloseTo(mobaToMeters(MINION_DEFINITIONS.melee.moveSpeed), 3);
    expect(meleeWorld.projectileSpeed).toBe(0);

    const rangedWorld = getMinionWorldStats('ranged');
    expect(rangedWorld.attackRange).toBeCloseTo(mobaToMeters(MINION_DEFINITIONS.ranged.attackRange), 3);
    expect(rangedWorld.projectileSpeed).toBeCloseTo(mobaToMeters(MINION_DEFINITIONS.ranged.projectileSpeed), 3);

    // Verify cache returns identical reference
    expect(getMinionWorldStats('melee')).toBe(meleeWorld);
  });
});

