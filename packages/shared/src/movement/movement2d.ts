import { Vector2D, distance2D } from '../math/vector2d';
import { MapDefinition, isBlockingObjective, getLandmarkCollisionRadius } from '../map/types';
import { getEntityWorldMetrics } from '../entities';
import { CrowdControlComponent, GameEntity } from '../ecs/types';
import { getEntityMetricsForEntity } from '../combat/hitbox';
import { computeElevation } from '../map/elevation';
import {
  Circle,
  checkCirclePolygonCollision,
  checkCircleCircleCollision,
  isPointInPolygon2D,
} from '../math/collision2d';

export interface MovementStepResult {
  nextPos: Vector2D;
  arrived: boolean;
  facingAngleRad: number;
}

export function checkMapCollision(circle: Circle, map: MapDefinition): boolean {
  for (const obs of map.staticObstacles) {
    if (checkCirclePolygonCollision(circle, obs)) {
      return true;
    }
  }

  if (map.landmarks) {
    for (const landmark of map.landmarks) {
      if (!isBlockingObjective(landmark)) continue;
      const targetRadius = getLandmarkCollisionRadius(landmark);
      if (checkCircleCircleCollision(circle, { center: landmark.position, radius: targetRadius })) {
        return true;
      }
    }
  }

  return false;
}

export function stepTowards(
  current: Vector2D,
  target: Vector2D,
  speed: number,
  dt: number
): MovementStepResult {
  const dist = distance2D(current, target);
  const step = speed * dt;

  if (dist <= step || dist === 0) {
    return {
      nextPos: { x: target.x, z: target.z },
      arrived: true,
      facingAngleRad: 0,
    };
  }

  const dx = (target.x - current.x) / dist;
  const dz = (target.z - current.z) / dist;

  return {
    nextPos: {
      x: current.x + dx * step,
      z: current.z + dz * step,
    },
    arrived: false,
    facingAngleRad: Math.atan2(dx, dz),
  };
}

interface Contact {
  normal: Vector2D;
  depth: number;
}

function findContact(pos: Vector2D, radius: number, map: MapDefinition): Contact | null {
  let worstDepth = 0;
  let contactNormal: Vector2D | null = null;

  // 1. Static polygon obstacles
  for (const poly of map.staticObstacles) {
    if (poly.length < 3) continue;
    const inside = isPointInPolygon2D(pos, poly);
    const n = poly.length;

    if (inside) {
      let minEdgeDist = Infinity;
      let closestQ: Vector2D | null = null;
      let closestEdge: { abX: number; abZ: number; edgeLen: number } | null = null;

      for (let i = 0; i < n; i++) {
        const a = poly[i]!;
        const b = poly[(i + 1) % n]!;
        const abX = b.x - a.x;
        const abZ = b.z - a.z;
        const lenSq = abX * abX + abZ * abZ;
        if (lenSq === 0) continue;

        const t = Math.max(0, Math.min(1, ((pos.x - a.x) * abX + (pos.z - a.z) * abZ) / lenSq));
        const qX = a.x + t * abX;
        const qZ = a.z + t * abZ;
        const dist = Math.hypot(pos.x - qX, pos.z - qZ);

        if (dist < minEdgeDist) {
          minEdgeDist = dist;
          closestQ = { x: qX, z: qZ };
          closestEdge = { abX, abZ, edgeLen: Math.sqrt(lenSq) };
        }
      }

      if (closestQ && closestEdge) {
        const depth = minEdgeDist + radius;
        if (depth > worstDepth) {
          let nx: number;
          let nz: number;
          if (minEdgeDist > 1e-6) {
            nx = (closestQ.x - pos.x) / minEdgeDist;
            nz = (closestQ.z - pos.z) / minEdgeDist;
          } else {
            nx = -closestEdge.abZ / closestEdge.edgeLen;
            nz = closestEdge.abX / closestEdge.edgeLen;
            if (isPointInPolygon2D({ x: pos.x + nx * 0.05, z: pos.z + nz * 0.05 }, poly, 0)) {
              nx = -nx;
              nz = -nz;
            }
          }
          worstDepth = depth;
          contactNormal = { x: nx, z: nz };
        }
      }
      continue;
    }

    for (let i = 0; i < n; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % n]!;
      const abX = b.x - a.x;
      const abZ = b.z - a.z;
      const lenSq = abX * abX + abZ * abZ;
      if (lenSq === 0) continue;

      const apX = pos.x - a.x;
      const apZ = pos.z - a.z;
      const t = Math.max(0, Math.min(1, (apX * abX + apZ * abZ) / lenSq));
      const qX = a.x + t * abX;
      const qZ = a.z + t * abZ;

      const diffX = pos.x - qX;
      const diffZ = pos.z - qZ;
      const dist = Math.hypot(diffX, diffZ);

      if (dist < radius) {
        const depth = radius - dist;
        if (depth > worstDepth && dist > 1e-6) {
          worstDepth = depth;
          contactNormal = { x: diffX / dist, z: diffZ / dist };
        }
      }
    }
  }

  // 2. Circular blocking landmarks
  if (map.landmarks) {
    for (const lm of map.landmarks) {
      if (!isBlockingObjective(lm)) continue;
      const lmRadius = getLandmarkCollisionRadius(lm);
      const totalR = radius + lmRadius;
      const diffX = pos.x - lm.position.x;
      const diffZ = pos.z - lm.position.z;
      const dist = Math.hypot(diffX, diffZ);
      if (dist < totalR) {
        const depth = totalR - dist;
        if (depth > worstDepth && dist > 1e-6) {
          worstDepth = depth;
          contactNormal = { x: diffX / dist, z: diffZ / dist };
        }
      }
    }
  }

  return contactNormal && worstDepth > 0 ? { normal: contactNormal, depth: worstDepth } : null;
}

