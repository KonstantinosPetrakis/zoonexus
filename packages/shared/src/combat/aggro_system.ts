import { GameEntity, GameWorld } from '../ecs/types';
import { distance2D } from '../math/vector2d';
import { mobaToMeters } from '../config';
import { getEntityHitboxRadius } from './hitbox';

export interface CombatEvent {
  attackerId: number;
  victimId: number;
  timestamp: number;
}

export class RecentCombatTracker {
  private events: CombatEvent[] = [];

  public recordAttack(attackerId: number, victimId: number, timestamp: number): void {
    this.events.push({ attackerId, victimId, timestamp });
  }

  public hasAttackedRecently(
    attackerId: number,
    victimId: number,
    currentTime: number,
    windowSec = 2.5
  ): boolean {
    return this.events.some(
      (e) =>
        e.attackerId === attackerId &&
        e.victimId === victimId &&
        currentTime - e.timestamp <= windowSec
    );
  }

  public getRecentAttackersOf(
    victimId: number,
    currentTime: number,
    windowSec = 2.5
  ): number[] {
    const attackers: number[] = [];
    for (const e of this.events) {
      if (e.victimId === victimId && currentTime - e.timestamp <= windowSec) {
        if (!attackers.includes(e.attackerId)) {
          attackers.push(e.attackerId);
        }
      }
    }
    return attackers;
  }

  public isAttackingRecently(
    attackerId: number,
    currentTime: number,
    windowSec = 2.5
  ): boolean {
    return this.events.some(
      (e) => e.attackerId === attackerId && currentTime - e.timestamp <= windowSec
    );
  }

  public cleanup(currentTime: number, windowSec = 2.5): void {
    this.events = this.events.filter((e) => currentTime - e.timestamp <= windowSec);
  }

  public clear(): void {
    this.events = [];
  }
}

export const MINION_ACQUISITION_RANGE = mobaToMeters(500); // ~25 meters
export const CALL_FOR_HELP_RANGE = mobaToMeters(400);      // ~20 meters

/**
 * Checks whether an entity is currently alive, targetable, and on the opposite team.
 */
export function isEnemyTargetable(
  entity: GameEntity,
  myTeam: 'blue' | 'red' | 'neutral' | undefined,
  myLane?: 'top' | 'bot'
): boolean {
  if (!entity.position) return false;
  if (!myTeam || entity.team === myTeam || entity.team === 'neutral') return false;
  if (entity.deathState?.isDead) return false;
  if (entity.health && entity.health.current <= 0 && !entity.champion?.isPracticeDummy) return false;
  if (entity.objectiveState && (entity.objectiveState.destroyed || !entity.objectiveState.isActive || entity.objectiveState.untargetable)) {
    return false;
  }
  if (myLane && entity.objectiveState?.lane && entity.objectiveState.lane !== myLane) {
    return false;
  }
  return true;
}

/**
 * Evaluates minion target acquisition according to the strict League priority hierarchy:
 * 1. An enemy champion attacking a nearby allied champion (Call for help).
 * 2. An enemy minion/turret attacking a nearby allied champion.
 * 3. An enemy minion attacking a nearby allied minion.
 * 4. An enemy turret attacking an allied minion.
 * 5. An enemy champion attacking a nearby allied minion.
 * 6. The closest enemy minion.
 * 7. Active enemy structures (turrets, inhibitors, nexus).
 * 8. The closest enemy champion.
 */
