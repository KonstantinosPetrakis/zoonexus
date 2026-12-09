import { PURE_ENTITY_DEFINITIONS } from '../entities';

export type AttackType = 'melee' | 'ranged';

export interface StatGrowth {
  base: number;
  growthPerLevel: number;
}

export interface ChampionArchetypeDefinition {
  id: string;
  name: string;
  health: StatGrowth;
  healthRegenPer5s: StatGrowth;
  mana: StatGrowth;
  manaRegenPer5s: StatGrowth;
  attackDamage: StatGrowth;
  attackSpeed: {
    base: number;
    bonusPercentPerLevel: number; // e.g. 0.015 for +1.5% bonus AS per level
  };
  armor: StatGrowth;
  magicResist: StatGrowth;
  moveSpeed: number;
  attackRange: number;
  attackType?: AttackType;
  projectileSpeed?: number; // MOBA units/s (0 for melee)
  windupDuration?: number; // seconds
  pathingRadius: number; // in MOBA units (e.g. 32)
}

export interface ComputedChampionStats {
  level: number;
  maxHealth: number;
  healthRegenPer5s: number;
  maxMana: number;
  manaRegenPer5s: number;
  attackDamage: number;
  attackSpeed: number;
  armor: number;
  magicResist: number;
  moveSpeed: number;
  attackRange: number;
  attackType: AttackType;
  projectileSpeed: number;
  windupDuration: number;
  pathingRadius: number;
}

/**
 * Computes champion stats for a given level (1 to 18) based on archetype definition.
 */
export function computeChampionStats(
  archetype: ChampionArchetypeDefinition,
  level: number
): ComputedChampionStats {
  const clampedLevel = Math.max(1, Math.min(18, Math.floor(level)));
  const levelOffset = clampedLevel - 1;
  // Official Riot non-linear (quadratic) stat growth formula (Patch 4.20+)
  const growthMultiplier = levelOffset * (0.7025 + 0.0175 * levelOffset);
  const attackType: AttackType =
    archetype.attackType ?? (archetype.projectileSpeed === 0 ? 'melee' : 'ranged');
  const defaultProjSpeed =
    attackType === 'melee'
      ? 0
      : PURE_ENTITY_DEFINITIONS.champion_default.combat.baseProjectileSpeed;

  return {
    level: clampedLevel,
    maxHealth: Math.round(archetype.health.base + archetype.health.growthPerLevel * growthMultiplier),
    healthRegenPer5s:
      Math.round((archetype.healthRegenPer5s.base + archetype.healthRegenPer5s.growthPerLevel * growthMultiplier) * 100) /
      100,
    maxMana: Math.round(archetype.mana.base + archetype.mana.growthPerLevel * growthMultiplier),
    manaRegenPer5s:
      Math.round((archetype.manaRegenPer5s.base + archetype.manaRegenPer5s.growthPerLevel * growthMultiplier) * 100) /
      100,
    attackDamage:
      Math.round((archetype.attackDamage.base + archetype.attackDamage.growthPerLevel * growthMultiplier) * 10) / 10,
    attackSpeed:
      Math.round(archetype.attackSpeed.base * (1 + archetype.attackSpeed.bonusPercentPerLevel * levelOffset) * 1000) /
      1000,
    armor: Math.round((archetype.armor.base + archetype.armor.growthPerLevel * growthMultiplier) * 10) / 10,
    magicResist: Math.round((archetype.magicResist.base + archetype.magicResist.growthPerLevel * growthMultiplier) * 10) / 10,
    moveSpeed: archetype.moveSpeed,
    attackRange: archetype.attackRange,
    attackType,
    projectileSpeed: archetype.projectileSpeed ?? defaultProjSpeed,
    windupDuration:
      archetype.windupDuration ?? PURE_ENTITY_DEFINITIONS.champion_default.combat.windupDuration,
    pathingRadius: archetype.pathingRadius,
  };
}
