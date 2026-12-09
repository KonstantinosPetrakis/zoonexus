import { describe, expect, it } from 'vitest';
import {
  CHAMPION_REGISTRY,
  championDefToArchetype,
  getChampionArchetype,
} from '../../src/champions/registry';
import { computeChampionStats, SpellSlot } from '@zoonexus/shared';

describe('Universal Champion Registry Invariants', () => {
  const championList = Object.values(CHAMPION_REGISTRY);

  it('contains Kikicha, Ignatius, and Lily in the roster', () => {
    expect(championList.length).toBeGreaterThanOrEqual(3);
    expect(CHAMPION_REGISTRY.kikicha).toBeDefined();
    expect(CHAMPION_REGISTRY.ignatius).toBeDefined();
    expect(CHAMPION_REGISTRY.lily).toBeDefined();
  });

  describe.each(championList)('$name ($id)', (champion) => {
    it('has valid identity and role definitions', () => {
      expect(champion.id).toBeTruthy();
      expect(champion.name).toBeTruthy();
      expect(champion.title).toBeTruthy();
      expect(['Mage', 'Assassin', 'Tank', 'Fighter', 'Marksman', 'Support']).toContain(champion.role);
    });

    it('has non-zero positive combat base stats', () => {
      expect(champion.baseStats.maxHealth).toBeGreaterThan(0);
      expect(champion.baseStats.maxMana).toBeGreaterThanOrEqual(0);
      expect(champion.baseStats.attackDamage).toBeGreaterThan(0);
      expect(champion.baseStats.moveSpeed).toBeGreaterThan(0);
      expect(champion.baseStats.attackRange).toBeGreaterThan(0);
    });

    it('defines all 5 required spell slots (P, Q, W, E, R)', () => {
      const requiredSlots: SpellSlot[] = ['P', 'Q', 'W', 'E', 'R'];
      for (const slot of requiredSlots) {
        const spell = champion.spells[slot as 'P' | 'Q' | 'W' | 'E' | 'R'];
        expect(spell).toBeDefined();
        expect(spell.slot).toBe(slot);
        expect(spell.name.trim().length).toBeGreaterThan(0);
        expect(spell.description.trim().length).toBeGreaterThan(0);
        const cd = Array.isArray(spell.cooldownSeconds) ? spell.cooldownSeconds[0]! : spell.cooldownSeconds;
        expect(cd).toBeGreaterThanOrEqual(0);
      }
    });

    it('guarantees slot P is configured as a passive spell', () => {
      expect(champion.spells.P.castType).toBe('passive');
    });

    it('derives a valid specialized ChampionArchetypeDefinition from its own baseStats and statGrowth', () => {
      const arch = getChampionArchetype(champion.id);
      const lvl1 = computeChampionStats(arch, 1);
      expect(lvl1.maxHealth).toBe(champion.baseStats.maxHealth);
      expect(lvl1.attackDamage).toBe(champion.baseStats.attackDamage);
      expect(lvl1.moveSpeed).toBe(champion.baseStats.moveSpeed);
      expect(lvl1.attackRange).toBe(champion.baseStats.attackRange);
    });
  });

  it('produces distinct specialized stats when converting custom ChampionDefinitions', () => {
    const template = championList[0]!;
    const bruiserArch = championDefToArchetype({
      ...template,
      id: 'test_bruiser',
      name: 'Test Bruiser',
      baseStats: {
        ...template.baseStats,
        maxHealth: 660,
        attackDamage: 68,
        armor: 36,
        attackSpeed: 0.71,
      },
      statGrowth: {
        maxHealth: 105,
        attackDamage: 4.5,
        armor: 5.0,
        attackSpeed: 0.03,
      },
    });
    const lvl1 = computeChampionStats(bruiserArch, 1);
    const lvl18 = computeChampionStats(bruiserArch, 18);
    expect(lvl1.maxHealth).toBe(660);
    expect(lvl1.attackDamage).toBe(68);
    expect(lvl1.attackSpeed).toBe(0.71);
    expect(lvl18.attackDamage).toBeGreaterThan(130);
  });
});
