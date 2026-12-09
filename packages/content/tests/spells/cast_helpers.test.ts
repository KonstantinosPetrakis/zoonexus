import { describe, expect, it } from 'vitest';
import { GameEntity } from '@zoonexus/shared';
import {
  isInstantSelfCastSpell,
  doesSpellInterruptMovement,
  isSlotInstantSelfCast,
  getSpellDefinitionForSlot,
  SUMMONER_SPELL_REGISTRY,
  KIKICHA,
} from '../../src';

describe('Spell Cast Helpers & Movement Interruption Rules', () => {
  it('correctly classifies summoner spells based on castType', () => {
    // Self-cast summoner spells preserve movement
    expect(isInstantSelfCastSpell(SUMMONER_SPELL_REGISTRY.ghost)).toBe(true);
    expect(isInstantSelfCastSpell(SUMMONER_SPELL_REGISTRY.cleanse)).toBe(true);
    expect(isInstantSelfCastSpell(SUMMONER_SPELL_REGISTRY.barrier)).toBe(true);
    expect(isInstantSelfCastSpell(SUMMONER_SPELL_REGISTRY.heal)).toBe(true);

    // Targeted and ground-cast summoner spells interrupt movement
    expect(isInstantSelfCastSpell(SUMMONER_SPELL_REGISTRY.flash)).toBe(false);
    expect(isInstantSelfCastSpell(SUMMONER_SPELL_REGISTRY.ignite)).toBe(false);
    expect(isInstantSelfCastSpell(SUMMONER_SPELL_REGISTRY.smite)).toBe(false);
    expect(isInstantSelfCastSpell(SUMMONER_SPELL_REGISTRY.exhaust)).toBe(false);

    expect(doesSpellInterruptMovement(SUMMONER_SPELL_REGISTRY.flash)).toBe(true);
    expect(doesSpellInterruptMovement(SUMMONER_SPELL_REGISTRY.ghost)).toBe(false);
  });

  it('correctly classifies champion abilities for Kikicha', () => {
    // Passive and E (Curseclaw self-buff) are instant self-cast
    expect(isInstantSelfCastSpell(KIKICHA.spells.P)).toBe(true);
    expect(isInstantSelfCastSpell(KIKICHA.spells.E)).toBe(true);

    // Q (unit projectile), W (ground AoE), R (dash) interrupt or take over movement
    expect(isInstantSelfCastSpell(KIKICHA.spells.Q)).toBe(false);
    expect(isInstantSelfCastSpell(KIKICHA.spells.W)).toBe(false);
    expect(isInstantSelfCastSpell(KIKICHA.spells.R)).toBe(false);
  });

  it('respects explicit interruptsMovement flag overrides', () => {
    const customSelfSpell = {
      ...KIKICHA.spells.E,
      interruptsMovement: true, // Channeled self-cast that freezes unit
    };
    expect(isInstantSelfCastSpell(customSelfSpell)).toBe(false);
    expect(doesSpellInterruptMovement(customSelfSpell)).toBe(true);

    const customTargetSpell = {
      ...KIKICHA.spells.Q,
      interruptsMovement: false, // Instant targeted spell that casts while running
    };
    expect(isInstantSelfCastSpell(customTargetSpell)).toBe(true);
    expect(doesSpellInterruptMovement(customTargetSpell)).toBe(false);
  });

  it('resolves slot definitions and classifies entity slots', () => {
    const testEntity: GameEntity = {
      id: 1,
      champion: { championId: 'kikicha' },
      championSpells: {
        spellPoints: 0,
        passiveMilestone: 1,
        slots: {
          P: { rank: 1, cooldownRemaining: 0, maxCooldown: 16 },
          Q: { rank: 1, cooldownRemaining: 0, maxCooldown: 8 },
          W: { rank: 1, cooldownRemaining: 0, maxCooldown: 12 },
          E: { rank: 1, cooldownRemaining: 0, maxCooldown: 14 },
          R: { rank: 1, cooldownRemaining: 0, maxCooldown: 80 },
          D: { rank: 1, cooldownRemaining: 0, maxCooldown: 210 },
          F: { rank: 1, cooldownRemaining: 0, maxCooldown: 300 },
        },
        summonerSpells: {
          D: 'cleanse',
          F: 'flash',
        },
      },
    };

    expect(getSpellDefinitionForSlot(testEntity, 'E')?.id).toBe('kikicha_e');
    expect(getSpellDefinitionForSlot(testEntity, 'D')?.id).toBe('cleanse');
    expect(getSpellDefinitionForSlot(testEntity, 'F')?.id).toBe('flash');

    // Slot checks
    expect(isSlotInstantSelfCast(testEntity, 'P')).toBe(true);
    expect(isSlotInstantSelfCast(testEntity, 'E')).toBe(true);
    expect(isSlotInstantSelfCast(testEntity, 'D')).toBe(true); // Cleanse
    expect(isSlotInstantSelfCast(testEntity, 'Q')).toBe(false);
    expect(isSlotInstantSelfCast(testEntity, 'W')).toBe(false);
    expect(isSlotInstantSelfCast(testEntity, 'R')).toBe(false);
    expect(isSlotInstantSelfCast(testEntity, 'F')).toBe(false); // Flash
  });
});
