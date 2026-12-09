import { ObjectiveType } from '../combat/types';

export const STARTING_GOLD = 850;
export const PASSIVE_GOLD_PER_SECOND = 1.6;
export const BASE_CHAMPION_KILL_GOLD = 300;
export const CHAMPION_ASSIST_POOL_GOLD = 150;
export const FIRST_BLOOD_BONUS_GOLD = 100;

export const OUTER_TURRET_LOCAL_GOLD = 100;
export const INNER_TURRET_LOCAL_GOLD = 100;
export const NEXUS_TURRET_GLOBAL_GOLD = 100;
export const INHIBITOR_KILL_GOLD = 50;

export const ALTAR_CAPTURE_GLOBAL_GOLD = 80;
export const ALTAR_PASSIVE_KILL_BONUS_GOLD = 3;

/**
 * Calculates passive gold accumulation.
 * Returns the whole gold units to grant, and the remainder fractional accumulator to retain.
 */
export function calculatePassiveGold(
  dtSeconds: number,
  fractionalAccumulator: number,
  goldPerSecond = PASSIVE_GOLD_PER_SECOND
): { goldToGrant: number; newAccumulator: number } {
  const total = fractionalAccumulator + dtSeconds * goldPerSecond;
  const goldToGrant = Math.floor(total);
  const newAccumulator = total - goldToGrant;
  return { goldToGrant, newAccumulator };
}

/**
 * Calculates PvP kill and assist payouts.
 */
export function calculatePvPBounties(
  isFirstBlood: boolean,
  assistCount: number
): { killerGold: number; assistGoldPerPlayer: number } {
  const killerGold = BASE_CHAMPION_KILL_GOLD + (isFirstBlood ? FIRST_BLOOD_BONUS_GOLD : 0);
  const assistGoldPerPlayer = assistCount > 0 ? Math.floor(CHAMPION_ASSIST_POOL_GOLD / assistCount) : 0;
  return { killerGold, assistGoldPerPlayer };
}

/**
 * Calculates minion bounty at a given match upgrade cycle index k (every 90s).
 */
export function calculateMinionBounty(
  minionType: 'melee' | 'ranged' | 'siege',
  upgradeIndex: number
): number {
  const k = Math.max(0, upgradeIndex);
  if (minionType === 'melee') {
    return Math.min(24, Math.round((20 + 0.125 * k) * 100) / 100);
  }
  if (minionType === 'ranged') {
    return Math.min(20, Math.round((17 + 0.125 * k) * 100) / 100);
  }
  // siege
  return Math.round((45 + 0.35 * k) * 100) / 100;
}

/**
 * Calculates structure gold distribution.
 */
export function calculateStructureBounty(
  type: ObjectiveType,
  alliesInRadiusCount: number
): {
  isGlobal: boolean;
  killerOrLocalGoldPerPlayer: number;
} {
  if (type === 'outer_turret') {
    const count = Math.max(1, alliesInRadiusCount);
    return { isGlobal: false, killerOrLocalGoldPerPlayer: Math.floor(OUTER_TURRET_LOCAL_GOLD / count) };
  }
  if (type === 'inhibitor_turret') {
    const count = Math.max(1, alliesInRadiusCount);
    return { isGlobal: false, killerOrLocalGoldPerPlayer: Math.floor(INNER_TURRET_LOCAL_GOLD / count) };
  }
  if (type === 'nexus_turret') {
    // 100 global gold awarded to all 3 players
    return { isGlobal: true, killerOrLocalGoldPerPlayer: NEXUS_TURRET_GLOBAL_GOLD };
  }
  if (type === 'inhibitor') {
    return { isGlobal: false, killerOrLocalGoldPerPlayer: INHIBITOR_KILL_GOLD };
  }
  // nexus destroyed: game over, 0 gold
  return { isGlobal: false, killerOrLocalGoldPerPlayer: 0 };
}
