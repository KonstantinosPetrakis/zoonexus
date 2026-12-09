import { ChampionArchetypeDefinition } from './types';
import { PURE_ENTITY_DEFINITIONS } from '../entities';

/**
 * Standard Control/Burst Mage Archetype Baseline (LeBlanc Profile):
 * - Health: 598 base (+111 per level)
 * - Health Regen: 7.5 HP / 5s (+0.55 per level)
 * - Resource (Mana): 400 base (+25 per level)
 * - Mana Regen: 8.0 MP / 5s (+0.8 per level)
 * - Attack Damage: 55 base (+2.2 per level)
 * - Attack Speed: 0.658 base (+1.5% bonus AS per level)
 * - Armor: 22 base (+4.7 per level)
 * - Magic Resist: 30 base (+1.3 per level)
 * - Movement Speed: 340
 * - Basic Attack Range: 525 (Ranged projectile)
 * - Basic Attack Missile Speed: 1700
 * - Pathing Radius: 35 units (Standard 35 footprint)
 */
export const MAGE_BASELINE_ARCHETYPE: ChampionArchetypeDefinition = {
  id: 'control_burst_mage',
  name: 'Control / Burst Mage',
  health: {
    base: 598,
    growthPerLevel: 111,
  },
  healthRegenPer5s: {
    base: 7.5,
    growthPerLevel: 0.55,
  },
  mana: {
    base: 400,
    growthPerLevel: 25,
  },
  manaRegenPer5s: {
    base: 8.0,
    growthPerLevel: 0.8,
  },
  attackDamage: {
    base: 55,
    growthPerLevel: 2.2,
  },
  attackSpeed: {
    base: 0.658,
    bonusPercentPerLevel: 0.015, // +1.5% per level
  },
  armor: {
    base: 22,
    growthPerLevel: 4.7,
  },
  magicResist: {
    base: 30,
    growthPerLevel: 1.3,
  },
  moveSpeed: PURE_ENTITY_DEFINITIONS.champion_default.combat.baseMoveSpeed,
  attackRange: PURE_ENTITY_DEFINITIONS.champion_default.combat.baseAttackRange,
  attackType: 'ranged',
  projectileSpeed: PURE_ENTITY_DEFINITIONS.champion_default.combat.baseProjectileSpeed,
  windupDuration: PURE_ENTITY_DEFINITIONS.champion_default.combat.windupDuration,
  pathingRadius: PURE_ENTITY_DEFINITIONS.champion_default.combat.pathingRadius,
};
