import { mobaToMeters } from '../config';
import { PURE_ENTITY_DEFINITIONS } from '../entities';
import { MinionDefinition, MinionType, MinionWorldStats } from './types';

export const MINION_WAVE_START_TIME_SECONDS = 75; // 1:15
export const MINION_WAVE_INTERVAL_SECONDS = 30; // 30s
export const MINION_UPGRADE_CYCLE_SECONDS = 90; // Every 90s (every 3 waves)
export const PRIMAL_HARVEST_DURATION_SECONDS = 180; // 3 minutes (Twisted Treeline Crest of Crushing Wrath)

export const PRIMAL_HARVEST_MINION_BONUSES: Record<
  MinionType,
  { attackDamage: number; armor: number; magicResist: number; attackRange: number }
> = {
  melee: { attackDamage: 15, armor: 20, magicResist: 20, attackRange: 75 },
  ranged: { attackDamage: 20, armor: 10, magicResist: 10, attackRange: 100 },
  siege: { attackDamage: 50, armor: 30, magicResist: 30, attackRange: 350 },
};

export const MINION_DEFINITIONS: Record<MinionType, MinionDefinition> = {
  melee: {
    type: 'melee',
    maxHealth: 477,
    armor: 0,
    magicResist: 0,
    attackDamage: 12,
    attackRange: PURE_ENTITY_DEFINITIONS.minion_melee.combat.baseAttackRange,
    attackSpeed: PURE_ENTITY_DEFINITIONS.minion_melee.combat.baseAttackSpeed,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.minion_melee.combat.baseProjectileSpeed,
    moveSpeed: PURE_ENTITY_DEFINITIONS.minion_melee.combat.baseMoveSpeed,
    hpGrowthPer90s: 18,
    adGrowthPer90s: 1.2,
    baseBounty: 20,
    bountyGrowthPer90s: 0.125,
    bountyCap: 24,
    baseXP: 65,
  },
  ranged: {
    type: 'ranged',
    maxHealth: 296,
    armor: 0,
    magicResist: 0,
    attackDamage: 24,
    attackRange: PURE_ENTITY_DEFINITIONS.minion_ranged.combat.baseAttackRange,
    attackSpeed: PURE_ENTITY_DEFINITIONS.minion_ranged.combat.baseAttackSpeed,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.minion_ranged.combat.baseProjectileSpeed,
    moveSpeed: PURE_ENTITY_DEFINITIONS.minion_ranged.combat.baseMoveSpeed,
    hpGrowthPer90s: 6,
    adGrowthPer90s: 2.0,
    baseBounty: 17,
    bountyGrowthPer90s: 0.125,
    bountyCap: 20,
    baseXP: 32,
  },
  siege: {
    type: 'siege',
    maxHealth: 800,
    armor: 0,
    magicResist: 0,
    attackDamage: 40,
    attackRange: PURE_ENTITY_DEFINITIONS.minion_siege.combat.baseAttackRange,
    attackSpeed: PURE_ENTITY_DEFINITIONS.minion_siege.combat.baseAttackSpeed,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.minion_siege.combat.baseProjectileSpeed,
    moveSpeed: PURE_ENTITY_DEFINITIONS.minion_siege.combat.baseMoveSpeed,
    hpGrowthPer90s: 32,
    adGrowthPer90s: 3.0,
    baseBounty: 45,
    bountyGrowthPer90s: 0.35,
    bountyCap: undefined,
    baseXP: 95,
  },
};

const minionWorldStatsCache = new Map<MinionType, MinionWorldStats>();

export function getMinionWorldStats(type: MinionType): MinionWorldStats {
  const cached = minionWorldStatsCache.get(type);
  if (cached) return cached;

  const def = MINION_DEFINITIONS[type];
  const converted: MinionWorldStats = {
    attackRange: mobaToMeters(def.attackRange),
    projectileSpeed: mobaToMeters(def.projectileSpeed),
    moveSpeed: mobaToMeters(def.moveSpeed),
  };
  minionWorldStatsCache.set(type, converted);
  return converted;
}

/**
 * Upgrade Step n: n = max(0, floor((t - 90) / 90))
 */
export function getMinionUpgradeIndex(gameTimeSeconds: number): number {
  return Math.max(0, Math.floor((gameTimeSeconds - 90) / 90));
}

/**
 * Movement Speed: t < 360 => 325; t >= 360 => min(425, 325 + 0.5 * (t - 360))
 */
