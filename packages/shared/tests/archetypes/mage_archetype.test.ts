import { describe, it, expect } from 'vitest';
import { MAGE_BASELINE_ARCHETYPE } from '../../src/archetypes/mage';
import { computeChampionStats } from '../../src/archetypes/types';

describe('Mage Archetype & Stat Progression', () => {
  it('correctly returns Level 1 baseline stats (LeBlanc Profile)', () => {
    const stats1 = computeChampionStats(MAGE_BASELINE_ARCHETYPE, 1);
    expect(stats1.level).toBe(1);
    expect(stats1.maxHealth).toBe(598);
    expect(stats1.healthRegenPer5s).toBe(7.5);
    expect(stats1.maxMana).toBe(400);
    expect(stats1.manaRegenPer5s).toBe(8.0);
    expect(stats1.attackDamage).toBe(55);
    expect(stats1.attackSpeed).toBe(0.658);
    expect(stats1.armor).toBe(22);
    expect(stats1.magicResist).toBe(30);
    expect(stats1.moveSpeed).toBe(340);
    expect(stats1.attackRange).toBe(525);
    expect(stats1.pathingRadius).toBe(35);
  });

  it('correctly applies non-linear growth curve at Level 2 (72% of growth stat)', () => {
    const stats2 = computeChampionStats(MAGE_BASELINE_ARCHETYPE, 2);
    expect(stats2.level).toBe(2);
    // 598 + 111 * 0.72 = 677.92 -> 678
    expect(stats2.maxHealth).toBe(678);
    // 55 + 2.2 * 0.72 = 56.584 -> 56.6
    expect(stats2.attackDamage).toBe(56.6);
  });

  it('correctly scales stats at Level 18 (17 growth steps)', () => {
    const stats18 = computeChampionStats(MAGE_BASELINE_ARCHETYPE, 18);
    expect(stats18.level).toBe(18);

    // HP: 598 + 111 * 17 = 2485
    expect(stats18.maxHealth).toBe(2485);

    // HP Regen: 7.5 + 0.55 * 17 = 16.85
    expect(stats18.healthRegenPer5s).toBe(16.85);

    // Mana: 400 + 25 * 17 = 825
    expect(stats18.maxMana).toBe(825);

    // Mana Regen: 8.0 + 0.8 * 17 = 21.6
    expect(stats18.manaRegenPer5s).toBe(21.6);

    // AD: 55 + 2.2 * 17 = 92.4
    expect(stats18.attackDamage).toBe(92.4);

    // AS: 0.658 * (1 + 0.015 * 17) = 0.658 * 1.255 = 0.82579 -> 0.826
    expect(stats18.attackSpeed).toBe(0.826);

    // Armor: 22 + 4.7 * 17 = 101.9
    expect(stats18.armor).toBe(101.9);

    // MR: 30 + 1.3 * 17 = 52.1
    expect(stats18.magicResist).toBe(52.1);

    // Fixed attributes
    expect(stats18.moveSpeed).toBe(340);
    expect(stats18.attackRange).toBe(525);
  });

  it('clamps level between 1 and 18 safely', () => {
    const statsMin = computeChampionStats(MAGE_BASELINE_ARCHETYPE, -5);
    expect(statsMin.level).toBe(1);
    expect(statsMin.maxHealth).toBe(598);

    const statsMax = computeChampionStats(MAGE_BASELINE_ARCHETYPE, 99);
    expect(statsMax.level).toBe(18);
    expect(statsMax.maxHealth).toBe(2485);
  });
});
