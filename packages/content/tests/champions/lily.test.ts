import { describe, expect, it } from 'vitest';
import { getSpellRankValue, LILY, resolveChampion } from '../../src';

describe('Champion: Lily (The Harvest Marksman)', () => {
  it('defines ranged Marksman baseline identity and stats', () => {
    expect(LILY.id).toBe('lily');
    expect(LILY.name).toBe('Lily');
    expect(LILY.title).toBe('The Harvest Marksman');
    expect(LILY.role).toBe('Marksman');
    expect(LILY.baseStats.attackType).toBe('ranged');
    expect(LILY.baseStats.attackRange).toBe(550);
    expect(LILY.baseStats.projectileSpeed).toBe(2100);
    expect(resolveChampion('lily').id).toBe('lily');
  });

  it('defines passive Fresh Harvest and all active spell archetypes', () => {
    const p = LILY.spells.P;
    expect(p.castType).toBe('passive');
    if (p.castType === 'passive' && p.passiveKind === 'harvest_pickup') {
      expect(p.spawnIntervalSeconds).toEqual([15, 13, 11, 9]);
      expect(p.empoweredAttackCount).toBe(3);
      expect(p.maxActivePickups).toBe(2);
    }

    const q = LILY.spells.Q;
    expect(q.castType).toBe('direction');
    if (q.castType === 'direction' && q.archetype === 'line_skillshot') {
      expect(q.range).toBe(1500);
      expect(q.width).toBe(65);
      expect(q.projectileSpeed).toBe(1300);
      expect(getSpellRankValue(q.baseDamage, 1)).toBe(70);
      expect(q.maxDistanceScale).toBe(3.0);
      expect(q.maxScaleDistanceMoba).toBe(1300);
    }

    const w = LILY.spells.W;
    expect(w.castType).toBe('ground_target');
    if (w.castType === 'ground_target' && 'archetype' in w && w.archetype === 'trap') {
      expect(w.maxCharges).toBe(2);
      expect(w.maxActiveTraps).toBe(3);
      expect(w.armDelaySeconds).toBe(1.0);
      expect(w.rootDurationSeconds).toBe(1.25);
    }

    const e = LILY.spells.E;
    expect(e.castType).toBe('self');
    expect(e.interruptsMovement).toBe(false);
    if (e.castType === 'self' && !('archetype' in e)) {
      expect(e.locomotionClipOverride).toBe('move_hop');
      expect(e.durationSeconds).toBe(5.0);
      expect(getSpellRankValue(e.healBase!, 1)).toBe(60);
    }

    const r = LILY.spells.R;
    expect(r.castType).toBe('direction');
    if (r.castType === 'direction' && r.archetype === 'line_skillshot') {
      expect(r.isGlobal).toBe(true);
      expect(r.championsOnly).toBe(true);
      expect(r.explosionRadius).toBe(350);
      expect(r.outerSplashMultiplier).toBe(0.7);
    }
  });
});