export function evaluateMinionTarget(
  minion: GameEntity,
  world: GameWorld,
  combatTracker: RecentCombatTracker,
  currentTime: number,
  currentTargetId?: number,
  acquisitionRange?: number,
  helpRange: number = CALL_FOR_HELP_RANGE,
  canSeeTarget?: (target: GameEntity) => boolean
): GameEntity | null {
  if (!minion.position || !minion.team) return null;

  const minionPos = { x: minion.position.x, z: minion.position.z };

  const effectiveAcquisitionRange =
    acquisitionRange ??
    (minion.autoAttack?.attackRange
      ? Math.max(minion.autoAttack.attackRange, MINION_ACQUISITION_RANGE)
      : MINION_ACQUISITION_RANGE);

  // Identify nearby allied champions and allied minions (including evaluating minion itself)
  const nearbyAlliedChampions: GameEntity[] = [];
  const nearbyAlliedMinions: GameEntity[] = [];

  for (const entity of world.entities) {
    if (!entity.position || entity.team !== minion.team || entity.deathState?.isDead) {
      continue;
    }

    const dist = distance2D(minionPos, { x: entity.position.x, z: entity.position.z });
    if (dist <= helpRange) {
      if (entity.champion) {
        nearbyAlliedChampions.push(entity);
      } else if (entity.minion) {
        nearbyAlliedMinions.push(entity);
      }
    }
  }

  // Find all enemies within minion acquisition range
  interface EnemyCandidate {
    entity: GameEntity;
    dist: number;
    isChampion: boolean;
    isMinion: boolean;
    isTurret: boolean;
  }

  const enemiesInRange: EnemyCandidate[] = [];

  for (const entity of world.entities) {
    if (!isEnemyTargetable(entity, minion.team, minion.minion?.lane)) continue;
    if (canSeeTarget && !canSeeTarget(entity)) continue;

    const targetHitbox = getEntityHitboxRadius(entity);
    const dist = distance2D(minionPos, { x: entity.position!.x, z: entity.position!.z });
    // Active structures (turrets, inhibitors, nexus) have generous presence in base corridors
    const isStructure = !!entity.objectiveState;
    const acquisition = isStructure
      ? Math.max(effectiveAcquisitionRange, 16.0)
      : effectiveAcquisitionRange;

    if (dist <= acquisition + targetHitbox) {
      enemiesInRange.push({
        entity,
        dist,
        isChampion: !!entity.champion,
        isMinion: !!entity.minion,
        isTurret:
          entity.objectiveState?.type === 'outer_turret' ||
          entity.objectiveState?.type === 'inhibitor_turret' ||
          entity.objectiveState?.type === 'nexus_turret',
      });
    }
  }

  if (enemiesInRange.length === 0) return null;

  // Helper to determine the priority tier (1 to 9) of an enemy candidate
  const getCandidatePriority = (cand: EnemyCandidate): number => {
    // 1. Check if candidate is attacking a nearby allied champion
    for (const allyChamp of nearbyAlliedChampions) {
      if (
        combatTracker.hasAttackedRecently(cand.entity.id, allyChamp.id, currentTime) ||
        cand.entity.combatTarget?.targetEntityId === allyChamp.id
      ) {
        return cand.isChampion ? 1 : 2; // Tier 1: Champ on Champ, Tier 2: Minion/Turret on Champ
      }
    }

    // 2. Check if candidate is attacking an allied minion
    if (cand.isTurret) {
      // An active turret attacking or targeting ANY allied minion on our team
      const isTurretAttackingAllyMinion = world.entities.some(
        (e) =>
          e.minion &&
          e.team === minion.team &&
          !e.deathState?.isDead &&
          (cand.entity.combatTarget?.targetEntityId === e.id ||
            combatTracker.hasAttackedRecently(cand.entity.id, e.id, currentTime))
      );
      if (isTurretAttackingAllyMinion) {
        return 4; // Tier 4: Active turret attacking allied minion
      }
    } else {
      const isAttackingAllyMinion = nearbyAlliedMinions.some(
        (ally) =>
          combatTracker.hasAttackedRecently(cand.entity.id, ally.id, currentTime) ||
          cand.entity.combatTarget?.targetEntityId === ally.id
      );

      if (isAttackingAllyMinion) {
        if (cand.isMinion) return 3; // Tier 3: Minion on Minion
        if (cand.isChampion) return 5; // Tier 5: Champion on Minion
      }
    }

    // 3. Default priorities when candidate is not attacking allies
    if (cand.isMinion) return 6; // Tier 6: Closest enemy minion
    if (cand.isTurret || cand.entity.objectiveState) return 7; // Tier 7: Active enemy structures (turrets, inhibitors, nexus)
    if (cand.isChampion) return 8; // Tier 8: Closest enemy champion (idle)
    return 9; // Fallback
  };

  // Find candidate with highest priority (lowest tier number)
  let bestTier = 999;
  for (const cand of enemiesInRange) {
    const tier = getCandidatePriority(cand);
    if (tier < bestTier) {
      bestTier = tier;
    }
  }

  // Target Stickiness: If minion already has a valid target in range, maintain lock UNLESS
  // a strictly higher-priority target exists.
  // Special Structure Rule: Once locked onto a structure (turret/inhibitor/nexus),
  // stick to it until destroyed unless Tier 1 (Call for Help - enemy champ hits ally champ) triggers!
  const currentTargetIdResolved = currentTargetId ?? minion.combatTarget?.targetEntityId;
  if (currentTargetIdResolved !== undefined) {
    const existing = enemiesInRange.find((c) => c.entity.id === currentTargetIdResolved);
    if (existing) {
      if (existing.isTurret || existing.entity.objectiveState) {
        if (bestTier > 1) {
          return existing.entity;
        }
      } else {
        const existingTier = getCandidatePriority(existing);
        if (existingTier <= bestTier) {
          return existing.entity;
        }
      }
    }
  }

  // Acquire closest enemy among those sharing the best priority tier
  let bestTarget: GameEntity | null = null;
  let bestDist = Infinity;

  for (const cand of enemiesInRange) {
    if (getCandidatePriority(cand) === bestTier) {
      if (cand.dist < bestDist) {
        bestDist = cand.dist;
        bestTarget = cand.entity;
      }
    }
  }

  return bestTarget;
}