export function resolveMovementCollision(
  current: Vector2D,
  desired: Vector2D,
  radius: number,
  map: MapDefinition
): Vector2D {
  const clampedX = Math.max(map.bounds.min.x + radius, Math.min(map.bounds.max.x - radius, desired.x));
  const clampedZ = Math.max(map.bounds.min.z + radius, Math.min(map.bounds.max.z - radius, desired.z));
  const target = { x: clampedX, z: clampedZ };

  const dist = distance2D(current, target);
  if (dist === 0) return current;

  const maxSubStep = Math.max(0.1, radius * 0.4);
  const numSteps = Math.ceil(dist / maxSubStep);
  const stepX = (target.x - current.x) / numSteps;
  const stepZ = (target.z - current.z) / numSteps;

  let pos = { x: current.x, z: current.z };

  for (let s = 0; s < numSteps; s++) {
    const next = { x: pos.x + stepX, z: pos.z + stepZ };
    const contact = findContact(next, radius, map);
    if (contact) {
      // Remove velocity into obstacle to slide along surface
      const dot = stepX * contact.normal.x + stepZ * contact.normal.z;
      if (dot < 0) {
        const slideX = stepX - dot * contact.normal.x;
        const slideZ = stepZ - dot * contact.normal.z;
        const slideNext = { x: pos.x + slideX, z: pos.z + slideZ };
        if (!findContact(slideNext, radius, map)) {
          pos = slideNext;
          continue;
        }
      }
      // Pushed out to contact boundary
      pos = {
        x: next.x + contact.normal.x * contact.depth,
        z: next.z + contact.normal.z * contact.depth,
      };
      break;
    }
    pos = next;
  }

  return {
    x: Math.max(map.bounds.min.x + radius, Math.min(map.bounds.max.x - radius, pos.x)),
    z: Math.max(map.bounds.min.z + radius, Math.min(map.bounds.max.z - radius, pos.z)),
  };
}

