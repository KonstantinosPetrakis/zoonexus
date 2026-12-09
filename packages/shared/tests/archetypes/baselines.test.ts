import { describe, expect, it } from 'vitest';
import {
  computeChampionStats,
  MAGE_BASELINE_ARCHETYPE,
  MARKSMAN_BASELINE_ARCHETYPE,
  TANK_BASELINE_ARCHETYPE,
} from '../../src';

describe('Champion Role Baseline Archetypes', () => {
  it('defines melee Tank baseline with higher base HP/armor and 0 projectile speed', () => {
    expect(TANK_BASELINE_ARCHETYPE.attackType).toBe('melee');
    expect(TANK_BASELINE_ARCHETYPE.projectileSpeed).toBe(0);
    expect(TANK_BASELINE_ARCHETYPE.attackRange).toBe(175);
    expect(TANK_BASELINE_ARCHETYPE.windupDuration).toBeGreaterThan(0);

    const lvl1 = computeChampionStats(TANK_BASELINE_ARCHETYPE, 1);
    const lvl18 = computeChampionStats(TANK_BASELINE_ARCHETYPE, 18);
    expect(lvl1.attackType).toBe('melee');
    expect(lvl1.projectileSpeed).toBe(0);
    expect(lvl1.maxHealth).toBe(650);
    expect(lvl18.maxHealth).toBeGreaterThan(lvl1.maxHealth);
  });

  it('defines ranged Marksman baseline with 550 attack range and fast projectile', () => {
    expect(MARKSMAN_BASELINE_ARCHETYPE.attackType).toBe('ranged');
    expect(MARKSMAN_BASELINE_ARCHETYPE.projectileSpeed).toBe(2100);
    expect(MARKSMAN_BASELINE_ARCHETYPE.attackRange).toBe(550);

    const lvl1 = computeChampionStats(MARKSMAN_BASELINE_ARCHETYPE, 1);
    expect(lvl1.attackType).toBe('ranged');
    expect(lvl1.projectileSpeed).toBe(2100);
    expect(lvl1.attackSpeed).toBeCloseTo(0.658, 3);
  });

  it('preserves ranged metadata on Mage baseline', () => {
    expect(MAGE_BASELINE_ARCHETYPE.attackType).toBe('ranged');
    expect(MAGE_BASELINE_ARCHETYPE.projectileSpeed).toBeGreaterThan(0);
    expect(computeChampionStats(MAGE_BASELINE_ARCHETYPE, 1).attackType).toBe('ranged');
  });
});
