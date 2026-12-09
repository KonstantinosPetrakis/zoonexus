import { describe, expect, it } from 'vitest';
import { isObjectiveActive, HARVEST_VALLEY_OBJECTIVES } from '../../src/combat/objectives';
import { getEntityWorldMetrics } from '../../src/entities';
import { HARVEST_VALLEY_MAP } from '../../src/map/harvest_valley';
import { getLandmarkCollisionRadius } from '../../src/map/types';
import { NavGrid } from '../../src/pathfinding/nav_grid';

describe('Objective Vulnerability & Progression Hierarchy', () => {
  it('registers all 18 Harvest Valley objectives', () => {
    expect(Object.keys(HARVEST_VALLEY_OBJECTIVES).length).toBe(18);
  });

  it('activates only outer lane turrets and untargetable fountain obelisks at match start', () => {
    const destroyed = new Set<string>();

    // Outer turrets active
    expect(isObjectiveActive('blue_top_turret', destroyed)).toBe(true);
    expect(isObjectiveActive('blue_bot_turret', destroyed)).toBe(true);
    expect(isObjectiveActive('red_top_turret', destroyed)).toBe(true);
    expect(isObjectiveActive('red_bot_turret', destroyed)).toBe(true);

    // Fountain obelisks active & untargetable
    expect(isObjectiveActive('blue_fountain_turret', destroyed)).toBe(true);
    expect(isObjectiveActive('red_fountain_turret', destroyed)).toBe(true);
    expect(HARVEST_VALLEY_OBJECTIVES.blue_fountain_turret.untargetable).toBe(true);
    expect(HARVEST_VALLEY_OBJECTIVES.red_fountain_turret.untargetable).toBe(true);

    // Inner objectives inactive
    expect(isObjectiveActive('blue_top_inhibitor_turret', destroyed)).toBe(false);
    expect(isObjectiveActive('blue_top_inhibitor', destroyed)).toBe(false);
    expect(isObjectiveActive('blue_nexus_turret', destroyed)).toBe(false);
    expect(isObjectiveActive('blue_nexus', destroyed)).toBe(false);

    expect(isObjectiveActive('red_top_inhibitor_turret', destroyed)).toBe(false);
    expect(isObjectiveActive('red_top_inhibitor', destroyed)).toBe(false);
    expect(isObjectiveActive('red_nexus_turret', destroyed)).toBe(false);
    expect(isObjectiveActive('red_nexus', destroyed)).toBe(false);
  });

  it('progresses top lane correctly when outer turret is destroyed', () => {
    const destroyed = new Set<string>(['blue_top_turret']);

    // Outer turret is now destroyed -> no longer active
    expect(isObjectiveActive('blue_top_turret', destroyed)).toBe(false);

    // Inhibitor turret becomes active
    expect(isObjectiveActive('blue_top_inhibitor_turret', destroyed)).toBe(true);

    // Inhibitor is still inactive
    expect(isObjectiveActive('blue_top_inhibitor', destroyed)).toBe(false);
  });

  it('progresses to inhibitor when inhibitor turret is destroyed', () => {
    const destroyed = new Set<string>(['blue_top_turret', 'blue_top_inhibitor_turret']);

    expect(isObjectiveActive('blue_top_inhibitor_turret', destroyed)).toBe(false);
    expect(isObjectiveActive('blue_top_inhibitor', destroyed)).toBe(true);
    expect(isObjectiveActive('blue_nexus_turret', destroyed)).toBe(false);
  });

  it('activates nexus turret when at least one inhibitor is destroyed', () => {
    const destroyed = new Set<string>([
      'blue_top_turret',
      'blue_top_inhibitor_turret',
      'blue_top_inhibitor',
    ]);

    expect(isObjectiveActive('blue_top_inhibitor', destroyed)).toBe(false);
    // Nexus turret is now vulnerable
    expect(isObjectiveActive('blue_nexus_turret', destroyed)).toBe(true);
    // Nexus is still inactive until nexus turret is destroyed
    expect(isObjectiveActive('blue_nexus', destroyed)).toBe(false);
  });

  it('re-locks nexus turret if all inhibitors respawn and are alive', () => {
    const destroyed = new Set<string>([
      'blue_top_turret',
      'blue_top_inhibitor_turret',
      'blue_top_inhibitor',
    ]);
    expect(isObjectiveActive('blue_nexus_turret', destroyed)).toBe(true);

    // Inhibitor respawns after 5 minutes -> removed from destroyed set
    destroyed.delete('blue_top_inhibitor');
    expect(isObjectiveActive('blue_nexus_turret', destroyed)).toBe(false);
  });

  it('activates nexus when nexus turret is destroyed', () => {
    const destroyed = new Set<string>([
      'blue_top_turret',
      'blue_top_inhibitor_turret',
      'blue_top_inhibitor',
      'blue_nexus_turret',
    ]);

    expect(isObjectiveActive('blue_nexus_turret', destroyed)).toBe(false);
    expect(isObjectiveActive('blue_nexus', destroyed)).toBe(true);
  });

  it('aligns objective collision radii to visual footprints so melee units can approach and hit them', () => {
    const navGrid = new NavGrid(HARVEST_VALLEY_MAP);
    const meleeMinionRange = getEntityWorldMetrics('minion', 'melee').attackRange;

    for (const objDef of Object.values(HARVEST_VALLEY_OBJECTIVES)) {
      const lm = HARVEST_VALLEY_MAP.landmarks.find((l) => l.id === objDef.id);
      expect(lm).toBeDefined();
      const colRadius = getLandmarkCollisionRadius(lm!);
      if (objDef.type === 'inhibitor') {
        expect(colRadius).toBeLessThanOrEqual(2.0);
      } else if (objDef.type === 'nexus') {
        expect(colRadius).toBeLessThanOrEqual(6.3);
      } else {
        expect(colRadius).toBeLessThanOrEqual(2.35);
      }

      if (!objDef.untargetable) {
        const objHitbox = getEntityWorldMetrics('objective', objDef.type).hitboxRadius;
        expect(colRadius + navGrid.agentRadius).toBeLessThan(meleeMinionRange + objHitbox);
      }
    }
  });
});
