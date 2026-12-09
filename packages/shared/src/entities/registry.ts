import { PureEntityDefinition, ConvertedWorldMetrics, convertEntityMetrics } from './types';

const BASE_TURRET_VISUAL = {
  capsuleRadius: 120,
  capsuleHeight: 400,
  healthBarYOffset: 310,
  healthBarWidth: 220,
  healthBarHeight: 20,
} as const;

const BASE_TURRET_COMBAT = {
  gameplayRadius: 140,
  pathingRadius: 120,
  baseMoveSpeed: 0,
  baseAttackRange: 775,
  baseAttackSpeed: 0.83,
  baseProjectileSpeed: 1200,
  windupDuration: 0.15,
  visionRadius: 1350,
  trueSightRadius: 1100,
} as const;

export const PURE_ENTITY_DEFINITIONS = {
  // -------------------------------------------------------------
  // CHAMPIONS
  // -------------------------------------------------------------
  champion_default: {
    id: 'champion_default',
    name: 'Champion Default',
    category: 'champion',
    visual: {
      capsuleRadius: 45,
      capsuleHeight: 120,
      healthBarYOffset: 140,
      healthBarWidth: 110,
      healthBarHeight: 12,
    },
    combat: {
      gameplayRadius: 65,
      pathingRadius: 35,
      baseMoveSpeed: 340,
      baseAttackRange: 525,
      baseAttackSpeed: 0.658,
      baseProjectileSpeed: 1700,
      windupDuration: 0.20,
      visionRadius: 1350,
    },
  },

  // -------------------------------------------------------------
  // MINIONS
  // -------------------------------------------------------------
  minion_melee: {
    id: 'minion_melee',
    name: 'Melee Minion',
    category: 'minion',
    subType: 'melee',
    visual: {
      capsuleRadius: 30,
      capsuleHeight: 83,
      healthBarYOffset: 78,
      healthBarWidth: 65,
      healthBarHeight: 7,
    },
    combat: {
      gameplayRadius: 25,
      pathingRadius: 32,
      baseMoveSpeed: 325,
      baseAttackRange: 110,
      baseAttackSpeed: 1.25,
      baseProjectileSpeed: 0,
      windupDuration: 0.25,
      visionRadius: 1200,
    },
  },

  minion_ranged: {
    id: 'minion_ranged',
    name: 'Caster Minion',
    category: 'minion',
    subType: 'ranged',
    visual: {
      capsuleRadius: 24,
      capsuleHeight: 68,
      healthBarYOffset: 66,
      healthBarWidth: 65,
      healthBarHeight: 7,
    },
    combat: {
      gameplayRadius: 25,
      pathingRadius: 32,
      baseMoveSpeed: 325,
      baseAttackRange: 550,
      baseAttackSpeed: 0.67,
      baseProjectileSpeed: 650,
      windupDuration: 0.30,
      visionRadius: 1200,
    },
  },

  minion_siege: {
    id: 'minion_siege',
    name: 'Siege Minion',
    category: 'minion',
    subType: 'siege',
    visual: {
      capsuleRadius: 38,
      capsuleHeight: 108,
      healthBarYOffset: 96,
      healthBarWidth: 82,
      healthBarHeight: 8,
    },
    combat: {
      gameplayRadius: 33,
      pathingRadius: 40,
      baseMoveSpeed: 325,
      baseAttackRange: 450,
      baseAttackSpeed: 1.0,
      baseProjectileSpeed: 1200,
      windupDuration: 0.25,
      visionRadius: 1200,
    },
  },

  // -------------------------------------------------------------
  // JUNGLE MONSTERS
  // -------------------------------------------------------------
  monster_big_golem: {
    id: 'monster_big_golem',
    name: 'Big Golem',
    category: 'monster',
    subType: 'big_golem',
    visual: {
      capsuleRadius: 95,
      capsuleHeight: 200,
      healthBarYOffset: 145,
      healthBarWidth: 105,
      healthBarHeight: 10,
    },
    combat: {
      gameplayRadius: 45,
      pathingRadius: 45,
      baseMoveSpeed: 330,
      baseAttackRange: 150,
      baseAttackSpeed: 0.613,
      baseProjectileSpeed: 0,
      windupDuration: 0.25,
      visionRadius: 0,
    },
  },

  monster_small_golem: {
    id: 'monster_small_golem',
    name: 'Small Golem',
    category: 'monster',
    subType: 'small_golem',
    visual: {
      capsuleRadius: 60,
      capsuleHeight: 125,
      healthBarYOffset: 98,
      healthBarWidth: 70,
      healthBarHeight: 8,
    },
    combat: {
      gameplayRadius: 30,
      pathingRadius: 32,
      baseMoveSpeed: 330,
      baseAttackRange: 150,
      baseAttackSpeed: 0.613,
      baseProjectileSpeed: 0,
      windupDuration: 0.25,
      visionRadius: 0,
    },
  },

  monster_giant_wolf: {
    id: 'monster_giant_wolf',
    name: 'Giant Wolf',
    category: 'monster',
    subType: 'giant_wolf',
    visual: {
      capsuleRadius: 95,
      capsuleHeight: 188,
      healthBarYOffset: 138,
      healthBarWidth: 105,
      healthBarHeight: 10,
    },
    combat: {
      gameplayRadius: 45,
      pathingRadius: 45,
      baseMoveSpeed: 440,
      baseAttackRange: 125,
      baseAttackSpeed: 0.625,
      baseProjectileSpeed: 0,
      windupDuration: 0.25,
      visionRadius: 0,
    },
  },

  monster_lesser_wolf: {
    id: 'monster_lesser_wolf',
    name: 'Lesser Wolf',
    category: 'monster',
    subType: 'lesser_wolf',
    visual: {
      capsuleRadius: 60,
      capsuleHeight: 125,
      healthBarYOffset: 98,
      healthBarWidth: 70,
      healthBarHeight: 8,
    },
    combat: {
      gameplayRadius: 30,
      pathingRadius: 32,
      baseMoveSpeed: 440,
      baseAttackRange: 125,
      baseAttackSpeed: 0.625,
      baseProjectileSpeed: 0,
      windupDuration: 0.25,
      visionRadius: 0,
    },
  },

  monster_big_wraith: {
    id: 'monster_big_wraith',
    name: 'Big Wraith',
    category: 'monster',
    subType: 'big_wraith',
    visual: {
      capsuleRadius: 90,
      capsuleHeight: 188,
      healthBarYOffset: 138,
      healthBarWidth: 105,
      healthBarHeight: 10,
    },
    combat: {
      gameplayRadius: 45,
      pathingRadius: 45,
      baseMoveSpeed: 330,
      baseAttackRange: 300,
      baseAttackSpeed: 0.638,
      baseProjectileSpeed: 1000,
      windupDuration: 0.25,
      visionRadius: 0,
    },
  },

  monster_lesser_wraith: {
    id: 'monster_lesser_wraith',
    name: 'Lesser Wraith',
    category: 'monster',
    subType: 'lesser_wraith',
    visual: {
      capsuleRadius: 60,
      capsuleHeight: 125,
      healthBarYOffset: 98,
      healthBarWidth: 70,
      healthBarHeight: 8,
    },
    combat: {
      gameplayRadius: 30,
      pathingRadius: 32,
      baseMoveSpeed: 330,
      baseAttackRange: 300,
      baseAttackSpeed: 0.638,
      baseProjectileSpeed: 1000,
      windupDuration: 0.25,
      visionRadius: 0,
    },
  },

  monster_vilemaw: {
    id: 'monster_vilemaw',
    name: 'Vilemaw',
    category: 'monster',
    subType: 'vilemaw',
    visual: {
      capsuleRadius: 190,
      capsuleHeight: 400,
      healthBarYOffset: 260,
      healthBarWidth: 185,
      healthBarHeight: 16,
    },
    combat: {
      gameplayRadius: 140,
      pathingRadius: 120,
      baseMoveSpeed: 0,
      baseAttackRange: 800,
      baseAttackSpeed: 0.75,
      baseProjectileSpeed: 1300,
      windupDuration: 0.30,
      visionRadius: 0,
    },
  },

  // -------------------------------------------------------------
  // STRUCTURES & OBJECTIVES
  // -------------------------------------------------------------
  objective_outer_turret: {
    id: 'objective_outer_turret',
    name: 'Outer Turret',
    category: 'objective',
    subType: 'outer_turret',
    visual: BASE_TURRET_VISUAL,
    combat: BASE_TURRET_COMBAT,
  },

  objective_inhibitor_turret: {
    id: 'objective_inhibitor_turret',
    name: 'Inhibitor Turret',
    category: 'objective',
    subType: 'inhibitor_turret',
    visual: BASE_TURRET_VISUAL,
    combat: BASE_TURRET_COMBAT,
  },

  objective_nexus_turret: {
    id: 'objective_nexus_turret',
    name: 'Nexus Turret',
    category: 'objective',
    subType: 'nexus_turret',
    visual: BASE_TURRET_VISUAL,
    combat: BASE_TURRET_COMBAT,
  },

  objective_inhibitor: {
    id: 'objective_inhibitor',
    name: 'Inhibitor',
    category: 'objective',
    subType: 'inhibitor',
    visual: {
      capsuleRadius: 100,
      capsuleHeight: 250,
      healthBarYOffset: 200,
      healthBarWidth: 200,
      healthBarHeight: 18,
    },
    combat: {
      gameplayRadius: 140,
      pathingRadius: 100,
      baseMoveSpeed: 0,
      baseAttackRange: 0,
      baseAttackSpeed: 0,
      baseProjectileSpeed: 0,
      windupDuration: 0,
      visionRadius: 1350,
    },
  },

  objective_nexus: {
    id: 'objective_nexus',
    name: 'Nexus',
    category: 'objective',
    subType: 'nexus',
    visual: {
      capsuleRadius: 345,
      capsuleHeight: 300,
      healthBarYOffset: 310,
      healthBarWidth: 250,
      healthBarHeight: 22,
    },
    combat: {
      gameplayRadius: 360,
      pathingRadius: 345,
      baseMoveSpeed: 0,
      baseAttackRange: 0,
      baseAttackSpeed: 0,
      baseProjectileSpeed: 0,
      windupDuration: 0,
      visionRadius: 1350,
    },
  },

  objective_fountain_turret: {
    id: 'objective_fountain_turret',
    name: 'Nexus Obelisk',
    category: 'objective',
    subType: 'fountain_turret',
    visual: {
      capsuleRadius: 120,
      capsuleHeight: 420,
      healthBarYOffset: 0,
      healthBarWidth: 0,
      healthBarHeight: 0,
    },
    combat: {
      gameplayRadius: 140,
      pathingRadius: 120,
      baseMoveSpeed: 0,
      baseAttackRange: 1550,
      baseAttackSpeed: 2.0,
      baseProjectileSpeed: 0,
      windupDuration: 0,
      visionRadius: 1550,
      trueSightRadius: 1550,
    },
  },

  // -------------------------------------------------------------
  // ALTARS & RELICS
  // -------------------------------------------------------------
  altar_capture_point: {
    id: 'altar_capture_point',
    name: 'Altar Capture Point',
    category: 'altar',
    visual: {
      capsuleRadius: 170,
      capsuleHeight: 12,
      healthBarYOffset: 0,
      healthBarWidth: 0,
      healthBarHeight: 0,
    },
    combat: {
      gameplayRadius: 600,
      pathingRadius: 0,
      baseMoveSpeed: 0,
      baseAttackRange: 0,
      baseAttackSpeed: 0,
      baseProjectileSpeed: 0,
      windupDuration: 0,
      visionRadius: 0,
    },
  },

  relic_shrine: {
    id: 'relic_shrine',
    name: 'Health Relic Shrine',
    category: 'relic',
    visual: {
      capsuleRadius: 140,
      capsuleHeight: 20,
      healthBarYOffset: 0,
      healthBarWidth: 0,
      healthBarHeight: 0,
    },
    combat: {
      gameplayRadius: 140,
      pathingRadius: 0,
      baseMoveSpeed: 0,
      baseAttackRange: 0,
      baseAttackSpeed: 0,
      baseProjectileSpeed: 0,
      windupDuration: 0,
      visionRadius: 0,
    },
  },
} satisfies Record<string, PureEntityDefinition>;

