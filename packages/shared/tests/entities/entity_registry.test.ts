import { describe, expect, it } from 'vitest';
import {
  PURE_ENTITY_DEFINITIONS,
  getPureEntityDefinition,
  getEntityWorldMetrics,
  getEntityHitboxRadiusByType,
  convertEntityMetrics,
  MOBA_UNIT_SCALE,
} from '../../src';

describe('Unified Pure Entity Registry and Single Source of Truth', () => {
  const definitions = Object.values(PURE_ENTITY_DEFINITIONS);

  it('contains registered definitions across all categories', () => {
    expect(definitions.length).toBeGreaterThanOrEqual(15);
    const categories = new Set(definitions.map((d) => d.category));
    expect(categories).toContain('champion');
    expect(categories).toContain('minion');
    expect(categories).toContain('monster');
    expect(categories).toContain('objective');
    expect(categories).toContain('altar');
  });

  describe.each(definitions)('$name ($id)', (def) => {
    it('defines valid non-negative visual properties', () => {
      expect(def.visual.capsuleRadius).toBeGreaterThan(0);
      expect(def.visual.capsuleHeight).toBeGreaterThan(0);
      expect(def.visual.healthBarYOffset).toBeGreaterThanOrEqual(0);
      expect(def.visual.healthBarWidth).toBeGreaterThanOrEqual(0);
      expect(def.visual.healthBarHeight).toBeGreaterThanOrEqual(0);
    });

    it('defines consistent combat metrics in MOBA design units', () => {
      expect(def.combat.gameplayRadius).toBeGreaterThan(0);
      expect(def.combat.pathingRadius).toBeGreaterThanOrEqual(0);
      expect(def.combat.baseAttackRange).toBeGreaterThanOrEqual(0);
      expect(def.combat.baseAttackSpeed).toBeGreaterThanOrEqual(0);
      expect(def.combat.baseMoveSpeed).toBeGreaterThanOrEqual(0);
      expect(def.combat.visionRadius).toBeGreaterThanOrEqual(0);
      if (def.category === 'champion' || def.category === 'minion' || def.category === 'objective') {
        expect(def.combat.visionRadius).toBeGreaterThan(0);
      }
    });
  });

  it('resolves specific entities by category and subtype', () => {
    const meleeMinion = getPureEntityDefinition('minion', 'melee');
    expect(meleeMinion.id).toBe('minion_melee');

    const vilemaw = getPureEntityDefinition('monster', 'vilemaw');
    expect(vilemaw.id).toBe('monster_vilemaw');

    const outerTurret = getPureEntityDefinition('objective', 'outer_turret');
    expect(outerTurret.id).toBe('objective_outer_turret');

    const altar = getPureEntityDefinition('altar');
    expect(altar.id).toBe('altar_capture_point');

    const champion = getPureEntityDefinition('champion');
    expect(champion.id).toBe('champion_default');
  });

  it('accurately converts pure entity metrics using MOBA_UNIT_SCALE', () => {
    const champDef = getPureEntityDefinition('champion');
    const metrics = getEntityWorldMetrics('champion');

    expect(metrics.hitboxRadius).toBeCloseTo(champDef.combat.gameplayRadius * MOBA_UNIT_SCALE, 4);
    expect(metrics.pathingRadius).toBeCloseTo(champDef.combat.pathingRadius * MOBA_UNIT_SCALE, 4);
    expect(metrics.visualRadius).toBeCloseTo(champDef.visual.capsuleRadius * MOBA_UNIT_SCALE, 4);
    expect(metrics.visualHeight).toBeCloseTo(champDef.visual.capsuleHeight * MOBA_UNIT_SCALE, 4);
    expect(metrics.healthBarYOffset).toBeCloseTo(champDef.visual.healthBarYOffset * MOBA_UNIT_SCALE, 4);
    expect(metrics.healthBarWidth).toBeCloseTo(champDef.visual.healthBarWidth * MOBA_UNIT_SCALE, 4);
    expect(metrics.healthBarHeight).toBeCloseTo(champDef.visual.healthBarHeight * MOBA_UNIT_SCALE, 4);
    expect(metrics.visionRadius).toBeCloseTo(champDef.combat.visionRadius * MOBA_UNIT_SCALE, 4);

    const turretMetrics = getEntityWorldMetrics('objective', 'outer_turret');
    expect(turretMetrics.visionRadius).toBeCloseTo(1350 * MOBA_UNIT_SCALE, 4);
    expect(turretMetrics.trueSightRadius).toBeCloseTo(1100 * MOBA_UNIT_SCALE, 4);
  });

  it('getEntityHitboxRadiusByType returns exact hitbox radius', () => {
    const minionRadius = getEntityHitboxRadiusByType('minion', 'siege');
    const expected = PURE_ENTITY_DEFINITIONS.minion_siege.combat.gameplayRadius * MOBA_UNIT_SCALE;
    expect(minionRadius).toBeCloseTo(expected, 4);
  });

  it('allows custom scale override in convertEntityMetrics', () => {
    const customScale = 0.05;
    const converted = convertEntityMetrics(PURE_ENTITY_DEFINITIONS.champion_default, customScale);
    expect(converted.hitboxRadius).toBeCloseTo(PURE_ENTITY_DEFINITIONS.champion_default.combat.gameplayRadius * customScale, 4);
  });
});
