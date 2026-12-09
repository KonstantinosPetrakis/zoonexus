import { DamageInstance } from './types';

/**
 * Calculates mitigated damage based on damage type and defensive resistances.
 * Standard MOBA formula:
 * Resistance >= 0: Damage Multiplier = 100 / (100 + Resistance)
 * Resistance < 0: Damage Multiplier = 2 - (100 / (100 - Resistance))
 * True damage bypasses all resistances.
 *
 * Supports MR Shred: Reduces target's Magic Resist before mitigation curve.
 */
export function calculateMitigatedDamage(
  damage: DamageInstance,
  armor = 0,
  magicResist = 0,
  mrShredPercent = 0,
  armorPenPercent = 0,
  armorPenFlat = 0,
  magicPenFlat = 0,
  armorShredPercent = 0,
  magicPenPercent = 0
): number {
  if (damage.rawAmount <= 0) return 0;

  switch (damage.type) {
    case 'true':
      return damage.rawAmount;

    case 'physical': {
      let effectiveArmor = armor >= 0
        ? armor * (1 - Math.max(0, Math.min(1, armorShredPercent)))
        : armor;
      if (effectiveArmor > 0) {
        effectiveArmor = effectiveArmor * (1 - Math.max(0, Math.min(1, armorPenPercent)));
        effectiveArmor = Math.max(0, effectiveArmor - Math.max(0, armorPenFlat));
      }
      const multiplier = effectiveArmor >= 0
        ? 100 / (100 + effectiveArmor)
        : 2 - 100 / (100 - effectiveArmor);
      return Math.max(0, damage.rawAmount * multiplier);
    }

    case 'magic': {
      let effectiveMR = magicResist >= 0
        ? magicResist * (1 - Math.max(0, Math.min(1, mrShredPercent)))
        : magicResist;
      if (effectiveMR > 0) {
        effectiveMR = effectiveMR * (1 - Math.max(0, Math.min(1, magicPenPercent)));
        effectiveMR = Math.max(0, effectiveMR - Math.max(0, magicPenFlat));
      }
      const multiplier = effectiveMR >= 0
        ? 100 / (100 + effectiveMR)
        : 2 - 100 / (100 - effectiveMR);
      return Math.max(0, damage.rawAmount * multiplier);
    }
  }
}

/** Calculates bonus Spellblade proc damage from base AD and optional AP ratios. */
export function calculateSpellbladeDamage(
  baseAd: number,
  baseAdMultiplier: number,
  abilityPower = 0,
  apMultiplier = 0
): number {
  return Math.max(0, baseAd * baseAdMultiplier + abilityPower * apMultiplier);
}

/** Linearly scales a value from level 1 (`min`) to level 18 (`max`), rounded to nearest integer. */
export function scaleByLevel(min: number, max: number, level: number): number {
  const clamped = Math.max(1, Math.min(18, level));
  return Math.round(min + ((max - min) * (clamped - 1)) / 17);
}
