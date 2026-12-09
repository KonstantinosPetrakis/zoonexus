import { GameEntity } from '../ecs/types';
import { getPureEntityDefinition, convertEntityMetrics, ConvertedWorldMetrics } from '../entities';

/**
 * Returns converted physical world metrics in meters for an active GameEntity.
 * Deterministically derived from the unified PureEntityDefinition and current MOBA_UNIT_SCALE.
 */
export function getEntityMetricsForEntity(entity: GameEntity): ConvertedWorldMetrics {
  if (entity.objectiveState) {
    const def = getPureEntityDefinition('objective', entity.objectiveState.type);
    return convertEntityMetrics(def);
  }
  if (entity.champion) {
    const def = getPureEntityDefinition('champion');
    return convertEntityMetrics(def);
  }
  if (entity.monster) {
    const def = getPureEntityDefinition('monster', entity.monster.monsterType);
    return convertEntityMetrics(def);
  }
  if (entity.minion) {
    const def = getPureEntityDefinition('minion', entity.minion.type);
    return convertEntityMetrics(def);
  }
  if (entity.altarState) {
    const def = getPureEntityDefinition('altar');
    return convertEntityMetrics(def);
  }
  if (entity.relicState) {
    const def = getPureEntityDefinition('relic');
    return convertEntityMetrics(def);
  }
  return convertEntityMetrics(getPureEntityDefinition('champion'));
}

/**
 * Returns the physical hitbox / collision radius in meters for target acquisition and range checks.
 */
export function getEntityHitboxRadius(entity: GameEntity): number {
  return getEntityMetricsForEntity(entity).hitboxRadius;
}

/**
 * Returns the vertical center offset in meters for target alignment and projectile impacts.
 */
export function getEntityCenterYOffset(entity: GameEntity): number {
  return getEntityMetricsForEntity(entity).visualHeight * 0.5;
}

/**
 * Returns the vertical launch offset in meters for ranged projectiles.
 * Objectives fire from their upper battery (65% height), while units launch from chest level (55% height).
 */
export function getEntityLaunchYOffset(entity: GameEntity): number {
  const metrics = getEntityMetricsForEntity(entity);
  return entity.objectiveState ? metrics.visualHeight * 0.65 : metrics.visualHeight * 0.55;
}
