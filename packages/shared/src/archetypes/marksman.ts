import { ChampionArchetypeDefinition } from './types';

/**
 * Standard Sharpshooter Marksman Archetype Baseline (League Marksman Average):
 * - Health: 600 base (+104 per level)
 * - Health Regen: 3.75 HP / 5s (+0.55 per level)
 * - Resource (Mana): 320 base (+45 per level)
 * - Mana Regen: 7.0 MP / 5s (+0.65 per level)
 * - Attack Damage: 60 base (+3.15 per level)
 * - Attack Speed: 0.658 base (+3.2% bonus AS per level)
 * - Armor: 26 base (+4.4 per level)
 * - Magic Resist: 30 base (+1.3 per level)
 * - Movement Speed: 325
 * - Basic Attack Range: 550 (Ranged projectile)
 * - Basic Attack Missile Speed: 2100
 * - Pathing Radius: 32 units
 */
export const MARKSMAN_BASELINE_ARCHETYPE: ChampionArchetypeDefinition = {
  id: 'sharpshooter_marksman',
  name: 'Sharpshooter Marksman',
  health: {
    base: 600,
    growthPerLevel: 104,
  },
  healthRegenPer5s: {
    base: 3.75,
    growthPerLevel: 0.55,
  },
  mana: {
    base: 320,
    growthPerLevel: 45,
  },
  manaRegenPer5s: {
    base: 7.0,
    growthPerLevel: 0.65,
  },
  attackDamage: {
    base: 60,
    growthPerLevel: 3.15,
  },
  attackSpeed: {
    base: 0.658,
    bonusPercentPerLevel: 0.032,
  },
  armor: {
    base: 26,
    growthPerLevel: 4.4,
  },
  magicResist: {
    base: 30,
    growthPerLevel: 1.3,
  },
  moveSpeed: 325,
  attackRange: 550,
  attackType: 'ranged',
  projectileSpeed: 2100,
  windupDuration: 0.16,
  pathingRadius: 32,
};
