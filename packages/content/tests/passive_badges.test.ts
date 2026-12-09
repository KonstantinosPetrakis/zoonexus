import { describe, expect, it } from 'vitest';
import {
  ITEM_CATALOG_BY_ID,
  KIKICHA,
  PASSIVE_STATUS_REGISTRY,
  resolveEntityStatusBadges,
} from '../src';

describe('Passive Status Badge Registry', () => {
  it('defines explanatory altar and Vilemaw (Primal Harvest) passives', () => {
    const badges = resolveEntityStatusBadges(
      {
        activeBadges: [
          { id: 'west_altar' },
          { id: 'east_altar' },
          { id: 'altar_ascendancy' },
          { id: 'primal_harvest', remainingSec: 120 },
          { id: 'bramblehorn_shred', stacks: 15 },
        ],
      },
      null,
      ITEM_CATALOG_BY_ID
    );

    const byId = new Map(badges.map((b) => [b.id, b]));
    expect(byId.get('west_altar')?.label).toContain('WEST ALTAR');
    expect(byId.get('west_altar')?.title).toContain('+3 bonus gold');

    expect(byId.get('east_altar')?.label).toContain('EAST ALTAR');
    expect(byId.get('east_altar')?.title).toContain('+3 bonus gold');

    expect(byId.get('altar_ascendancy')?.label).toContain('DUAL ALTAR (+10% AD/AP)');
    expect(byId.get('altar_ascendancy')?.title).toContain('+10% Attack Damage');
    expect(byId.get('altar_ascendancy')?.title).toContain('+10% Ability Power');

    const primal = byId.get('primal_harvest');
    expect(primal?.label).toContain('PRIMAL HARVEST (120s)');
    expect(primal?.title).toContain('+30% Attack Speed');
    expect(primal?.title).toContain('+10% Cooldown Reduction');
    expect(primal?.title).toContain('+50% Base Health & Mana Regen');
    expect(primal?.auraKey).toBe('primal_harvest');

    const shred = byId.get('bramblehorn_shred');
    expect(shred?.label).toContain('CARAPACE -15');
    expect(shred?.title).toContain('15');
  });

  it('resolves generic activeBadges entries with stacks, valueText, and timers', () => {
    const badges = resolveEntityStatusBadges(
      {
        activeBadges: [
          { id: 'awakened_dragon', stacks: 2, remainingSec: 4.5, valueText: '+50% AS' },
          { id: 'unregistered_custom_id' },
        ],
      },
      null,
      ITEM_CATALOG_BY_ID
    );

    expect(badges).toHaveLength(1);
    expect(badges[0].id).toBe('awakened_dragon');
    expect(badges[0].label).toContain('AWAKENED x2 +50% AS (4.5s)');
    expect(badges[0].title).toBe(PASSIVE_STATUS_REGISTRY.awakened_dragon.description);
    expect(badges[0].auraKey).toBe('shojin');
  });

  it('exposes data-driven statRows on Kikicha innate passive P', () => {
    expect(KIKICHA.spells.P.statRows).toEqual([
      { label: 'Trigger', value: 'Basic attacks only (16s global CD)' },
      { label: 'Charm Duration', value: '0.75s / 1.00s / 1.25s' },
      { label: 'MR Shred', value: '15% / 20% / 25% (for 3.0s)' },
      { label: 'Base Damage', value: '20 / 55 / 105 (+20% AP)' },
      { label: 'Milestones', value: 'Levels 1 / 7 / 13' },
    ]);
  });

  it('resolves minion Primal Harvest passive badges with exact stats per minion type', () => {
    const meleeBadges = resolveEntityStatusBadges(
      { activeBadges: [{ id: 'primal_harvest_minion_melee' }] },
      null,
      ITEM_CATALOG_BY_ID
    );
    expect(meleeBadges[0]?.label).toContain('PRIMAL HARVEST');
    expect(meleeBadges[0]?.title).toContain('+15 Attack Damage');
    expect(meleeBadges[0]?.title).toContain('+20 Armor');
    expect(meleeBadges[0]?.title).toContain('+20 Magic Resist');
    expect(meleeBadges[0]?.title).toContain('+75 Attack Range');

    const siegeBadges = resolveEntityStatusBadges(
      { activeBadges: [{ id: 'primal_harvest_minion_siege' }] },
      null,
      ITEM_CATALOG_BY_ID
    );
    expect(siegeBadges[0]?.title).toContain('+50 Attack Damage');
    expect(siegeBadges[0]?.title).toContain('+350 Attack Range');
  });
});