const DEFINITIONS_MAP: Record<string, PureEntityDefinition> = PURE_ENTITY_DEFINITIONS;

/**
 * Resolves the pure definition for any entity based on its category and subtype.
 */
export function getPureEntityDefinition(category: string, subType?: string): PureEntityDefinition {
  if (category === 'champion') {
    return PURE_ENTITY_DEFINITIONS.champion_default;
  }
  if (category === 'minion' && subType) {
    const key = `minion_${subType}`;
    return DEFINITIONS_MAP[key] ?? PURE_ENTITY_DEFINITIONS.minion_melee;
  }
  if (category === 'monster' && subType) {
    const key = `monster_${subType}`;
    return DEFINITIONS_MAP[key] ?? PURE_ENTITY_DEFINITIONS.monster_big_golem;
  }
  if (category === 'objective' && subType) {
    const key = `objective_${subType}`;
    return DEFINITIONS_MAP[key] ?? PURE_ENTITY_DEFINITIONS.objective_outer_turret;
  }
  if (category === 'altar') {
    return PURE_ENTITY_DEFINITIONS.altar_capture_point;
  }
  if (category === 'relic') {
    return PURE_ENTITY_DEFINITIONS.relic_shrine;
  }
  return PURE_ENTITY_DEFINITIONS.champion_default;
}

const WORLD_METRICS_CACHE = new Map<string, ConvertedWorldMetrics>();

/**
 * Returns converted physical world metrics in meters for an entity by type.
 */
export function getEntityWorldMetrics(category: string, subType?: string): ConvertedWorldMetrics {
  const cacheKey = subType ? `${category}:${subType}` : category;
  let cached = WORLD_METRICS_CACHE.get(cacheKey);
  if (!cached) {
    cached = convertEntityMetrics(getPureEntityDefinition(category, subType));
    WORLD_METRICS_CACHE.set(cacheKey, cached);
  }
  return cached;
}

/**
 * Returns the hitbox radius in meters for an entity by category and subtype.
 */
export function getEntityHitboxRadiusByType(category: string, subType?: string): number {
  return getEntityWorldMetrics(category, subType).hitboxRadius;
}
