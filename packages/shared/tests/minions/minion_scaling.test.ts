import { describe, it, expect } from 'vitest';
import {
  getMinionStatsAtGameTime,
  getMinionUpgradeIndex,
  shouldSpawnCannonWave,
  getMinionWaveComposition,
  MINION_DEFINITIONS,
} from '../../src/minions/minion_definitions';
import { applyDamage } from '../../src/combat/combat_system';
import { createGameWorld } from '../../src/ecs/types';
import { mobaToMeters } from '../../src/config';

describe('Minion Baseline Stats & Periodic Upgrades', () => {
  it('has exact Wave 1 baseline stats', () => {
    // Wave 1 at t = 75s
    const melee = getMinionStatsAtGameTime('melee', 75);
    expect(melee.maxHealth).toBe(477);
    expect(melee.attackDamage).toBe(12);
    expect(melee.attackSpeed).toBe(1.25);
    expect(melee.armor).toBe(0);
    expect(melee.magicResist).toBe(0);
    expect(melee.moveSpeed).toBe(325);
    expect(melee.attackRange).toBe(110);
    expect(melee.bounty).toBe(20);
    expect(melee.xp).toBe(65);

    const ranged = getMinionStatsAtGameTime('ranged', 75);
    expect(ranged.maxHealth).toBe(296);
    expect(ranged.attackDamage).toBe(24);
    expect(ranged.attackSpeed).toBe(0.67);
    expect(ranged.armor).toBe(0);
    expect(ranged.magicResist).toBe(0);
    expect(ranged.moveSpeed).toBe(325);
    expect(ranged.attackRange).toBe(550);
    expect(ranged.worldStats.projectileSpeed).toBe(mobaToMeters(650));
    expect(ranged.bounty).toBe(17);
    expect(ranged.xp).toBe(32);

    const siege = getMinionStatsAtGameTime('siege', 75);
    expect(siege.maxHealth).toBe(800);
    expect(siege.attackDamage).toBe(40);
    expect(siege.attackSpeed).toBe(1.0);
    expect(siege.worldStats.projectileSpeed).toBe(mobaToMeters(1200));
    expect(siege.armor).toBe(0);
    expect(siege.magicResist).toBe(0);
    expect(siege.moveSpeed).toBe(325);
    expect(siege.attackRange).toBe(450);
    expect(siege.bounty).toBe(45);
    expect(siege.xp).toBe(95);
  });

  it('calculates 90s upgrade cycles accurately', () => {
    // Before wave start
    expect(getMinionUpgradeIndex(0)).toBe(0);
    expect(getMinionUpgradeIndex(74)).toBe(0);
    // Cycle 0: 75s to 179s
    expect(getMinionUpgradeIndex(75)).toBe(0);
    expect(getMinionUpgradeIndex(90)).toBe(0);
    expect(getMinionUpgradeIndex(179)).toBe(0);
    // Cycle 1: 180s (3:00)
    expect(getMinionUpgradeIndex(180)).toBe(1);
    // Cycle 2: 270s (4:30)
    expect(getMinionUpgradeIndex(270)).toBe(2);
    // Cycle 3: 360s (6:00)
    expect(getMinionUpgradeIndex(360)).toBe(3);
  });

  it('scales minion stats deterministically per 90s cycle matching canonical table', () => {
    // Cycle 1: t = 180s (03:00)
    const melee1 = getMinionStatsAtGameTime('melee', 180);
    expect(melee1.maxHealth).toBe(495); // 477 + 18*1
    expect(melee1.attackDamage).toBe(13.2); // 12 + 1.2
    expect(melee1.bounty).toBe(20.13); // 20 + 0.125
    expect(melee1.moveSpeed).toBe(325);

    const ranged1 = getMinionStatsAtGameTime('ranged', 180);
    expect(ranged1.maxHealth).toBe(302); // 296 + 6*1
    expect(ranged1.attackDamage).toBe(26.0); // 24 + 2.0
    expect(ranged1.bounty).toBe(17.13); // 17 + 0.125
    expect(ranged1.moveSpeed).toBe(325);

    // Cycle 4: t = 450s (07:30) - speed starts scaling
    const melee4 = getMinionStatsAtGameTime('melee', 450);
    expect(melee4.maxHealth).toBe(549);
    expect(melee4.moveSpeed).toBe(370);

    const ranged4 = getMinionStatsAtGameTime('ranged', 450);
    expect(ranged4.maxHealth).toBe(320);
    expect(ranged4.moveSpeed).toBe(370);

    // Cycle 5: t = 540s (09:00)
    const melee5 = getMinionStatsAtGameTime('melee', 540);
    expect(melee5.maxHealth).toBe(567);
    expect(melee5.moveSpeed).toBe(415);

    // Cycle 6: t = 630s (10:30) - piecewise slope change & speed cap (425)
    const melee6 = getMinionStatsAtGameTime('melee', 630);
    expect(melee6.maxHealth).toBe(588); // 567 + 21*1
    expect(melee6.moveSpeed).toBe(425);

    const ranged6 = getMinionStatsAtGameTime('ranged', 630);
    expect(ranged6.maxHealth).toBe(334); // 326 + 8*1
    expect(ranged6.moveSpeed).toBe(425);

    // Cycle 18: t = 1710s (28:30)
    const melee18 = getMinionStatsAtGameTime('melee', 1710);
    expect(melee18.maxHealth).toBe(840);

    const ranged18 = getMinionStatsAtGameTime('ranged', 1710);
    expect(ranged18.maxHealth).toBe(430);
  });

  it('determines cannon minion cadence across match phases', () => {
    // Early game (waves 1 to 30): every 3rd wave
    expect(shouldSpawnCannonWave(1)).toBe(false);
    expect(shouldSpawnCannonWave(2)).toBe(false);
    expect(shouldSpawnCannonWave(3)).toBe(true);
    expect(shouldSpawnCannonWave(4)).toBe(false);
    expect(shouldSpawnCannonWave(6)).toBe(true);
    expect(shouldSpawnCannonWave(30)).toBe(true);

    // Wave composition check
    const wave2Comp = getMinionWaveComposition(2);
    expect(wave2Comp).toEqual(['melee', 'melee', 'melee', 'ranged', 'ranged', 'ranged']);
    const wave3Comp = getMinionWaveComposition(3);
    expect(wave3Comp).toEqual(['melee', 'melee', 'melee', 'siege', 'ranged', 'ranged', 'ranged']);

    // Mid game (waves 31 to 40): every 2nd wave
    expect(shouldSpawnCannonWave(31)).toBe(false);
    expect(shouldSpawnCannonWave(32)).toBe(true);
    expect(shouldSpawnCannonWave(34)).toBe(true);

    // Late game (> 40): every wave
    expect(shouldSpawnCannonWave(41)).toBe(true);
    expect(shouldSpawnCannonWave(42)).toBe(true);
  });

  it('applies LoL % max HP turret damage to melee (45%), caster (70%), and siege (14%) minions', () => {
    const world = createGameWorld();

    const turret = {
      id: 1,
      objectiveState: {
        id: 'blue_top_turret',
        type: 'outer_turret' as const,
        team: 'blue' as const,
        isActive: true,
        destroyed: false,
      },
    };

    const siegeMinion = {
      id: 2,
      team: 'red' as const,
      health: { current: 1000, max: 1000 },
      minion: { type: 'siege' as const, lane: 'top' as const, pathIndex: 0 },
    };

    const meleeMinion = {
      id: 3,
      team: 'red' as const,
      health: { current: 500, max: 500 },
      minion: { type: 'melee' as const, lane: 'top' as const, pathIndex: 0 },
    };

    const casterMinion = {
      id: 4,
      team: 'red' as const,
      health: { current: 300, max: 300 },
      minion: { type: 'ranged' as const, lane: 'top' as const, pathIndex: 0 },
    };

    world.add(turret);
    world.add(siegeMinion);
    world.add(meleeMinion);
    world.add(casterMinion);

    const meleeResult = applyDamage(
      meleeMinion,
      { rawAmount: 152, type: 'physical', sourceEntityId: turret.id },
      world,
      turret
    );
    expect(meleeResult.finalDamage).toBeCloseTo(225, 5); // 45% of 500 (3 shots to kill)

    const casterResult = applyDamage(
      casterMinion,
      { rawAmount: 152, type: 'physical', sourceEntityId: turret.id },
      world,
      turret
    );
    expect(casterResult.finalDamage).toBeCloseTo(210, 5); // 70% of 300 (2 shots to kill)

    const siegeResult = applyDamage(
      siegeMinion,
      { rawAmount: 152, type: 'physical', sourceEntityId: turret.id },
      world,
      turret
    );
    expect(siegeResult.finalDamage).toBeCloseTo(140, 5); // 14% of 1000 (8 shots to kill)
  });

  it('applies 50% damage reduction when minions damage champions or structures', () => {
    const world = createGameWorld();

    const meleeMinion = {
      id: 1,
      team: 'red' as const,
      health: { current: 477, max: 477 },
      minion: {
        type: 'melee' as const,
        lane: 'top' as const,
        pathIndex: 0,
      },
    };

    const enemyMinion = {
      id: 2,
      team: 'blue' as const,
      health: { current: 477, max: 477 },
      minion: {
        type: 'melee' as const,
        lane: 'top' as const,
        pathIndex: 0,
      },
    };

    const champion = {
      id: 3,
      team: 'blue' as const,
      health: { current: 600, max: 600 },
      stats: {
        attackDamage: 60,
        abilityPower: 0,
        armor: 0,
        magicResist: 0,
        moveSpeed: 340,
      },
      champion: {
        championId: 'boar_bruiser',
        level: 1,
        xp: 0,
        gold: 500,
      },
    };

    const turret = {
      id: 4,
      team: 'blue' as const,
      health: { current: 3300, max: 3300 },
      stats: {
        attackDamage: 152,
        abilityPower: 0,
        armor: 0,
        magicResist: 0,
        moveSpeed: 0,
      },
      objectiveState: {
        id: 'blue_top_turret',
        type: 'outer_turret' as const,
        team: 'blue' as const,
        isActive: true,
        destroyed: false,
      },
    };

    world.add(meleeMinion);
    world.add(enemyMinion);
    world.add(champion);
    world.add(turret);

    const vsMinion = applyDamage(
      enemyMinion,
      { rawAmount: 24, type: 'physical', sourceEntityId: meleeMinion.id, isAutoAttack: true },
      world,
      meleeMinion
    );
    expect(vsMinion.finalDamage).toBe(24);

    const vsChampion = applyDamage(
      champion,
      { rawAmount: 24, type: 'physical', sourceEntityId: meleeMinion.id, isAutoAttack: true },
      world,
      meleeMinion
    );
    expect(vsChampion.finalDamage).toBe(12);

    const vsTurret = applyDamage(
      turret,
      { rawAmount: 24, type: 'physical', sourceEntityId: meleeMinion.id, isAutoAttack: true },
      world,
      meleeMinion
    );
    expect(vsTurret.finalDamage).toBe(12);
  });
});
