import { MOBA_UNIT_SCALE } from '../config';

export type EntityCategory = 'champion' | 'minion' | 'monster' | 'objective' | 'altar' | 'relic';

export interface EntityVisualDefinition {
  capsuleRadius: number;       // in MOBA units
  capsuleHeight: number;       // in MOBA units
  healthBarYOffset: number;    // in MOBA units above origin
  healthBarWidth: number;      // in MOBA units
  healthBarHeight: number;     // in MOBA units
}

export interface EntityCombatMetrics {
  gameplayRadius: number;      // Collision & targeting hitbox in MOBA units
  pathingRadius: number;       // NavGrid / pathfinding radius in MOBA units
  baseMoveSpeed: number;       // MOBA units / sec
  baseAttackRange: number;     // MOBA units
  baseAttackSpeed: number;     // attacks / sec
  baseProjectileSpeed: number; // MOBA units / sec (0 for melee)
  windupDuration: number;      // seconds delay before missile / damage launch
  visionRadius: number;        // Normal team vision radius in MOBA units
  trueSightRadius?: number;    // True sight radius in MOBA units (pierces brush stealth)
}

export interface PureEntityDefinition {
  id: string;
  name: string;
  category: EntityCategory;
  subType?: string;
  visual: EntityVisualDefinition;
  combat: EntityCombatMetrics;
}

export interface ConvertedWorldMetrics {
  hitboxRadius: number;        // in meters
  pathingRadius: number;       // in meters
  moveSpeed: number;           // meters / sec
  attackRange: number;         // meters
  projectileSpeed: number;     // meters / sec
  visualRadius: number;        // meters
  visualHeight: number;        // meters
  healthBarYOffset: number;    // meters
  healthBarWidth: number;      // meters
  healthBarHeight: number;     // meters
  visionRadius: number;        // in meters
  trueSightRadius: number;     // in meters
}

/**
 * Deterministically converts a pure entity definition's canonical MOBA units
 * into physical 3D world meters according to the current MOBA_UNIT_SCALE.
 */
export function convertEntityMetrics(
  def: PureEntityDefinition,
  scale: number = MOBA_UNIT_SCALE
): ConvertedWorldMetrics {
  return {
    hitboxRadius: def.combat.gameplayRadius * scale,
    pathingRadius: def.combat.pathingRadius * scale,
    moveSpeed: def.combat.baseMoveSpeed * scale,
    attackRange: def.combat.baseAttackRange * scale,
    projectileSpeed: def.combat.baseProjectileSpeed * scale,
    visualRadius: def.visual.capsuleRadius * scale,
    visualHeight: def.visual.capsuleHeight * scale,
    healthBarYOffset: def.visual.healthBarYOffset * scale,
    healthBarWidth: def.visual.healthBarWidth * scale,
    healthBarHeight: def.visual.healthBarHeight * scale,
    visionRadius: def.combat.visionRadius * scale,
    trueSightRadius: (def.combat.trueSightRadius ?? 0) * scale,
  };
}