export function stepTowardsWithCollisions(
  current: Vector2D,
  target: Vector2D,
  speed: number,
  dt: number,
  radius: number,
  map: MapDefinition
): MovementStepResult {
  const clampedTarget: Vector2D = {
    x: Math.max(map.bounds.min.x + radius, Math.min(map.bounds.max.x - radius, target.x)),
    z: Math.max(map.bounds.min.z + radius, Math.min(map.bounds.max.z - radius, target.z)),
  };

  const basic = stepTowards(current, clampedTarget, speed, dt);
  const resolved = resolveMovementCollision(current, basic.nextPos, radius, map);
  const movedDist = distance2D(current, resolved);

  return {
    nextPos: resolved,
    arrived: basic.arrived || movedDist < 1e-4,
    facingAngleRad: basic.facingAngleRad,
  };
}

export const DEFAULT_MINION_SEPARATION_RADIUS = getEntityWorldMetrics('minion', 'melee').pathingRadius;

/**
 * Resolves mutual body collisions between minions to prevent stacking and overlap.
 * Uses circle-circle relaxation so minions maintain their physical footprint.
 */
export function resolveMinionSeparation(
  entities: Array<{
    id: number;
    position?: Vector2D;
    team?: string;
    deathState?: GameEntity['deathState'];
    health?: GameEntity['health'];
    objectiveState?: GameEntity['objectiveState'];
    champion?: GameEntity['champion'];
  }>,
  radius = DEFAULT_MINION_SEPARATION_RADIUS,
  iterations = 2,
  map?: MapDefinition
): void {
  const minDist = radius * 2;
  const minDistSq = minDist * minDist;

  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < entities.length; i++) {
      const a = entities[i]!;
      if (!a.position || isEntityDead(a)) continue;

      for (let j = i + 1; j < entities.length; j++) {
        const b = entities[j]!;
        if (!b.position || isEntityDead(b)) continue;

        // Minions collide regardless of team (League 100% clash spacing)

        const dx = a.position.x - b.position.x;
        const dz = a.position.z - b.position.z;
        const distSq = dx * dx + dz * dz;

        if (distSq < minDistSq) {
          const dist = Math.sqrt(distSq);
          let nx = 1;
          let nz = 0;
          let overlap = minDist;

          if (dist > 1e-4) {
            nx = dx / dist;
            nz = dz / dist;
            overlap = minDist - dist;
          } else {
            // Deterministic tie-break by IDs if minions are in the exact same spot
            const angle = ((a.id * 37 + b.id * 17) % 360) * (Math.PI / 180);
            nx = Math.cos(angle);
            nz = Math.sin(angle);
          }

          const push = overlap * 0.5;
          a.position.x += nx * push;
          a.position.z += nz * push;
          b.position.x -= nx * push;
          b.position.z -= nz * push;

          if (map) {
            a.position.x = Math.max(map.bounds.min.x + radius, Math.min(map.bounds.max.x - radius, a.position.x));
            a.position.z = Math.max(map.bounds.min.z + radius, Math.min(map.bounds.max.z - radius, a.position.z));
            b.position.x = Math.max(map.bounds.min.x + radius, Math.min(map.bounds.max.x - radius, b.position.x));
            b.position.z = Math.max(map.bounds.min.z + radius, Math.min(map.bounds.max.z - radius, b.position.z));
          }
        }
      }
    }
  }
}

export function isEntityGhosted(entity: GameEntity, now = Date.now()): boolean {
  if (entity.isGhosted) return true;
  if (entity.passives?.includes('ghosted')) return true;
  if (
    entity.buffs?.some(
      (b) =>
        (b.id === 'ghosted' || b.id === 'ghost') &&
        (b.remainingDuration !== undefined ? b.remainingDuration > 0 : b.expiresAt > now)
    )
  ) {
    return true;
  }
  return false;
}

export function isEntityDead(
  entity: Pick<GameEntity, 'deathState' | 'objectiveState' | 'health' | 'champion'>
): boolean {
  if (entity.deathState?.isDead) return true;
  if (entity.objectiveState?.destroyed) return true;
  if (entity.health && entity.health.current <= 0 && !entity.champion?.isPracticeDummy) return true;
  return false;
}

