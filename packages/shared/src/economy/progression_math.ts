export const MAX_CHAMPION_LEVEL = 18;

/**
 * Calculates cumulative total XP required to reach a specific level N (1 to 18).
 * Total_XP(N) = 50*N^2 + 30*N - 80
 */
export function getTotalXPForLevel(level: number): number {
  const clampedLevel = Math.max(1, Math.min(MAX_CHAMPION_LEVEL, level));
  return 50 * clampedLevel * clampedLevel + 30 * clampedLevel - 80;
}

/**
 * Calculates XP required to progress from `level` to `level + 1`.
 * For level L in [1, 17], equals Total_XP(L+1) - Total_XP(L) = 100*L + 80 = 180 + (L - 1)*100.
 * At level 18 (cap), returns 0.
 */
export function getXPToNextLevel(level: number): number {
  if (level >= MAX_CHAMPION_LEVEL) return 0;
  const current = Math.max(1, level);
  return 100 * current + 80;
}

export interface LevelProgress {
  level: number;
  currentLevelXP: number;
  xpToNextLevel: number;
  totalXP: number;
}

/**
 * Given cumulative total XP, calculates current level, XP within the current level,
 * and XP needed for the next level.
 */
export function calculateLevelFromXP(totalXP: number): LevelProgress {
  const safeXP = Math.max(0, totalXP);
  let level = 1;

  while (level < MAX_CHAMPION_LEVEL && safeXP >= getTotalXPForLevel(level + 1)) {
    level++;
  }

  const baseLevelXP = getTotalXPForLevel(level);
  const currentLevelXP = level >= MAX_CHAMPION_LEVEL ? 0 : safeXP - baseLevelXP;
  const xpToNextLevel = getXPToNextLevel(level);

  return {
    level,
    currentLevelXP,
    xpToNextLevel,
    totalXP: safeXP,
  };
}

/**
 * Calculates PvP Kill XP:
 * - Base: 45% of victim's current level interval XP
 * - Underdog multiplier: +16% bonus per level difference if victim is higher level
 */
export function calculatePvPKillXP(killerLevel: number, victimLevel: number): number {
  const intervalXP = getXPToNextLevel(victimLevel);
  const baseKillXP = intervalXP * 0.45;
  const levelDifference = Math.max(0, victimLevel - killerLevel);
  return Math.round(baseKillXP * (1 + 0.16 * levelDifference));
}

/**
 * Calculates Jungle Monster XP on kill:
 * - Scaled XP: Base * (1 + 0.06 * (monsterLevel - 1))
 * - Catch-up mechanic: +30 flat bonus XP per level deficit against higher-level camps
 */
export function calculateMonsterKillXP(
  baseXP: number,
  monsterLevel: number,
  championLevel: number
): number {
  const scaledXP = Math.round(baseXP * (1 + 0.06 * Math.max(0, monsterLevel - 1)));
  const deficit = Math.max(0, monsterLevel - championLevel);
  const catchUpBonus = deficit * 30;
  return scaledXP + catchUpBonus;
}

/**
 * Calculates shared XP per allied champion within sharing radius.
 */
export function calculateSharedXP(totalXP: number, alliedChampionCount: number): number {
  if (alliedChampionCount <= 0) return 0;
  return Math.round(totalXP / alliedChampionCount);
}
