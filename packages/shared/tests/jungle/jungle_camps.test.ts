import { describe, it, expect } from 'vitest';
import {
  calculateMonsterLevel,
  computeMonsterStats,
  stepMonsterPatience,
  MONSTER_DEFINITIONS,
  HARVEST_VALLEY_CAMPS,
} from '../../src/jungle';

describe('Jungle Monsters & Camps', () => {
  it('calculates dynamic monster level based on average champion level', () => {
    // All level 1
    expect(calculateMonsterLevel([1, 1, 1, 1, 1, 1])).toBe(1);

    // Levels [2, 2, 3, 3, 4, 4] -> avg = 18 / 6 = 3.0
    expect(calculateMonsterLevel([2, 2, 3, 3, 4, 4])).toBe(3);

    // Levels [5, 6, 6] -> avg = 17 / 3 = 5.67 -> rounds to 6
    expect(calculateMonsterLevel([5, 6, 6])).toBe(6);

    // Clamps within [1, 18]
    expect(calculateMonsterLevel([])).toBe(1);
    expect(calculateMonsterLevel([25, 30])).toBe(18);
  });

  it('verifies Golem Camp baseline stats and gold total (90g)', () => {
    const bigGolem = computeMonsterStats(MONSTER_DEFINITIONS.big_golem, 1);
    expect(bigGolem.maxHealth).toBe(1250);
    expect(bigGolem.attackDamage).toBe(54);
    expect(bigGolem.armor).toBe(12);
    expect(bigGolem.goldPayout).toBe(69);

    const smallGolem = computeMonsterStats(MONSTER_DEFINITIONS.small_golem, 1);
    expect(smallGolem.maxHealth).toBe(500);
    expect(smallGolem.attackDamage).toBe(32);
    expect(smallGolem.armor).toBe(8);
    expect(smallGolem.goldPayout).toBe(21);

    expect(bigGolem.goldPayout + smallGolem.goldPayout).toBe(90);
  });

  it('verifies Wolf Camp baseline stats and gold total (85g)', () => {
    const giantWolf = computeMonsterStats(MONSTER_DEFINITIONS.giant_wolf, 1);
    expect(giantWolf.maxHealth).toBe(850);
    expect(giantWolf.attackDamage).toBe(40);
    expect(giantWolf.armor).toBe(9);
    expect(giantWolf.goldPayout).toBe(51);

    const lesserWolf = computeMonsterStats(MONSTER_DEFINITIONS.lesser_wolf, 1);
    expect(lesserWolf.maxHealth).toBe(300);
    expect(lesserWolf.attackDamage).toBe(16);
    expect(lesserWolf.armor).toBe(6);
    expect(lesserWolf.goldPayout).toBe(17);

    expect(giantWolf.goldPayout + lesserWolf.goldPayout * 2).toBe(85);
  });

  it('verifies Wraith Camp baseline stats and gold total (79g)', () => {
    const bigWraith = computeMonsterStats(MONSTER_DEFINITIONS.big_wraith, 1);
    expect(bigWraith.maxHealth).toBe(700);
    expect(bigWraith.attackDamage).toBe(35);
    expect(bigWraith.armor).toBe(15);
    expect(bigWraith.goldPayout).toBe(45);

    const lesserWraith = computeMonsterStats(MONSTER_DEFINITIONS.lesser_wraith, 1);
    expect(lesserWraith.maxHealth).toBe(220);
    expect(lesserWraith.attackDamage).toBe(14);
    expect(lesserWraith.armor).toBe(5);
    expect(lesserWraith.goldPayout).toBe(17);

    expect(bigWraith.goldPayout + lesserWraith.goldPayout * 2).toBe(79);
  });

  it('scales monster stats cleanly per level-up on respawn', () => {
    // Level 3 Big Golem (2 growth steps: +135 HP/lvl, +3.2 AD/lvl)
    const bigGolemL3 = computeMonsterStats(MONSTER_DEFINITIONS.big_golem, 3);
    expect(bigGolemL3.maxHealth).toBe(1250 + 135 * 2); // 1520
    expect(bigGolemL3.attackDamage).toBe(54 + 3.2 * 2); // 60.4
    expect(bigGolemL3.goldPayout).toBe(69); // Gold payout is constant
  });

  it('verifies Vilemaw large epic monster baseline stats and rewards', () => {
    const vilemaw = computeMonsterStats(MONSTER_DEFINITIONS.vilemaw, 1);
    expect(vilemaw.maxHealth).toBe(5500);
    expect(vilemaw.attackDamage).toBe(120);
    expect(vilemaw.attackSpeed).toBe(0.75);
    expect(vilemaw.armor).toBe(60);
    expect(vilemaw.magicResist).toBe(40);
    expect(vilemaw.moveSpeed).toBe(0); // Stationary
    expect(vilemaw.goldPayout).toBe(190);
    expect(vilemaw.baseXpPayout).toBe(285);
    expect(vilemaw.isEpicBoss).toBe(true);

    // Scales with level
    const vilemawL4 = computeMonsterStats(MONSTER_DEFINITIONS.vilemaw, 4);
    expect(vilemawL4.maxHealth).toBe(5500 + 325 * 3); // 6475
    expect(vilemawL4.attackDamage).toBe(120 + 6.0 * 3); // 138
  });

  it('simulates patience decay outside tether and triggers reset at 0', () => {
    // Initial: 100 patience
    let patience = 100;

    // Inside tether, no swap: stays at 100
    const step1 = stepMonsterPatience(patience, false, false, 1.0);
    expect(step1.newPatience).toBe(100);
    expect(step1.isResetTriggered).toBe(false);

    // Aggro swap inside tether: loses 20 patience
    const step2 = stepMonsterPatience(step1.newPatience, false, true, 0.1);
    expect(step2.newPatience).toBe(80);
    expect(step2.isResetTriggered).toBe(false);

    // Pulled outside tether: drains 35 / sec
    // 2 seconds outside tether = -70 patience -> 80 - 70 = 10
    const step3 = stepMonsterPatience(step2.newPatience, true, false, 2.0);
    expect(step3.newPatience).toBe(10);
    expect(step3.isResetTriggered).toBe(false);

    // Another 1 second outside tether = -35 patience -> reaches 0!
    const step4 = stepMonsterPatience(step3.newPatience, true, false, 1.0);
    expect(step4.newPatience).toBe(0);
    expect(step4.isResetTriggered).toBe(true);
  });

  it('verifies standard camps have tight 8.5m leash and Vilemaw has 12m leash', () => {
    expect(HARVEST_VALLEY_CAMPS.blue_golem_camp.leashRadius).toBe(8.5);
    expect(HARVEST_VALLEY_CAMPS.blue_wolf_camp.leashRadius).toBe(8.5);
    expect(HARVEST_VALLEY_CAMPS.blue_wraith_camp.leashRadius).toBe(8.5);
    expect(HARVEST_VALLEY_CAMPS.red_golem_camp.leashRadius).toBe(8.5);
    expect(HARVEST_VALLEY_CAMPS.red_wolf_camp.leashRadius).toBe(8.5);
    expect(HARVEST_VALLEY_CAMPS.red_wraith_camp.leashRadius).toBe(8.5);
    expect(HARVEST_VALLEY_CAMPS.boss_vilemaw.leashRadius).toBe(12.0);
  });
});
