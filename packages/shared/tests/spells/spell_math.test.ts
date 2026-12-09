import { describe, expect, it } from 'vitest';
import {
  checkCanUpgradeSpell,
  getPassiveMilestone,
  getPassiveMilestoneIndex,
  calculateCurseclawOnHitDamage,
  calculateDecayingBuffValue,
  calculateDecayingSlow,
  calculateDistanceScaledDamage,
  calculateMissingHpDamage,
  clampToRange,
  isPointInCone2D,
  isTargetInRange,
} from '../../src/spells/spell_math';
import { calculateMitigatedDamage } from '../../src/combat/damage';

describe('Shared Spell Math & Rules', () => {
  describe('Harvest Valley / League Ability Upgrade Rules', () => {
    it('gating for basic abilities (Q, W, E)', () => {
      // Points required
      expect(checkCanUpgradeSpell('Q', 0, 1, 0)).toBe(false);

      // Rank 1: level 1+
      expect(checkCanUpgradeSpell('Q', 0, 1, 1)).toBe(true);

      // Rank 2: level 3+
      expect(checkCanUpgradeSpell('W', 1, 2, 1)).toBe(false);
      expect(checkCanUpgradeSpell('W', 1, 3, 1)).toBe(true);

      // Rank 3: level 5+
      expect(checkCanUpgradeSpell('E', 2, 4, 1)).toBe(false);
      expect(checkCanUpgradeSpell('E', 2, 5, 1)).toBe(true);

      // Rank 4: level 7+
      expect(checkCanUpgradeSpell('Q', 3, 6, 1)).toBe(false);
      expect(checkCanUpgradeSpell('Q', 3, 7, 1)).toBe(true);

      // Rank 5: level 9+
      expect(checkCanUpgradeSpell('Q', 4, 8, 1)).toBe(false);
      expect(checkCanUpgradeSpell('Q', 4, 9, 1)).toBe(true);

      // Cap at 5
      expect(checkCanUpgradeSpell('Q', 5, 18, 1)).toBe(false);
    });

    it('gating for ultimate ability (R)', () => {
      // Rank 1: level 6+
      expect(checkCanUpgradeSpell('R', 0, 5, 1)).toBe(false);
      expect(checkCanUpgradeSpell('R', 0, 6, 1)).toBe(true);

      // Rank 2: level 11+
      expect(checkCanUpgradeSpell('R', 1, 10, 1)).toBe(false);
      expect(checkCanUpgradeSpell('R', 1, 11, 1)).toBe(true);

      // Rank 3: level 16+
      expect(checkCanUpgradeSpell('R', 2, 15, 1)).toBe(false);
      expect(checkCanUpgradeSpell('R', 2, 16, 1)).toBe(true);

      // Cap at 3
      expect(checkCanUpgradeSpell('R', 3, 18, 1)).toBe(false);
    });
  });

  describe('Passive Milestone Resolution', () => {
    it('resolves milestones correctly across levels 1-18', () => {
      expect(getPassiveMilestone(1)).toBe(0);
      expect(getPassiveMilestone(6)).toBe(0);
      expect(getPassiveMilestone(7)).toBe(1);
      expect(getPassiveMilestone(12)).toBe(1);
      expect(getPassiveMilestone(13)).toBe(2);
      expect(getPassiveMilestone(18)).toBe(2);
    });
  });

  describe('Curseclaw % Max HP Damage Calculation', () => {
    it('calculates % max HP with AP scaling (+1% per 100 AP)', () => {
      const targetHp = 2000;
      // 3% base, 0 AP -> 60 damage
      expect(calculateCurseclawOnHitDamage(targetHp, 0, 0.03, 0.01)).toBe(60);

      // 3% base, 100 AP -> (3% + 1%) * 2000 = 80 damage
      expect(calculateCurseclawOnHitDamage(targetHp, 100, 0.03, 0.01)).toBe(80);

      // 6% base (rank 5), 250 AP -> (6% + 2.5%) * 2000 = 8.5% * 2000 = 170 damage
      expect(calculateCurseclawOnHitDamage(targetHp, 250, 0.06, 0.01)).toBeCloseTo(170);
    });
  });

  describe('Decaying Slow Calculation', () => {
    it('decays linearly from initial percent to zero', () => {
      // 50% slow over 2s
      expect(calculateDecayingSlow(0.5, 2.0, 2.0)).toBe(0.5);
      expect(calculateDecayingSlow(0.5, 1.0, 2.0)).toBe(0.25);
      expect(calculateDecayingSlow(0.5, 0, 2.0)).toBe(0);
    });
  });

  describe('Range and Position Utilities', () => {
    it('evaluates target in range with hitbox radius', () => {
      const origin = { x: 0, z: 0 };
      const target = { x: 10, z: 0 };
      expect(isTargetInRange(origin, target, 9)).toBe(false);
      expect(isTargetInRange(origin, target, 10)).toBe(true);
      expect(isTargetInRange(origin, target, 9, 1.5)).toBe(true);
    });

    it('clamps position to maximum range along direction', () => {
      const origin = { x: 0, z: 0 };
      const target = { x: 20, z: 0 };
      const clamped = clampToRange(origin, target, 10);
      expect(clamped.x).toBeCloseTo(10);
      expect(clamped.z).toBeCloseTo(0);
    });
  });

  describe('MR Shred in Damage Mitigation', () => {
    it('reduces effective MR by shred percentage', () => {
      const damage = { rawAmount: 100, type: 'magic' as const };
      // 100 MR without shred: 100 / (100 + 100) = 50% damage = 50
      expect(calculateMitigatedDamage(damage, 0, 100, 0)).toBe(50);

      // 100 MR with 25% shred -> 75 effective MR -> 100 / 175 = 57.14 damage
      const shredded = calculateMitigatedDamage(damage, 0, 100, 0.25);
      expect(shredded).toBeCloseTo(100 / 1.75);
    });
  });

  describe('Extended Hero Spell Math Utilities', () => {
    it('resolves custom passive milestone schedules', () => {
      expect(getPassiveMilestoneIndex(1, [1, 6, 11, 16])).toBe(0);
      expect(getPassiveMilestoneIndex(6, [1, 6, 11, 16])).toBe(1);
      expect(getPassiveMilestoneIndex(11, [1, 6, 11, 16])).toBe(2);
      expect(getPassiveMilestoneIndex(18, [1, 6, 11, 16])).toBe(3);
    });

    it('computes Lily Q distance-scaled damage and R missing HP execute bonus', () => {
      expect(calculateDistanceScaledDamage(100, 0, 1200, 2.5)).toBeCloseTo(100);
      expect(calculateDistanceScaledDamage(100, 600, 1200, 2.5)).toBeCloseTo(175);
      expect(calculateDistanceScaledDamage(100, 1600, 1200, 2.5)).toBeCloseTo(250);
      expect(calculateMissingHpDamage(200, 500, 1500, 0.2)).toBeCloseTo(400);
    });

    it('detects 2D forward cones and decays buffs linearly', () => {
      expect(
        isPointInCone2D({ x: 0, z: 0 }, { x: 0, z: 1 }, { x: 1, z: 5 }, 10, (65 * Math.PI) / 180 / 2)
      ).toBe(true);
      expect(
        isPointInCone2D({ x: 0, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -4 }, 10, (65 * Math.PI) / 180 / 2)
      ).toBe(false);
      expect(calculateDecayingBuffValue(0.4, 2.5, 2.5)).toBeCloseTo(0.4);
      expect(calculateDecayingBuffValue(0.4, 1.25, 2.5)).toBeCloseTo(0.2);
    });
  });
});
