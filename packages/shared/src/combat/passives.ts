import { GameEntity, GameWorld } from '../ecs/types';
import { EntityStats, DamageInstance } from './types';
import { distance2D } from '../math/vector2d';
import { mobaToMeters } from '../config';

export interface PassiveDefinition {
  id: string;
  name: string;
  description: string;
  modifyStats?: (entity: GameEntity, world: GameWorld, currentStats: EntityStats) => Partial<EntityStats>;
  onTick?: (entity: GameEntity, world: GameWorld, dt: number) => void;
  onDamageDealt?: (source: GameEntity, target: GameEntity, damage: DamageInstance, world: GameWorld) => void;
  onDamageReceived?: (target: GameEntity, source: GameEntity, damage: DamageInstance, world: GameWorld) => void;
}

export const PASSIVE_REGISTRY: Map<string, PassiveDefinition> = new Map();

export function registerPassive(def: PassiveDefinition): void {
  PASSIVE_REGISTRY.set(def.id, def);
}

export function getPassive(id: string): PassiveDefinition | undefined {
  return PASSIVE_REGISTRY.get(id);
}

/**
 * Standard proximity range for turret minion vulnerability (~800 MOBA units = 40m)
 */
export const TURRET_MINION_PROXIMITY_RANGE = mobaToMeters(800);

/**
 * Checks whether an enemy minion is within proximity of the given entity.
 */
export function hasNearbyEnemyMinions(
  entity: GameEntity,
  world: GameWorld,
  range: number = TURRET_MINION_PROXIMITY_RANGE
): boolean {
  if (!entity.position) return false;

  for (const other of world.entities) {
    if (
      other.minion &&
      other.team !== entity.team &&
      !other.deathState?.isDead &&
      other.position
    ) {
      const dist = distance2D(
        { x: entity.position.x, z: entity.position.z },
        { x: other.position.x, z: other.position.z }
      );
      if (dist <= range) {
        return true;
      }
    }
  }

  return false;
}

export const TURRET_MINION_VULNERABILITY_ID = 'turret_minion_vulnerability';

/**
 * Turret Backdoor Protection / Minion Vulnerability Passive:
 * When no enemy minions are nearby, turrets possess reinforced armor (+60 Armor & Magic Resist).
 * When enemy minions are within 40m, their armor drops back to standard vulnerability, taking more damage.
 */
export const TurretMinionVulnerabilityPassive: PassiveDefinition = {
  id: TURRET_MINION_VULNERABILITY_ID,
  name: 'Reinforced Armor & Minion Vulnerability',
  description: 'Turret takes normal damage when enemy minions are nearby. Without minions, gains +60 Armor and Magic Resist.',
  modifyStats: (entity: GameEntity, world: GameWorld, currentStats: EntityStats): Partial<EntityStats> => {
    const minionPresent = hasNearbyEnemyMinions(entity, world, TURRET_MINION_PROXIMITY_RANGE);
    if (!minionPresent) {
      return {
        armor: currentStats.armor + 60,
        magicResist: currentStats.magicResist + 60,
      };
    }
    return {};
  },
};

// Register default turret passive
registerPassive(TurretMinionVulnerabilityPassive);

/**
 * Computes the effective stats of an entity after running all attached passives.
 */
export function computeEffectiveStats(entity: GameEntity, world: GameWorld): EntityStats {
  const base: EntityStats = {
    attackDamage: entity.stats?.attackDamage ?? 0,
    abilityPower: entity.stats?.abilityPower ?? 0,
    armor: entity.stats?.armor ?? 0,
    magicResist: entity.stats?.magicResist ?? 0,
    moveSpeed: entity.stats?.moveSpeed ?? 0,
  };

  if (!entity.passives || entity.passives.length === 0) {
    entity.effectiveStats = base;
    return base;
  }

  let effective: EntityStats = { ...base };

  for (const passiveId of entity.passives) {
    const passive = getPassive(passiveId);
    if (passive?.modifyStats) {
      const delta = passive.modifyStats(entity, world, effective);
      effective = {
        ...effective,
        ...delta,
      };
    }
  }

  entity.effectiveStats = effective;
  return effective;
}
