import { describe, expect, it } from 'vitest';
import { EntityInventorySlotSnapshot, mobaToMeters } from '@zoonexus/shared';
import { parseNormalCastFromEnv } from '../src/config';
import {
  hasSmiteChampionUpgrade,
  isValidUnitTargetForMode,
  resolveItemCastSpec,
  resolveSpellCastSpec,
} from '../src/game/cast_targeting_helpers';

describe('parseNormalCastFromEnv', () => {
  it('defaults to false when unset or invalid and parses true case-insensitively', () => {
    expect(parseNormalCastFromEnv(undefined)).toBe(false);
    expect(parseNormalCastFromEnv('')).toBe(false);
    expect(parseNormalCastFromEnv('false')).toBe(false);
    expect(parseNormalCastFromEnv('yes')).toBe(false);
    expect(parseNormalCastFromEnv('true')).toBe(true);
    expect(parseNormalCastFromEnv(' TRUE ')).toBe(true);
  });
});

describe('resolveSpellCastSpec', () => {
  it('returns targeting specs for targeted champion spells and null for self-buff E', () => {
    expect(resolveSpellCastSpec('Q', 'kikicha')).toEqual({
      targetMode: 'enemy_unit',
      rangeMeters: mobaToMeters(700),
      aoeRadiusMeters: undefined,
      canHitStructures: undefined,
      shape: 'circle',
    });
    expect(resolveSpellCastSpec('W', 'kikicha')).toEqual({
      targetMode: 'ground',
      rangeMeters: mobaToMeters(900),
      aoeRadiusMeters: mobaToMeters(250),
      shape: 'circle',
    });
    expect(resolveSpellCastSpec('E', 'kikicha')).toBeNull();
    expect(resolveSpellCastSpec('R', 'kikicha')).toEqual({
      targetMode: 'ground',
      rangeMeters: mobaToMeters(1000),
      aoeRadiusMeters: mobaToMeters(325),
      shape: 'circle',
    });

    // Ignatius Q (cone), W (self zone), E (line hook), R (self channel)
    expect(resolveSpellCastSpec('Q', 'ignatius')).toEqual({
      targetMode: 'ground',
      rangeMeters: mobaToMeters(525),
      shape: 'cone',
      widthMeters: undefined,
      angleDeg: 65,
    });
    expect(resolveSpellCastSpec('W', 'ignatius')).toBeNull();
    expect(resolveSpellCastSpec('E', 'ignatius')).toEqual({
      targetMode: 'ground',
      rangeMeters: mobaToMeters(750),
      shape: 'line',
      widthMeters: mobaToMeters(100),
      angleDeg: undefined,
    });
    expect(resolveSpellCastSpec('R', 'ignatius')).toBeNull();

    // Lily Q (line), W (trap), E (self), R (global line)
    expect(resolveSpellCastSpec('Q', 'lily')?.shape).toBe('line');
    expect(resolveSpellCastSpec('W', 'lily')).toEqual({
      targetMode: 'ground',
      rangeMeters: mobaToMeters(750),
      aoeRadiusMeters: mobaToMeters(95),
      shape: 'circle',
    });
    expect(resolveSpellCastSpec('E', 'lily')).toBeNull();
    expect(resolveSpellCastSpec('R', 'lily')?.shape).toBe('line');
  });

  it('returns targeting specs for targeted summoner spells and null for self-cast summoners', () => {
    expect(resolveSpellCastSpec('D', 'kikicha', 'flash')).toEqual({
      targetMode: 'ground',
      rangeMeters: mobaToMeters(400),
    });
    expect(resolveSpellCastSpec('F', 'kikicha', 'ignite')).toEqual({
      targetMode: 'enemy_champion',
      rangeMeters: mobaToMeters(600),
    });
    expect(resolveSpellCastSpec('F', 'kikicha', 'exhaust')).toEqual({
      targetMode: 'enemy_champion',
      rangeMeters: mobaToMeters(650),
    });
    expect(resolveSpellCastSpec('F', 'kikicha', 'smite')).toEqual({
      targetMode: 'smite_target',
      rangeMeters: mobaToMeters(750),
    });

    for (const selfSummoner of ['heal', 'barrier', 'ghost', 'cleanse'] as const) {
      expect(resolveSpellCastSpec('D', 'kikicha', selfSummoner)).toBeNull();
    }
  });
});