export function isEntityImmobile(entity: GameEntity): boolean {
  if (entity.objectiveState) return true;
  if (entity.altarState || entity.relicState) return true;
  if (entity.champion?.isPracticeDummy) return true;
  if (entity.monster?.monsterType === 'vilemaw' || entity.monster?.isEpicBoss) return true;
  if (entity.stats && entity.stats.moveSpeed <= 0) return true;
  return false;
}

export function isEntityRooted(entity: GameEntity): boolean {
  return entity.crowdControl?.type === 'root' && (entity.crowdControl.remainingDuration ?? 0) > 0;
}

export function isEntityHardCCd(entity: GameEntity): boolean {
  if (entity.pullState) return true;
  const cc = entity.crowdControl;
  if (!cc) return false;
  if (cc.remainingDuration !== undefined && cc.remainingDuration <= 0) return false;
  return cc.type === 'charm' || cc.type === 'stun';
}

export function canEntityMove(entity: GameEntity): boolean {
  if (isEntityDead(entity)) return false;
  if (isEntityImmobile(entity)) return false;
  return true;
}

/**
 * Clears all active crowd control, dashes, casts, channels, pulls, and movement targets when an entity dies.
 */
export function clearEntityMovementAndCC(entity: GameEntity): void {
  entity.crowdControl = undefined;
  entity.dashState = undefined;
  entity.pullState = undefined;
  entity.channelState = undefined;
  entity.activeCastState = undefined;
  entity.recallState = undefined;
  entity.combatTarget = undefined;
  entity.pathNav = undefined;
  if (entity.velocity) {
    entity.velocity.vx = 0;
    entity.velocity.vz = 0;
  }
  if (entity.autoAttack) {
    entity.autoAttack.windupRemaining = undefined;
  }
}

/**
 * Moves an entity to a target 2D ground coordinate if and only if it is alive and mobile.
 * Returns false without modifying position if the entity is dead or immobile.
 */
export function moveEntityTo(
  entity: GameEntity,
  nextPos: Vector2D,
  map?: MapDefinition
): boolean {
  if (!entity.position || !canEntityMove(entity)) return false;
  entity.position.x = nextPos.x;
  entity.position.z = nextPos.z;
  if (map) {
    entity.position.yVisual = computeElevation(nextPos.x, nextPos.z, map);
  }
  return true;
}

/**
 * Displaces an entity by a 2D delta (e.g. charm walk, dash step, knockback, push)
 * if and only if it is alive and mobile.
 */
export function displaceEntityBy(
  entity: GameEntity,
  dx: number,
  dz: number,
  map?: MapDefinition
): boolean {
  if (!entity.position || !canEntityMove(entity)) return false;
  return moveEntityTo(
    entity,
    { x: entity.position.x + dx, z: entity.position.z + dz },
    map
  );
}

const CC_PRIORITY: Readonly<Record<CrowdControlComponent['type'], number>> = {
  slow: 0,
  silence: 1,
  root: 2,
  charm: 3,
  stun: 3,
};

/**
 * Applies crowd control to a target entity, rejecting dead entities, structures,
 * landmarks, CC-immune epic bosses, and preventing weaker CC (e.g. slow) from overwriting hard CC (e.g. root/charm).
 */
export function applyCrowdControl(
  target: GameEntity,
  cc: CrowdControlComponent
): boolean {
  if (isEntityDead(target)) return false;
  if (target.objectiveState || target.altarState || target.relicState) return false;
  if (target.monster?.isEpicBoss) return false;
  const existing = target.crowdControl;
  if (
    existing &&
    (existing.remainingDuration === undefined || existing.remainingDuration > 0) &&
    CC_PRIORITY[cc.type] < CC_PRIORITY[existing.type]
  ) {
    return false;
  }
  target.crowdControl = cc;
  return true;
}

export interface WorldCollisionOptions {
  iterations?: number;
}

