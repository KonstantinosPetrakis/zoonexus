import { describe, expect, it } from 'vitest';
import { getSpellRankValue, IGNATIUS, resolveChampion } from '../../src';

describe('Champion: Ignatius (The Unmovable Guard)', () => {
  it('defines melee Tank baseline identity and stats', () => {
    expect(IGNATIUS.id).toBe('ignatius');
    expect(IGNATIUS.name).toBe('Ignatius');
    expect(IGNATIUS.title).toBe('The Unmovable Guard');
    expect(IGNATIUS.role).toBe('Tank');
    expect(IGNATIUS.baseStats.attackType).toBe('melee');
    expect(IGNATIUS.baseStats.attackRange).toBe(175);
    expect(IGNATIUS.baseStats.projectileSpeed).toBe(0);
    expect(resolveChampion('ignatius').id).toBe('ignatius');
  });

  it('defines passive Smothering Ash and all active spell archetypes', () => {
    const p = IGNATIUS.spells.P;
    expect(p.castType).toBe('passive');
    if (p.castType === 'passive' && p.passiveKind === 'dot_damage_reduction') {
      expect(p.damageReductionPercent).toEqual([0.08, 0.1, 0.12]);
      expect(p.lingerSeconds).toBe(2.0);
    }

    const q = IGNATIUS.spells.Q;
    expect(q.castType).toBe('direction');
    if (q.castType === 'direction' && q.archetype === 'cone_aoe') {
      expect(q.range).toBe(525);
      expect(q.coneAngleDeg).toBe(65);
      expect(q.castTimeSeconds).toBe(0);
      expect(q.durationSeconds).toBe(3.0);
      expect(q.followCaster).toBe(true);
      expect(q.baseDamage).toBeUndefined();
      expect(getSpellRankValue(q.burnDamagePerSec, 1)).toBe(12);
      expect(getSpellRankValue(q.burnDamagePerSec, 5)).toBe(36);
    }

    const w = IGNATIUS.spells.W;
    expect(w.castType).toBe('self');
    expect(w.interruptsMovement).toBe(true);
    if (w.castType === 'self' && w.archetype === 'shield_zone') {
      expect(w.followCaster).toBe(false);
      expect(w.radius).toBe(450);
      expect(w.durationSeconds).toBe(2.5);
      expect(getSpellRankValue(w.shieldBase, 1)).toBe(70);
      expect(getSpellRankValue(w.shieldMaxHpRatio!, 5)).toBe(0.12);
    }

    const e = IGNATIUS.spells.E;
    expect(e.castType).toBe('direction');
    if (e.castType === 'direction' && e.archetype === 'hook_projectile') {
      expect(e.pierceAllEnemies).toBe(true);
      expect(e.range).toBe(750);
      expect(e.width).toBe(100);
    }

    const r = IGNATIUS.spells.R;
    expect(r.castType).toBe('self');
    expect(r.interruptsMovement).toBe(true);
    if (r.castType === 'self' && r.archetype === 'channeled_zone') {
      expect(r.interruptibleOnMove).toBe(true);
      expect(r.channelDurationSeconds).toBe(2.5);
      expect(r.radius).toBe(525);
    }
  });
});
