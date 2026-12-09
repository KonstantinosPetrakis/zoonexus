import {
  AStarPathfinder,
  CALL_FOR_HELP_RANGE,
  distance2D,
  evaluateMinionTarget,
  findNearestPolylineSegment,
  GameEntity,
  GameWorld,
  getEntityHitboxRadius,
  getEntityWorldMetrics,
  getLanePath,
  getNearestForwardWaypointIndex,
  getPureEntityDefinition,
  isEntityDead,
  isEntityRooted,
  isPlayableTeam,
  MapDefinition,
  mobaToMeters,
  moveEntityTo,
  RecentCombatTracker,
  stepPath,
} from '@zoonexus/shared';
import { stepAttackWindup } from '../combat/combat_helpers';

const MAX_LANE_LEASH = 10.0; // Max distance minion can stray from lane polyline
const LEASH_RECOVERY_DIST = 3.5; // Distance to lane at which leash recovery completes

export class MinionCombatController {
  public step(
    world: GameWorld,
    pathfinder: AStarPathfinder | null,
    map: MapDefinition,
    simDt: number,
    gameTimeSeconds: number,
    combatTracker: RecentCombatTracker,
    nextEntityId: () => number,
    onEntityDeath: (target: GameEntity, killer?: GameEntity) => void,
    onMeleeHit?: (attacker: GameEntity, target: GameEntity) => void,
    canSeeTarget?: (viewerTeam: 'blue' | 'red', target: GameEntity) => boolean,
    onAttackExecuted?: (attacker: GameEntity, target: GameEntity) => void,
    onPostDamage?: (
      target: GameEntity,
      source: GameEntity | undefined,
      damageType: 'magic' | 'physical' | 'true',
      isAutoAttack: boolean,
      finalDamage: number
    ) => void,
    onAttackWindupStart?: (
      attacker: GameEntity,
      target: GameEntity,
      windupSec: number,
      cyclePeriodSec: number
    ) => void
  ): void {
    const minions = world.entities.filter(
      (e: GameEntity) => !!e.minion && !isEntityDead(e)
    );

    for (const minion of minions) {
      if (!minion.position || !minion.minion || !minion.autoAttack) continue;

      // Charmed, stunned, or pulled minions are pacified and cannot attack or advance lane path
      if (
        minion.crowdControl?.type === 'charm' ||
        minion.crowdControl?.type === 'stun' ||
        minion.pullState
      ) {
        minion.combatTarget = undefined;
        if (minion.autoAttack) {
          minion.autoAttack.windupRemaining = undefined;
        }
        continue;
      }

      const rooted = isEntityRooted(minion);

      if (minion.autoAttack.cooldownRemaining > 0) {
        minion.autoAttack.cooldownRemaining -= simDt;
      }

      if (!isPlayableTeam(minion.team)) continue;
      const lanePath = getLanePath(minion.minion.lane, minion.team);
      const minionPos = { x: minion.position.x, z: minion.position.z };
      const { distance: distFromLane } = findNearestPolylineSegment(minionPos, lanePath);

      // Check leash recovery first if returning to lane
      if (minion.minion.isLeashing && distFromLane <= LEASH_RECOVERY_DIST) {
        minion.minion.isLeashing = false;
      }

      // 1. Evaluate target if not leashing back to lane
      let target: GameEntity | null = null;
      if (!minion.minion.isLeashing) {
        const viewerTeam = minion.team === 'blue' || minion.team === 'red' ? minion.team : null;
        target = evaluateMinionTarget(
          minion,
          world,
          combatTracker,
          gameTimeSeconds,
          minion.combatTarget?.targetEntityId,
          undefined,
          CALL_FOR_HELP_RANGE,
          canSeeTarget && viewerTeam ? (tgt) => canSeeTarget(viewerTeam, tgt) : undefined
        );

        // Don't chase mobile units (champions/minions) that are excessively far from our lane.
        // Stationary map objectives (turrets, inhibitors, nexus) must never be discarded!
        if (target && target.position && !target.objectiveState) {
          const targetLaneDist = findNearestPolylineSegment(
            { x: target.position.x, z: target.position.z },
            lanePath
          ).distance;
          if (targetLaneDist > MAX_LANE_LEASH) {
            target = null;
          }
        }
      }

      // Check leash status: never leash away while targeting or attacking an active objective
      const isTargetingObjective = !!target?.objectiveState;
      if (distFromLane > MAX_LANE_LEASH && !isTargetingObjective) {
        minion.minion.isLeashing = true;
        target = null;
        minion.combatTarget = undefined;
        minion.autoAttack.windupRemaining = undefined;
      }

      if (target && target.position) {
        minion.combatTarget = { targetEntityId: target.id };
        minion.pathNav = undefined;
        const dist = distance2D(
          minionPos,
          { x: target.position.x, z: target.position.z }
        );
        const targetHitbox = getEntityHitboxRadius(target);
        const attackRange = minion.autoAttack.attackRange + targetHitbox;

        if (dist <= attackRange) {
          stepAttackWindup({
            attacker: minion,
            target,
            simDt,
            gameTimeSeconds,
            nextEntityId,
            world,
            combatTracker,
            fallbackWindupDuration: getPureEntityDefinition('minion', minion.minion.type).combat.windupDuration,
            onAttackWindupStart,
            onMeleeHit: (tgt, result, att) => {
              onMeleeHit?.(att, tgt);
              if (result.isDead) {
                onEntityDeath(tgt, minion);
              }
            },
            onAttackExecuted,
            onPostDamage: (tgt, src, dmg, res) => {
              if (res.finalDamage > 0 && tgt.champion) {
                onPostDamage?.(tgt, src, dmg.type, Boolean(dmg.isAutoAttack), res.finalDamage);
              }
            },
          });
        } else if (!rooted) {
          // Chase target towards its position
          minion.autoAttack.windupRemaining = undefined;
          const speed = minion.stats?.moveSpeed
            ? mobaToMeters(minion.stats.moveSpeed)
            : getEntityWorldMetrics('minion', minion.minion.type).moveSpeed;
          const step = stepPath(
            minionPos,
            [{ x: target.position.x, z: target.position.z }],
            speed,
            simDt,
            0.5,
            map
          );
          moveEntityTo(minion, step.nextPos, map);
        } else {
          minion.autoAttack.windupRemaining = undefined;
        }
      } else if (!rooted) {
        // 2. No target (or leashing back): march along or return to lane polyline
        minion.combatTarget = undefined;
        minion.autoAttack.windupRemaining = undefined;

        // Ensure pathNav waypoints are set
        if (!minion.pathNav || minion.pathNav.waypoints.length === 0) {
          const nearestForwardIdx = getNearestForwardWaypointIndex(
            minionPos,
            lanePath
          );
          const targetWaypoint = lanePath[nearestForwardIdx]!;
          const defaultSpeed = getEntityWorldMetrics('minion', minion.minion.type).moveSpeed;
          const marchSpeed = minion.stats?.moveSpeed ? mobaToMeters(minion.stats.moveSpeed) : defaultSpeed;

          // If off-path, use the exact same A* pathfinder champions use to return
          if (pathfinder && (distFromLane > 1.0 || distance2D(minionPos, targetWaypoint) > 1.5)) {
            const aStarReturn = pathfinder.findPath(minionPos, targetWaypoint);
            minion.pathNav = {
              waypoints: [...aStarReturn, ...lanePath.slice(nearestForwardIdx + 1)],
              speed: marchSpeed,
            };
          } else {
            minion.pathNav = {
              waypoints: lanePath.slice(nearestForwardIdx),
              speed: marchSpeed,
            };
          }
        }

        if (minion.pathNav.waypoints.length > 0) {
          const step = stepPath(
            minionPos,
            minion.pathNav.waypoints,
            minion.pathNav.speed,
            simDt,
            0.5,
            map
          );
          moveEntityTo(minion, step.nextPos, map);
          minion.pathNav.waypoints = step.remainingPath;
        }
      }
    }
  }
}