/**
 * Authoritative multi-entity collision resolver matching League of Legends 100%:
 * - Champions, minions, and monsters collide using their canonical pathing radius.
 * - Dynamic units mutually separate 50/50 so neither unit pushes another aside ("creep block").
 * - Immobile entities (turrets, Vilemaw, structures) displace colliding dynamic units 100%.
 * - Ghosted entities bypass unit collision.
 * - Dead / inactive entities do not collide.
 * - All resulting positions are clamped within map boundaries, static obstacles, and updated elevation.
 */
export function resolveWorldEntityCollisions(
  entities: Iterable<GameEntity> | GameEntity[],
  map?: MapDefinition,
  options?: WorldCollisionOptions
): void {
  const iterations = options?.iterations ?? 2;
  const now = Date.now();

  interface CollidableUnit {
    entity: GameEntity;
    pos: { x: number; z: number; yVisual?: number };
    radius: number;
    isImmobile: boolean;
  }

  const units: CollidableUnit[] = [];

  for (const entity of entities) {
    if (!entity.position) continue;
    if (isEntityDead(entity)) continue;
    if (entity.objectiveState?.destroyed) continue;
    if (entity.projectile || entity.groundAoE) continue;
    if (!entity.champion && !entity.minion && !entity.monster && !entity.objectiveState) continue;
    if (entity.dashState) continue;
    if (isEntityGhosted(entity, now)) continue;

    const metrics = getEntityMetricsForEntity(entity);
    const radius = metrics.pathingRadius;
    if (radius <= 0) continue;

    const isImmobile = isEntityImmobile(entity);
    units.push({
      entity,
      pos: entity.position,
      radius,
      isImmobile,
    });
  }

  if (units.length < 2) return;

  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < units.length; i++) {
      const a = units[i]!;

      for (let j = i + 1; j < units.length; j++) {
        const b = units[j]!;

        // Two immobile objects do not displace each other
        if (a.isImmobile && b.isImmobile) continue;

        const minDist = a.radius + b.radius;
        const minDistSq = minDist * minDist;

        const dx = a.pos.x - b.pos.x;
        const dz = a.pos.z - b.pos.z;
        const distSq = dx * dx + dz * dz;

        if (distSq < minDistSq) {
          const dist = Math.sqrt(distSq);
          let nx = 1;
          let nz = 0;
          let overlap = minDist;

          if (dist > 1e-4) {
            nx = dx / dist;
            nz = dz / dist;
            overlap = minDist - dist;
          } else {
            // Deterministic tie-break by IDs if entities are in the exact same spot
            const angle = ((a.entity.id * 37 + b.entity.id * 17) % 360) * (Math.PI / 180);
            nx = Math.cos(angle);
            nz = Math.sin(angle);
          }

          if (a.isImmobile) {
            // b receives 100% of displacement
            b.pos.x -= nx * overlap;
            b.pos.z -= nz * overlap;
          } else if (b.isImmobile) {
            // a receives 100% of displacement
            a.pos.x += nx * overlap;
            a.pos.z += nz * overlap;
          } else {
            // Dynamic vs Dynamic: 50/50 equal mutual push (League 100% creep block)
            const push = overlap * 0.5;
            a.pos.x += nx * push;
            a.pos.z += nz * push;
            b.pos.x -= nx * push;
            b.pos.z -= nz * push;
          }
        }
      }
    }

    if (map) {
      for (const unit of units) {
        if (unit.isImmobile) continue;

        // Clamp to map outer boundaries
        unit.pos.x = Math.max(map.bounds.min.x + unit.radius, Math.min(map.bounds.max.x - unit.radius, unit.pos.x));
        unit.pos.z = Math.max(map.bounds.min.z + unit.radius, Math.min(map.bounds.max.z - unit.radius, unit.pos.z));

        // Push outside static obstacle polygons
        const contact = findContact(unit.pos, unit.radius, map);
        if (contact) {
          unit.pos.x += contact.normal.x * contact.depth;
          unit.pos.z += contact.normal.z * contact.depth;
        }

        // Update elevation
        unit.pos.yVisual = computeElevation(unit.pos.x, unit.pos.z, map);
      }
    }
  }
}

