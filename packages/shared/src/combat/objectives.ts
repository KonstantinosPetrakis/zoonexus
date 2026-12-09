import { ObjectiveDefinition, ObjectiveType } from './types';
import { PURE_ENTITY_DEFINITIONS } from '../entities';

export const INHIBITOR_RESPAWN_MS = 5 * 60 * 1000; // 5 minutes

export const OBJECTIVE_BASE_STATS: Record<
  ObjectiveType,
  {
    maxHealth: number;
    healthRegenPer5s?: number;
    armor: number;
    magicResist: number;
    attackDamage: number;
    attackRange: number;
    attackSpeed: number;
    projectileSpeed: number;
  }
> = {
  outer_turret: {
    maxHealth: 3300,
    armor: 40,
    magicResist: 40,
    attackDamage: 152,
    attackRange: PURE_ENTITY_DEFINITIONS.objective_outer_turret.combat.baseAttackRange,
    attackSpeed: PURE_ENTITY_DEFINITIONS.objective_outer_turret.combat.baseAttackSpeed,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.objective_outer_turret.combat.baseProjectileSpeed,
  },
  inhibitor_turret: {
    maxHealth: 3600,
    armor: 50,
    magicResist: 50,
    attackDamage: 170,
    attackRange: PURE_ENTITY_DEFINITIONS.objective_inhibitor_turret.combat.baseAttackRange,
    attackSpeed: PURE_ENTITY_DEFINITIONS.objective_inhibitor_turret.combat.baseAttackSpeed,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.objective_inhibitor_turret.combat.baseProjectileSpeed,
  },
  inhibitor: {
    maxHealth: 2500,
    healthRegenPer5s: 75,
    armor: 20,
    magicResist: 20,
    attackDamage: 0,
    attackRange: PURE_ENTITY_DEFINITIONS.objective_inhibitor.combat.baseAttackRange,
    attackSpeed: PURE_ENTITY_DEFINITIONS.objective_inhibitor.combat.baseAttackSpeed,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.objective_inhibitor.combat.baseProjectileSpeed,
  },
  nexus_turret: {
    maxHealth: 3600,
    armor: 50,
    magicResist: 50,
    attackDamage: 180,
    attackRange: PURE_ENTITY_DEFINITIONS.objective_nexus_turret.combat.baseAttackRange,
    attackSpeed: PURE_ENTITY_DEFINITIONS.objective_nexus_turret.combat.baseAttackSpeed,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.objective_nexus_turret.combat.baseProjectileSpeed,
  },
  nexus: {
    maxHealth: 4000,
    healthRegenPer5s: 100,
    armor: 0,
    magicResist: 0,
    attackDamage: 0,
    attackRange: PURE_ENTITY_DEFINITIONS.objective_nexus.combat.baseAttackRange,
    attackSpeed: PURE_ENTITY_DEFINITIONS.objective_nexus.combat.baseAttackSpeed,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.objective_nexus.combat.baseProjectileSpeed,
  },
  fountain_turret: {
    maxHealth: 9999,
    armor: 0,
    magicResist: 0,
    attackDamage: 1000,
    attackRange: PURE_ENTITY_DEFINITIONS.objective_fountain_turret.combat.baseAttackRange,
    attackSpeed: PURE_ENTITY_DEFINITIONS.objective_fountain_turret.combat.baseAttackSpeed,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.objective_fountain_turret.combat.baseProjectileSpeed,
  },
};

