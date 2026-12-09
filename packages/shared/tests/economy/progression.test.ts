import { describe, it, expect } from 'vitest';
import {
  getTotalXPForLevel,
  getXPToNextLevel,
  calculateLevelFromXP,
  calculatePvPKillXP,
  calculateMonsterKillXP,
  calculateSharedXP,
} from '../../src/economy/progression_math';

describe('progression_math', () => {
  it('correctly calculates cumulative XP thresholds Total_XP(N) = 50*N^2 + 30*N - 80', () => {
    // Level 1: 50(1) + 30(1) - 80 = 0
    expect(getTotalXPForLevel(1)).toBe(0);
    // Level 2: 50(4) + 60 - 80 = 180
    expect(getTotalXPForLevel(2)).toBe(180);
    // Level 3: 50(9) + 90 - 80 = 460
    expect(getTotalXPForLevel(3)).toBe(460);
    // Level 4: 50(16) + 120 - 80 = 840
    expect(getTotalXPForLevel(4)).toBe(840);
    // Level 18
    expect(getTotalXPForLevel(18)).toBe(50 * 324 + 30 * 18 - 80);
  });

  it('correctly calculates linear XP requirement to next level', () => {
    // Level 1 -> 2: 180 XP (100*1 + 80)
    expect(getXPToNextLevel(1)).toBe(180);
    // Level 2 -> 3: 280 XP (100*2 + 80)
    expect(getXPToNextLevel(2)).toBe(280);
    // Level 3 -> 4: 380 XP (100*3 + 80)
    expect(getXPToNextLevel(3)).toBe(380);
    // Level 18 (cap) -> 0
    expect(getXPToNextLevel(18)).toBe(0);
  });

  it('calculates level, current level XP, and xpToNextLevel from total XP', () => {
    // At 0 XP -> Level 1
    const p1 = calculateLevelFromXP(0);
    expect(p1.level).toBe(1);
    expect(p1.currentLevelXP).toBe(0);
    expect(p1.xpToNextLevel).toBe(180);

    // At 100 XP -> Level 1 with 100 XP
    const p2 = calculateLevelFromXP(100);
    expect(p2.level).toBe(1);
    expect(p2.currentLevelXP).toBe(100);
    expect(p2.xpToNextLevel).toBe(180);

    // At 180 XP -> Level 2
    const p3 = calculateLevelFromXP(180);
    expect(p3.level).toBe(2);
    expect(p3.currentLevelXP).toBe(0);
    expect(p3.xpToNextLevel).toBe(280);

    // At 400 XP -> Level 2 with 220 XP (400 - 180)
    const p4 = calculateLevelFromXP(400);
    expect(p4.level).toBe(2);
    expect(p4.currentLevelXP).toBe(220);
    expect(p4.xpToNextLevel).toBe(280);

    // Beyond Level 18 -> Capped at Level 18
    const pMax = calculateLevelFromXP(50000);
    expect(pMax.level).toBe(18);
    expect(pMax.xpToNextLevel).toBe(0);
  });

  it('calculates PvP kill XP with underdog multiplier', () => {
    // Victim level 2: interval XP = 280, 45% = 126
    // Equal levels: 0 level difference -> 126 XP
    expect(calculatePvPKillXP(2, 2)).toBe(126);

    // Underdog: Killer level 2, Victim level 4 (2 level difference)
    // Victim level 4 interval XP = 480, 45% = 216
    // Underdog multiplier: +16% * 2 = +32% -> 216 * 1.32 = 285.12 -> 285
    expect(calculatePvPKillXP(2, 4)).toBe(285);

    // Killer higher level than victim: no underdog bonus
    // Killer level 5, Victim level 2 -> base 126 XP
    expect(calculatePvPKillXP(5, 2)).toBe(126);
  });

  it('calculates monster XP scaling and catch-up bonus', () => {
    // Base 100 XP, Monster level 1, Champion level 1 -> 100 XP
    expect(calculateMonsterKillXP(100, 1, 1)).toBe(100);

    // Base 100 XP, Monster level 3 (+6% per lvl -> +12% = 112 XP), Champion level 3 -> 112 XP
    expect(calculateMonsterKillXP(100, 3, 3)).toBe(112);

    // Deficit catch-up: Champion level 1 vs Monster level 3 (deficit of 2)
    // 112 + 2 * 30 = 172 XP
    expect(calculateMonsterKillXP(100, 3, 1)).toBe(172);
  });

  it('calculates shared XP equally among allies', () => {
    expect(calculateSharedXP(65, 1)).toBe(65);
    expect(calculateSharedXP(65, 2)).toBe(33); // 32.5 rounded
    expect(calculateSharedXP(65, 3)).toBe(22); // 21.67 rounded
    expect(calculateSharedXP(65, 0)).toBe(0);
  });
});