export function getMinionMoveSpeed(gameTimeSeconds: number): number {
  if (gameTimeSeconds < 360) return 325;
  return Math.min(425, Math.round((325 + 0.5 * (gameTimeSeconds - 360)) * 10) / 10);
}

/**
 * Melee HP(n): n <= 5 => 477 + 18n; 5 < n <= 25 => 567 + 21(n - 5); n > 25 => 1300
 */
export function getMeleeMinionHP(n: number): number {
  if (n <= 5) return 477 + 18 * n;
  if (n <= 25) return 567 + 21 * (n - 5);
  return 1300;
}

/**
 * Caster HP(n): n <= 5 => 296 + 6n; 5 < n <= 25 => 326 + 8(n - 5); n > 25 => 485
 */
export function getCasterMinionHP(n: number): number {
  if (n <= 5) return 296 + 6 * n;
  if (n <= 25) return 326 + 8 * (n - 5);
  return 485;
}

export interface ComputedMinionStats {
  type: MinionType;
  maxHealth: number;
  attackDamage: number;
  attackSpeed: number;
  armor: number;
  magicResist: number;
  moveSpeed: number;
  attackRange: number;
  bounty: number;
  xp: number;
  worldStats: MinionWorldStats;
}

/**
 * Returns deterministic minion stats and bounty at a given game time.
 */
export function getMinionStatsAtGameTime(
  type: MinionType,
  gameTimeSeconds: number,
  isPrimalHarvest = false
): ComputedMinionStats {
  const def = MINION_DEFINITIONS[type];
  const n = getMinionUpgradeIndex(gameTimeSeconds);
  const primalBonus = isPrimalHarvest ? PRIMAL_HARVEST_MINION_BONUSES[type] : undefined;

  let maxHealth: number;
  if (type === 'melee') {
    maxHealth = getMeleeMinionHP(n);
  } else if (type === 'ranged') {
    maxHealth = getCasterMinionHP(n);
  } else {
    maxHealth = Math.round(def.maxHealth + def.hpGrowthPer90s * n);
  }

  const attackDamage =
    Math.round((def.attackDamage + def.adGrowthPer90s * n) * 10) / 10 +
    (primalBonus?.attackDamage ?? 0);
  const armor = def.armor + (primalBonus?.armor ?? 0);
  const magicResist = def.magicResist + (primalBonus?.magicResist ?? 0);
  const attackRange = def.attackRange + (primalBonus?.attackRange ?? 0);
  const rawBounty = def.baseBounty + def.bountyGrowthPer90s * n;
  const bounty = def.bountyCap !== undefined ? Math.min(def.bountyCap, Math.round(rawBounty * 100) / 100) : Math.round(rawBounty * 100) / 100;
  const moveSpeed = getMinionMoveSpeed(gameTimeSeconds);

  const worldStats: MinionWorldStats = {
    attackRange: mobaToMeters(attackRange),
    projectileSpeed: mobaToMeters(def.projectileSpeed),
    moveSpeed: mobaToMeters(moveSpeed),
  };

  return {
    type,
    maxHealth,
    attackDamage,
    attackSpeed: def.attackSpeed,
    armor,
    magicResist,
    moveSpeed,
    attackRange,
    bounty,
    xp: def.baseXP,
    worldStats,
  };
}

/**
 * Determines whether a wave should include a Cannon / Siege minion.
 * - Early match (waves 1 to 30): Spawns every 3rd wave (3, 6, 9, ...).
 * - Mid match (waves 31 to 40): Spawns every 2nd wave.
 * - Late match (waves > 40): Spawns every wave.
 */
export function shouldSpawnCannonWave(waveNumber: number): boolean {
  if (waveNumber <= 0) return false;
  if (waveNumber <= 30) {
    return waveNumber % 3 === 0;
  }
  if (waveNumber <= 40) {
    return waveNumber % 2 === 0;
  }
  return true;
}

/**
 * Returns the list of minion types to spawn in wave `waveNumber`.
 */
export function getMinionWaveComposition(waveNumber: number): MinionType[] {
  const hasCannon = shouldSpawnCannonWave(waveNumber);
  if (hasCannon) {
    return ['melee', 'melee', 'melee', 'siege', 'ranged', 'ranged', 'ranged'];
  }
  return ['melee', 'melee', 'melee', 'ranged', 'ranged', 'ranged'];
}

/**
 * Proximity radius in MOBA units for XP sharing (~1600 units = 56m)
 */
export const MINION_XP_SHARE_RADIUS_MOBA = 1600;
export const MINION_XP_SHARE_RADIUS_METERS = mobaToMeters(MINION_XP_SHARE_RADIUS_MOBA);