export const HARVEST_VALLEY_OBJECTIVES: Record<string, ObjectiveDefinition> = {
  // Blue Top
  blue_top_turret: {
    id: 'blue_top_turret',
    name: 'Blue Top Turret',
    type: 'outer_turret',
    team: 'blue',
    lane: 'top',
    ...OBJECTIVE_BASE_STATS.outer_turret,
  },
  blue_top_inhibitor_turret: {
    id: 'blue_top_inhibitor_turret',
    name: 'Blue Top Inhibitor Turret',
    type: 'inhibitor_turret',
    team: 'blue',
    lane: 'top',
    ...OBJECTIVE_BASE_STATS.inhibitor_turret,
  },
  blue_top_inhibitor: {
    id: 'blue_top_inhibitor',
    name: 'Blue Top Inhibitor',
    type: 'inhibitor',
    team: 'blue',
    lane: 'top',
    ...OBJECTIVE_BASE_STATS.inhibitor,
  },
  // Blue Bot
  blue_bot_turret: {
    id: 'blue_bot_turret',
    name: 'Blue Bot Turret',
    type: 'outer_turret',
    team: 'blue',
    lane: 'bot',
    ...OBJECTIVE_BASE_STATS.outer_turret,
  },
  blue_bot_inhibitor_turret: {
    id: 'blue_bot_inhibitor_turret',
    name: 'Blue Bot Inhibitor Turret',
    type: 'inhibitor_turret',
    team: 'blue',
    lane: 'bot',
    ...OBJECTIVE_BASE_STATS.inhibitor_turret,
  },
  blue_bot_inhibitor: {
    id: 'blue_bot_inhibitor',
    name: 'Blue Bot Inhibitor',
    type: 'inhibitor',
    team: 'blue',
    lane: 'bot',
    ...OBJECTIVE_BASE_STATS.inhibitor,
  },
  // Blue Base
  blue_nexus_turret: {
    id: 'blue_nexus_turret',
    name: 'Blue Nexus Turret',
    type: 'nexus_turret',
    team: 'blue',
    ...OBJECTIVE_BASE_STATS.nexus_turret,
  },
  blue_nexus: {
    id: 'blue_nexus',
    name: 'Blue Nexus',
    type: 'nexus',
    team: 'blue',
    ...OBJECTIVE_BASE_STATS.nexus,
  },
  blue_fountain_turret: {
    id: 'blue_fountain_turret',
    name: 'Blue Nexus Obelisk',
    type: 'fountain_turret',
    team: 'blue',
    untargetable: true,
    ...OBJECTIVE_BASE_STATS.fountain_turret,
  },

  // Red Top
  red_top_turret: {
    id: 'red_top_turret',
    name: 'Red Top Turret',
    type: 'outer_turret',
    team: 'red',
    lane: 'top',
    ...OBJECTIVE_BASE_STATS.outer_turret,
  },
  red_top_inhibitor_turret: {
    id: 'red_top_inhibitor_turret',
    name: 'Red Top Inhibitor Turret',
    type: 'inhibitor_turret',
    team: 'red',
    lane: 'top',
    ...OBJECTIVE_BASE_STATS.inhibitor_turret,
  },
  red_top_inhibitor: {
    id: 'red_top_inhibitor',
    name: 'Red Top Inhibitor',
    type: 'inhibitor',
    team: 'red',
    lane: 'top',
    ...OBJECTIVE_BASE_STATS.inhibitor,
  },
  // Red Bot
  red_bot_turret: {
    id: 'red_bot_turret',
    name: 'Red Bot Turret',
    type: 'outer_turret',
    team: 'red',
    lane: 'bot',
    ...OBJECTIVE_BASE_STATS.outer_turret,
  },
  red_bot_inhibitor_turret: {
    id: 'red_bot_inhibitor_turret',
    name: 'Red Bot Inhibitor Turret',
    type: 'inhibitor_turret',
    team: 'red',
    lane: 'bot',
    ...OBJECTIVE_BASE_STATS.inhibitor_turret,
  },
  red_bot_inhibitor: {
    id: 'red_bot_inhibitor',
    name: 'Red Bot Inhibitor',
    type: 'inhibitor',
    team: 'red',
    lane: 'bot',
    ...OBJECTIVE_BASE_STATS.inhibitor,
  },
  // Red Base
  red_nexus_turret: {
    id: 'red_nexus_turret',
    name: 'Red Nexus Turret',
    type: 'nexus_turret',
    team: 'red',
    ...OBJECTIVE_BASE_STATS.nexus_turret,
  },
  red_nexus: {
    id: 'red_nexus',
    name: 'Red Nexus',
    type: 'nexus',
    team: 'red',
    ...OBJECTIVE_BASE_STATS.nexus,
  },
  red_fountain_turret: {
    id: 'red_fountain_turret',
    name: 'Red Nexus Obelisk',
    type: 'fountain_turret',
    team: 'red',
    untargetable: true,
    ...OBJECTIVE_BASE_STATS.fountain_turret,
  },
};

/**
 * Validates whether an objective is currently active and vulnerable to damage.
 * - If the objective itself is already destroyed, it is not active.
 * - Outer turrets are active by default.
 * - Inhibitor turrets require the corresponding lane outer turret destroyed.
 * - Inhibitors require the corresponding lane inhibitor turret destroyed.
 * - Nexus turret requires AT LEAST ONE inhibitor on that team to be currently destroyed.
 * - Nexus requires the nexus turret to be destroyed.
 */
export function isObjectiveActive(
  objectiveId: string,
  destroyedObjectives: ReadonlySet<string>
): boolean {
  if (destroyedObjectives.has(objectiveId)) {
    return false;
  }

  switch (objectiveId) {
    // Outer turrets & fountain obelisks
    case 'blue_top_turret':
    case 'blue_bot_turret':
    case 'red_top_turret':
    case 'red_bot_turret':
    case 'blue_fountain_turret':
    case 'red_fountain_turret':
      return true;

    // Inhibitor turrets
    case 'blue_top_inhibitor_turret':
      return destroyedObjectives.has('blue_top_turret');
    case 'blue_bot_inhibitor_turret':
      return destroyedObjectives.has('blue_bot_turret');
    case 'red_top_inhibitor_turret':
      return destroyedObjectives.has('red_top_turret');
    case 'red_bot_inhibitor_turret':
      return destroyedObjectives.has('red_bot_turret');

    // Inhibitors
    case 'blue_top_inhibitor':
      return destroyedObjectives.has('blue_top_inhibitor_turret');
    case 'blue_bot_inhibitor':
      return destroyedObjectives.has('blue_bot_inhibitor_turret');
    case 'red_top_inhibitor':
      return destroyedObjectives.has('red_top_inhibitor_turret');
    case 'red_bot_inhibitor':
      return destroyedObjectives.has('red_bot_inhibitor_turret');

    // Nexus turrets (needs at least one inhibitor currently destroyed)
    case 'blue_nexus_turret':
      return destroyedObjectives.has('blue_top_inhibitor') || destroyedObjectives.has('blue_bot_inhibitor');
    case 'red_nexus_turret':
      return destroyedObjectives.has('red_top_inhibitor') || destroyedObjectives.has('red_bot_inhibitor');

    // Nexuses
    case 'blue_nexus':
      return destroyedObjectives.has('blue_nexus_turret');
    case 'red_nexus':
      return destroyedObjectives.has('red_nexus_turret');

    default:
      return false;
  }
}