/**
 * Turret Target Selection Rules:
 * 1. Prioritize attacking minions over champions.
 * 2. If an enemy champion hits a friendly champion in turret range, switch target to that champion.
 * 3. If a turret is ALREADY attacking an enemy champion, do NOT shift targets just because another
 *    champion enters combat with a friendly champion. Maintain lock on the current champion.
 */
export function selectTurretTarget(
  turret: GameEntity,
  currentTargetId: number | undefined,
  world: GameWorld,
  combatTracker: RecentCombatTracker,
  currentTime: number,
  canSeeTarget?: (target: GameEntity) => boolean
): number | null {
  if (!turret.position || !turret.team || !turret.autoAttack) return null;

  const turretPos = { x: turret.position.x, z: turret.position.z };
  const attackRange = turret.autoAttack.attackRange;

  // 1. Validate existing target
  let currentTarget: GameEntity | null = null;
  if (currentTargetId !== undefined && currentTargetId !== null) {
    const candidate = world.entities.find((e) => e.id === currentTargetId);
    if (
      candidate &&
      !candidate.champion?.isPracticeDummy &&
      isEnemyTargetable(candidate, turret.team) &&
      (!canSeeTarget || canSeeTarget(candidate))
    ) {
      const dist = distance2D(turretPos, { x: candidate.position!.x, z: candidate.position!.z });
      const targetHitbox = getEntityHitboxRadius(candidate);
      if (dist <= attackRange + targetHitbox) {
        currentTarget = candidate;
      }
    }
  }

  // 2. Check if an enemy champion attacked a friendly champion within turret range
  let threateningEnemyChampion: GameEntity | null = null;
  for (const entity of world.entities) {
    if (
      entity.team === turret.team &&
      entity.champion &&
      !entity.deathState?.isDead &&
      entity.position
    ) {
      const distToTurret = distance2D(turretPos, { x: entity.position.x, z: entity.position.z });
      if (distToTurret <= attackRange + getEntityHitboxRadius(entity)) {
        const attackers = combatTracker.getRecentAttackersOf(entity.id, currentTime);
        for (const attackerId of attackers) {
          const attacker = world.entities.find((e) => e.id === attackerId);
          if (
            attacker &&
            attacker.champion &&
            isEnemyTargetable(attacker, turret.team) &&
            (!canSeeTarget || canSeeTarget(attacker))
          ) {
            const attackerDist = distance2D(turretPos, { x: attacker.position!.x, z: attacker.position!.z });
            if (attackerDist <= attackRange + getEntityHitboxRadius(attacker)) {
              threateningEnemyChampion = attacker;
              break;
            }
          }
        }
      }
    }
    if (threateningEnemyChampion) break;
  }

  // 3. Apply target switching logic
  if (currentTarget) {
    if (currentTarget.champion) {
      // User rule: "Turrets shouldn't shift champion targets, because a new champions enters combat
      // with a friendly champion, if someone is already the target."
      return currentTarget.id;
    }

    // Current target is a minion:
    // If an enemy champion hit a friendly champion, switch immediately to that champion!
    if (threateningEnemyChampion) {
      return threateningEnemyChampion.id;
    }

    // Otherwise stay locked onto the current minion
    return currentTarget.id;
  }

  // 4. No current target: acquire new target
  // If a threatening enemy champion exists, prioritize them!
  if (threateningEnemyChampion) {
    return threateningEnemyChampion.id;
  }

  // Find all enemies in range
  const enemyMinions: { entity: GameEntity; dist: number }[] = [];
  const enemyChampions: { entity: GameEntity; dist: number }[] = [];

  for (const entity of world.entities) {
    if (entity.champion?.isPracticeDummy) continue;
    if (!isEnemyTargetable(entity, turret.team)) continue;
    if (canSeeTarget && !canSeeTarget(entity)) continue;

    const dist = distance2D(turretPos, { x: entity.position!.x, z: entity.position!.z });
    const targetHitbox = getEntityHitboxRadius(entity);
    if (dist <= attackRange + targetHitbox) {
      if (entity.minion) {
        enemyMinions.push({ entity, dist });
      } else if (entity.champion) {
        enemyChampions.push({ entity, dist });
      }
    }
  }

  // User rule: "Turrets should prioritize attacking minions over champions"
  // LoL minion priority: Siege (Cannon) -> Melee -> Caster (Ranged), then closest
  if (enemyMinions.length > 0) {
    const minionPriority: Record<'siege' | 'melee' | 'ranged', number> = {
      siege: 0,
      melee: 1,
      ranged: 2,
    };
    enemyMinions.sort((a, b) => {
      const pa = minionPriority[a.entity.minion!.type];
      const pb = minionPriority[b.entity.minion!.type];
      return pa !== pb ? pa - pb : a.dist - b.dist;
    });
    return enemyMinions[0]!.entity.id;
  }

  if (enemyChampions.length > 0) {
    enemyChampions.sort((a, b) => a.dist - b.dist);
    return enemyChampions[0]!.entity.id;
  }

  return null;
}