describe('resolveItemCastSpec', () => {
  it('returns null for passive and self-cast item actives', () => {
    expect(resolveItemCastSpec('1056')).toBeNull(); // Doran's Ring (passive)
    expect(resolveItemCastSpec('2003')).toBeNull(); // Health Potion (self)
    expect(resolveItemCastSpec('3190')).toBeNull(); // Locket (self)
    expect(resolveItemCastSpec('2420')).toBeNull(); // Stopwatch (self)
  });

  it('returns range and AoE specs for targeted item actives', () => {
    expect(resolveItemCastSpec('3107')).toEqual({
      targetMode: 'ground',
      rangeMeters: mobaToMeters(5500),
      aoeRadiusMeters: mobaToMeters(550),
    }); // Redemption
    expect(resolveItemCastSpec('3146')).toEqual({
      targetMode: 'enemy_champion',
      rangeMeters: mobaToMeters(700),
      aoeRadiusMeters: undefined,
    }); // Hextech Gunblade
    expect(resolveItemCastSpec('3050')).toEqual({
      targetMode: 'ally_champion',
      rangeMeters: mobaToMeters(1200),
      aoeRadiusMeters: undefined,
    }); // Zeke's Convergence
    expect(resolveItemCastSpec('3222')).toEqual({
      targetMode: 'ally_or_self',
      rangeMeters: mobaToMeters(600),
      aoeRadiusMeters: undefined,
    }); // Mikael's Crucible
  });
});

describe('isValidUnitTargetForMode & hasSmiteChampionUpgrade', () => {
  it('filters Smite targets properly with and without Chilling/Challenging Smite', () => {
    const basicInv: EntityInventorySlotSnapshot[] = [
      { slotIndex: 0, itemId: '1039', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 },
    ];
    const chillingInv: EntityInventorySlotSnapshot[] = [
      { slotIndex: 0, itemId: '3706', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 },
    ];
    expect(hasSmiteChampionUpgrade(basicInv)).toBe(false);
    expect(hasSmiteChampionUpgrade(chillingInv)).toBe(true);

    expect(isValidUnitTargetForMode({ entityType: 'monster', team: 'neutral' }, 'smite_target', 'blue')).toBe(true);
    expect(isValidUnitTargetForMode({ entityType: 'minion', team: 'red' }, 'smite_target', 'blue')).toBe(true);
    expect(isValidUnitTargetForMode({ entityType: 'minion', team: 'blue' }, 'smite_target', 'blue')).toBe(false);
    expect(isValidUnitTargetForMode({ entityType: 'objective', team: 'red' }, 'smite_target', 'blue')).toBe(false);
    expect(
      isValidUnitTargetForMode({ entityType: 'champion', team: 'red' }, 'smite_target', 'blue', {
        canSmiteChampions: false,
      })
    ).toBe(false);
    expect(
      isValidUnitTargetForMode({ entityType: 'champion', team: 'red' }, 'smite_target', 'blue', {
        canSmiteChampions: true,
      })
    ).toBe(true);
  });

  it('enforces enemy_unit, enemy_champion, and ally_champion filters', () => {
    expect(
      isValidUnitTargetForMode({ entityType: 'objective', team: 'red' }, 'enemy_unit', 'blue', {
        canHitStructures: false,
      })
    ).toBe(false);
    expect(
      isValidUnitTargetForMode({ entityType: 'minion', team: 'red' }, 'enemy_unit', 'blue')
    ).toBe(true);
    expect(
      isValidUnitTargetForMode({ entityType: 'minion', team: 'red' }, 'enemy_champion', 'blue')
    ).toBe(false);
    expect(
      isValidUnitTargetForMode({ entityType: 'champion', team: 'red' }, 'enemy_champion', 'blue')
    ).toBe(true);
    expect(
      isValidUnitTargetForMode({ entityType: 'champion', team: 'blue' }, 'ally_champion', 'blue')
    ).toBe(true);
    expect(
      isValidUnitTargetForMode({ entityType: 'champion', team: 'red' }, 'ally_champion', 'blue')
    ).toBe(false);
  });
});
