import {
  ChampionArchetypeDefinition,
  MAGE_BASELINE_ARCHETYPE,
  MARKSMAN_BASELINE_ARCHETYPE,
  TANK_BASELINE_ARCHETYPE,
} from '@zoonexus/shared';
import { IGNATIUS } from './ignatius';
import { KIKICHA } from './kikicha';
import { LILY } from './lily';
import { ChampionDefinition, ChampionRole } from './types';

export const DEFAULT_CHAMPION_ID = KIKICHA.id;

export const CHAMPION_REGISTRY: Record<string, ChampionDefinition> = {
  [KIKICHA.id]: KIKICHA,
  [IGNATIUS.id]: IGNATIUS,
  [LILY.id]: LILY,
};

const ROLE_BASELINE_ARCHETYPE: Record<ChampionRole, ChampionArchetypeDefinition> = {
  Mage: MAGE_BASELINE_ARCHETYPE,
  Assassin: MAGE_BASELINE_ARCHETYPE,
  Support: MAGE_BASELINE_ARCHETYPE,
  Tank: TANK_BASELINE_ARCHETYPE,
  Fighter: TANK_BASELINE_ARCHETYPE,
  Marksman: MARKSMAN_BASELINE_ARCHETYPE,
};

export function getChampion(id: string): ChampionDefinition | undefined {
  return CHAMPION_REGISTRY[id];
}

export function resolveChampion(id?: string): ChampionDefinition {
  return (id ? CHAMPION_REGISTRY[id] : undefined) ?? KIKICHA;
}

export function listChampions(): ChampionDefinition[] {
  return Object.values(CHAMPION_REGISTRY);
}

/**
 * Converts a ChampionDefinition's specialized baseStats and statGrowth into a
 * ChampionArchetypeDefinition for canonical level-scaling and item stat calculation.
 */
export function championDefToArchetype(def: ChampionDefinition): ChampionArchetypeDefinition {
  const g = def.statGrowth;
  const fallback = ROLE_BASELINE_ARCHETYPE[def.role] ?? MAGE_BASELINE_ARCHETYPE;
  return {
    id: def.id,
    name: def.name,
    health: {
      base: def.baseStats.maxHealth,
      growthPerLevel: g?.maxHealth ?? 0,
    },
    healthRegenPer5s: {
      base: def.baseStats.healthRegenPer5s ?? fallback.healthRegenPer5s.base,
      growthPerLevel: g?.healthRegenPer5s ?? 0,
    },
    mana: {
      base: def.baseStats.maxMana,
      growthPerLevel: g?.maxMana ?? 0,
    },
    manaRegenPer5s: {
      base: def.baseStats.manaRegenPer5s ?? fallback.manaRegenPer5s.base,
      growthPerLevel: g?.manaRegenPer5s ?? 0,
    },
    attackDamage: {
      base: def.baseStats.attackDamage,
      growthPerLevel: g?.attackDamage ?? 0,
    },
    attackSpeed: {
      base: def.baseStats.attackSpeed ?? fallback.attackSpeed.base,
      bonusPercentPerLevel: g?.attackSpeed ?? fallback.attackSpeed.bonusPercentPerLevel,
    },
    armor: {
      base: def.baseStats.armor,
      growthPerLevel: g?.armor ?? 0,
    },
    magicResist: {
      base: def.baseStats.magicResist,
      growthPerLevel: g?.magicResist ?? 0,
    },
    moveSpeed: def.baseStats.moveSpeed,
    attackRange: def.baseStats.attackRange,
    attackType: def.baseStats.attackType ?? fallback.attackType,
    projectileSpeed: def.baseStats.projectileSpeed ?? fallback.projectileSpeed,
    windupDuration: def.baseStats.windupDuration ?? fallback.windupDuration,
    pathingRadius: def.baseStats.pathingRadius ?? fallback.pathingRadius,
  };
}

export function getChampionArchetype(championId: string): ChampionArchetypeDefinition {
  const def = CHAMPION_REGISTRY[championId];
  return def ? championDefToArchetype(def) : MAGE_BASELINE_ARCHETYPE;
}
