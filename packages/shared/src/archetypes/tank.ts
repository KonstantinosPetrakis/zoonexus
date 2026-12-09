import { ChampionArchetypeDefinition } from './types';

/**
 * Standard Vanguard / Warden Tank Archetype Baseline (League Tank Average):
 * - Health: 650 base (+110 per level)
 * - Health Regen: 8.5 HP / 5s (+0.85 per level)
 * - Resource (Mana): 350 base (+45 per level)
 * - Mana Regen: 7.5 MP / 5s (+0.6 per level)
 * - Attack Damage: 62 base (+3.3 per level)
 * - Attack Speed: 0.625 base (+1.5% bonus AS per level)
 * - Armor: 39 base (+4.9 per level)
 * - Magic Resist: 32 base (+2.05 per level)
 * - Movement Speed: 335
 * - Basic Attack Range: 175 (Melee)
 * - Pathing Radius: 40 units
 */
export const TANK_BASELINE_ARCHETYPE: ChampionArchetypeDefinition = {
  id: 'vanguard_tank',
  name: 'Vanguard / Warden Tank',
  health: {
    base: 650,
    growthPerLevel: 110,
  },
  healthRegenPer5s: {
    base: 8.5,
    growthPerLevel: 0.85,
  },
  mana: {
    base: 350,
    growthPerLevel: 45,
  },
  manaRegenPer5s: {
    base: 7.5,
    growthPerLevel: 0.6,
  },
  attackDamage: {
    base: 62,
    growthPerLevel: 3.3,
  },
  attackSpeed: {
    base: 0.625,
    bonusPercentPerLevel: 0.015,
  },
  armor: {
    base: 39,
    growthPerLevel: 4.9,
  },
  magicResist: {
    base: 32,
    growthPerLevel: 2.05,
  },
  moveSpeed: 335,
  attackRange: 175,
  attackType: 'melee',
  projectileSpeed: 0,
  windupDuration: 0.26,
  pathingRadius: 40,
};
