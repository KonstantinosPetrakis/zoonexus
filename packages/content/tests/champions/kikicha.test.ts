import { describe, expect, it } from 'vitest';
import { KIKICHA } from '../../src/champions/kikicha';
import { canUpgradeSpell, getSpellRankValue, getPassiveMilestone } from '../../src/spells/types';

describe('Champion: Kikicha (The Nocturnal Hex)', () => {
  it('has consistent baseline statistics', () => {
    expect(KIKICHA.id).toBe('kikicha');
    expect(KIKICHA.role).toBe('Mage');
    expect(KIKICHA.title).toBe('The Nocturnal Hex');
    expect(KIKICHA.baseStats.maxHealth).toBe(598);
    expect(KIKICHA.baseStats.maxMana).toBe(400);
    expect(KIKICHA.baseStats.healthRegenPer5s).toBe(7.5);
    expect(KIKICHA.baseStats.manaRegenPer5s).toBe(8.0);
    expect(KIKICHA.baseStats.attackRange).toBe(525);
  });

  it('defines stat growth per level', () => {
    expect(KIKICHA.statGrowth?.maxHealth).toBe(111);
    expect(KIKICHA.statGrowth?.healthRegenPer5s).toBe(0.55);
    expect(KIKICHA.statGrowth?.maxMana).toBe(25);
    expect(KIKICHA.statGrowth?.manaRegenPer5s).toBe(0.8);
    expect(KIKICHA.statGrowth?.attackDamage).toBe(2.2);
    expect(KIKICHA.statGrowth?.armor).toBe(4.7);
    expect(KIKICHA.statGrowth?.magicResist).toBe(1.3);
  });

  it('defines passive spell with 3 milestone levels', () => {
    const p = KIKICHA.spells.P;
    expect(p.castType).toBe('passive');
    expect(p.cooldownSeconds).toBe(16);
    if (p.castType === 'passive' && p.passiveKind === 'on_hit_charm') {
      expect(p.milestones.length).toBe(3);
      expect(p.milestones[0]!.minLevel).toBe(1);
      expect(p.milestones[0]!.charmDurationSeconds).toBe(0.75);
      expect(p.milestones[0]!.mrShredPercent).toBe(0.15);
      expect(p.milestones[0]!.baseDamage).toBe(20);

      expect(p.milestones[1]!.minLevel).toBe(7);
      expect(p.milestones[1]!.charmDurationSeconds).toBe(1.0);
      expect(p.milestones[1]!.mrShredPercent).toBe(0.2);
      expect(p.milestones[1]!.baseDamage).toBe(55);

      expect(p.milestones[2]!.minLevel).toBe(13);
      expect(p.milestones[2]!.charmDurationSeconds).toBe(1.25);
      expect(p.milestones[2]!.mrShredPercent).toBe(0.25);
      expect(p.milestones[2]!.baseDamage).toBe(105);
    }
  });

  it('defines ranked Q Shadowfang spell with 5 ranks', () => {
    const q = KIKICHA.spells.Q;
    expect(q.slot).toBe('Q');
    expect(q.castType).toBe('target_unit');
    if (q.castType === 'target_unit') {
      expect(q.range).toBe(700);
      expect(q.projectileSpeed).toBe(1800);
      expect(q.apRatio).toBe(0.65);
      expect(getSpellRankValue(q.baseDamage, 1)).toBe(70);
      expect(getSpellRankValue(q.baseDamage, 5)).toBe(230);
      expect(getSpellRankValue(q.manaCost, 1)).toBe(50);
      expect(getSpellRankValue(q.manaCost, 5)).toBe(90);
    }
  });

  it('defines ranked W Abyssal Snared spell with 5 ranks and delay', () => {
    const w = KIKICHA.spells.W;
    expect(w.slot).toBe('W');
    expect(w.castType).toBe('ground_target');
    if (w.castType === 'ground_target') {
      expect(w.range).toBe(900);
      expect(w.radius).toBe(250);
      expect(w.delaySeconds).toBe(0.625);
      expect(w.apRatio).toBe(0.6);
      expect(getSpellRankValue(w.baseDamage, 1)).toBe(75);
      expect(getSpellRankValue(w.baseDamage, 5)).toBe(255);
      expect(getSpellRankValue(w.cooldownSeconds, 1)).toBe(10);
      expect(getSpellRankValue(w.cooldownSeconds, 5)).toBe(8);
    }
  });

  it('defines ranked E Curseclaw self-buff with % max HP on-hit scaling', () => {
    const e = KIKICHA.spells.E;
    expect(e.slot).toBe('E');
    expect(e.castType).toBe('self');
    if (e.castType === 'self') {
      expect(e.durationSeconds).toBe(8);
      expect(getSpellRankValue(e.bonusAttackRange!, 1)).toBe(130);
      expect(getSpellRankValue(e.bonusAttackRange!, 5)).toBe(210);
      expect(getSpellRankValue(e.onHitMaxHpPercent!, 1)).toBe(0.03);
      expect(getSpellRankValue(e.onHitMaxHpPercent!, 5)).toBe(0.06);
      expect(e.onHitApPercentPer100Ap).toBe(0.01);
    }
  });

  it('defines ranked R Nightfall Surge unstoppable dash with decaying slow', () => {
    const r = KIKICHA.spells.R;
    expect(r.slot).toBe('R');
    expect(r.castType).toBe('ground_target');
    if (r.castType === 'ground_target') {
      expect(r.range).toBe(1000);
      expect(r.dashSpeed).toBe(2800);
      expect(r.impactRadius).toBe(325);
      expect(r.isUnstoppable).toBe(true);
      expect(getSpellRankValue(r.baseDamage, 1)).toBe(250);
      expect(getSpellRankValue(r.baseDamage, 3)).toBe(550);
      expect(r.apRatio).toBe(0.9);
      expect(getSpellRankValue(r.slowPercent!, 1)).toBe(0.5);
      expect(getSpellRankValue(r.slowPercent!, 3)).toBe(0.7);
      expect(r.slowDurationSeconds).toBe(2.0);
    }
  });

  it('correctly evaluates Harvest Valley / League upgrade rules', () => {
    // Basic abilities: level 1 allows rank 1 (0 -> 1)
    expect(canUpgradeSpell('Q', 0, 1, 1)).toBe(true);
    // Rank 1 -> 2 requires level 3
    expect(canUpgradeSpell('Q', 1, 2, 1)).toBe(false);
    expect(canUpgradeSpell('Q', 1, 3, 1)).toBe(true);
    // Rank 4 -> 5 requires level 9
    expect(canUpgradeSpell('Q', 4, 8, 1)).toBe(false);
    expect(canUpgradeSpell('Q', 4, 9, 1)).toBe(true);
    // Cannot exceed rank 5
    expect(canUpgradeSpell('Q', 5, 18, 1)).toBe(false);

    // Ultimate: requires 6, 11, 16
    expect(canUpgradeSpell('R', 0, 5, 1)).toBe(false);
    expect(canUpgradeSpell('R', 0, 6, 1)).toBe(true);
    expect(canUpgradeSpell('R', 1, 10, 1)).toBe(false);
    expect(canUpgradeSpell('R', 1, 11, 1)).toBe(true);
    expect(canUpgradeSpell('R', 2, 15, 1)).toBe(false);
    expect(canUpgradeSpell('R', 2, 16, 1)).toBe(true);
    expect(canUpgradeSpell('R', 3, 18, 1)).toBe(false);

    // Passive milestone index
    expect(getPassiveMilestone(1)).toBe(0);
    expect(getPassiveMilestone(6)).toBe(0);
    expect(getPassiveMilestone(7)).toBe(1);
    expect(getPassiveMilestone(12)).toBe(1);
    expect(getPassiveMilestone(13)).toBe(2);
    expect(getPassiveMilestone(18)).toBe(2);
  });
});
