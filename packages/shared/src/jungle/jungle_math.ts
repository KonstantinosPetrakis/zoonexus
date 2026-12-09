import { MonsterDefinition, MonsterTypeId } from './types';
import { mobaToMeters } from '../config';

export const PATIENCE_MAX = 100;
export const PATIENCE_DECAY_PER_SECOND = 35;
export const PATIENCE_AGGRO_SWAP_PENALTY = 20;

/**
 * Calculates dynamic monster level from the average level of all active champions.
 * Monsters never change stats while alive.
 */
export function calculateMonsterLevel(championLevels: number[]): number {
  if (championLevels.length === 0) return 1;
  const sum = championLevels.reduce((acc, lvl) => acc + lvl, 0);
  const avg = sum / championLevels.length;
  return Math.max(1, Math.min(18, Math.round(avg)));
}

export interface ComputedMonsterStats {
  type: MonsterTypeId;
  level: number;
  maxHealth: number;
  attackDamage: number;
  attackSpeed: number;
  armor: number;
  magicResist: number;
  moveSpeed: number;
  attackRangeMeters: number;
  projectileSpeedMeters: number;
  goldPayout: number;
  baseXpPayout: number;
  isEpicBoss: boolean;
}

/**
 * Computes monster stats based on monster level (Level 1 baseline + per-level growth).
 */
export function computeMonsterStats(
  def: MonsterDefinition,
  monsterLevel: number
): ComputedMonsterStats {
  const level = Math.max(1, Math.min(18, Math.floor(monsterLevel)));
  const levelOffset = level - 1;

  const maxHealth = Math.round(def.baseHealth + def.hpGrowthPerLevel * levelOffset);
  const attackDamage = Math.round((def.baseAttackDamage + def.adGrowthPerLevel * levelOffset) * 10) / 10;

  return {
    type: def.type,
    level,
    maxHealth,
    attackDamage,
    attackSpeed: def.attackSpeed,
    armor: def.armor,
    magicResist: def.magicResist,
    moveSpeed: mobaToMeters(def.moveSpeed),
    attackRangeMeters: mobaToMeters(def.attackRange),
    projectileSpeedMeters: mobaToMeters(def.projectileSpeed),
    goldPayout: def.goldPayout,
    baseXpPayout: def.baseXpPayout,
    isEpicBoss: def.isEpicBoss,
  };
}

/**
 * Evaluates patience decay when monster is pulled outside tether or rapidly swaps aggro.
 */
export function stepMonsterPatience(
  currentPatience: number,
  isBeyondTether: boolean,
  didSwapAggro: boolean,
  dt: number
): { newPatience: number; isResetTriggered: boolean } {
  let patience = currentPatience;

  if (didSwapAggro) {
    patience -= PATIENCE_AGGRO_SWAP_PENALTY;
  }

  if (isBeyondTether) {
    patience -= PATIENCE_DECAY_PER_SECOND * dt;
  } else if (!didSwapAggro && patience < PATIENCE_MAX) {
    // Slowly recover patience while inside leash if not stressed
    patience = Math.min(PATIENCE_MAX, patience + 5 * dt);
  }

  patience = Math.max(0, Math.min(PATIENCE_MAX, patience));
  const isResetTriggered = patience <= 0;

  return {
    newPatience: patience,
    isResetTriggered,
  };
}
