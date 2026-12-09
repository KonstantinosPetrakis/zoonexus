import {
  AStarPathfinder,
  calculateDecayingSlow,
  distance2D,
  EntityActiveBuff,
  GameEntity,
  GameWorld,
  getEntityHitboxRadius,
  getEntityWorldMetrics,
  getPureEntityDefinition,
  isEntityDead,
  isEntityRooted,
  MapDefinition,
  mobaToMeters,
  moveEntityTo,
  RecentCombatTracker,
  SpellSlot,
  stepPath,
  Vector2D,
} from '@zoonexus/shared';
import {
  clearPlayerMovementAndCombatState,
  resolveEntity,
  stepAttackWindup,
} from './combat_helpers';

export interface PendingSpellCast {
  slot: SpellSlot;
  targetPos?: Vector2D;
  targetEntityId?: number;
  rangeMeters: number;
}

export interface PlayerCombatSession {
  entityId?: number;
  targetMove?: { x: number; z: number } | null;
  targetEntityId?: number | null;
  path?: Vector2D[];
  pendingCast?: PendingSpellCast | null;
}

function updateFacingFromDelta(entity: GameEntity, dx: number, dz: number): void {
  const len = Math.hypot(dx, dz);
  if (len > 1e-4) {
    entity.facingDir = { x: dx / len, z: dz / len };
  }
}

export class PlayerCombatController {
  public step(
    world: GameWorld,
    players: Iterable<PlayerCombatSession>,
    pathfinder: AStarPathfinder | null,
    map: MapDefinition,
    simDt: number,
    gameTimeSeconds: number,
    combatTracker: RecentCombatTracker,
    nextEntityId: () => number,
    onEntityDeath: (target: GameEntity, killer?: GameEntity) => void,
    onMeleeHit?: (attacker: GameEntity, target: GameEntity) => void,
    onExecuteSpell?: (
      entity: GameEntity,
      slot: SpellSlot,
      targetPos?: Vector2D,
      targetEntityId?: number
    ) => void,
    onAutoAttackHit?: (attacker: GameEntity, target: GameEntity, finalDamage?: number) => void,
    canSeeTarget?: (viewerTeam: 'blue' | 'red', target: GameEntity) => boolean,
    onAttackExecuted?: (attacker: GameEntity, target: GameEntity, projectile?: GameEntity | null) => void,
    entityById?: ReadonlyMap<number, GameEntity>,
    onAttackWindupStart?: (
      attacker: GameEntity,
      target: GameEntity,
      windupSec: number,
      cyclePeriodSec: number
    ) => void
  ): void {
    for (const player of players) {
      if (!player.entityId) continue;
      const entity = resolveEntity(world, entityById, player.entityId);
      if (!entity || !entity.position || isEntityDead(entity) || entity.recallState) continue;

      // Stasis, charmed, stunned, pulled, channeling, or dashing units cannot move or attack
      if (
        (entity.stasisUntilSimSec !== undefined && gameTimeSeconds < entity.stasisUntilSimSec) ||
        entity.crowdControl?.type === 'charm' ||
        entity.crowdControl?.type === 'stun' ||
        entity.pullState ||
        entity.channelState ||
        entity.dashState
      ) {
        clearPlayerMovementAndCombatState(player);
        continue;
      }

      const rooted = isEntityRooted(entity);
      if (rooted) {
        player.targetMove = null;
        player.path = undefined;
      }

      // Units actively winding up a spell cast time are movement/attack-locked
      if (entity.activeCastState) {
        continue;
      }

      const defaultMetrics = getEntityWorldMetrics('champion');
      let speed = entity.stats?.moveSpeed ? mobaToMeters(entity.stats.moveSpeed) : defaultMetrics.moveSpeed;

      // When itemInventory is absent (e.g. legacy tests), apply summoners/slows here;
      // otherwise StatCalculator already computed effective MS including slows & boosts.
      if (!entity.itemInventory) {
        const msBuffs =
          entity.buffs?.filter((b: EntityActiveBuff) => b.id === 'ghost' || b.id === 'heal_ms') ?? [];
        for (const buff of msBuffs) {
          if (buff.value) {
            speed *= 1 + buff.value;
          }
        }

        if (entity.crowdControl?.type === 'slow' && entity.crowdControl.slowPercent) {
          const remainingSec = Math.max(0, entity.crowdControl.remainingDuration ?? 0);
          const currentSlow = entity.crowdControl.decay
            ? calculateDecayingSlow(entity.crowdControl.slowPercent, remainingSec, entity.crowdControl.duration)
            : entity.crowdControl.slowPercent;
          speed *= Math.max(0.05, 1 - currentSlow);
        }
      }

      entity.speed = speed;

      // Decrement auto-attack cooldown
      if (entity.autoAttack && entity.autoAttack.cooldownRemaining > 0) {
        entity.autoAttack.cooldownRemaining -= simDt;
      }

      // 1. Handle Pending Walk-Into-Range Spell Casts
      if (player.pendingCast) {
        let dist = Infinity;
        let destPos: Vector2D | null = null;

        if (player.pendingCast.targetEntityId !== undefined) {
          const target = resolveEntity(world, entityById, player.pendingCast.targetEntityId);
          const viewerTeam = entity.team === 'blue' || entity.team === 'red' ? entity.team : null;
          const isVisible = !canSeeTarget || !viewerTeam || (target ? canSeeTarget(viewerTeam, target) : false);
          if (!target || !target.position || target.deathState?.isDead || !isVisible) {
            player.pendingCast = null;
            player.path = undefined;
            player.targetMove = null;
          } else {
            destPos = { x: target.position.x, z: target.position.z };
            const targetRadius = getEntityHitboxRadius(target);
            dist = Math.max(
              0,
              distance2D({ x: entity.position.x, z: entity.position.z }, destPos) - targetRadius
            );
          }
        } else if (player.pendingCast.targetPos) {
          destPos = player.pendingCast.targetPos;
          dist = distance2D({ x: entity.position.x, z: entity.position.z }, destPos);
        }

        if (player.pendingCast && destPos) {
          if (dist <= player.pendingCast.rangeMeters) {
            // Arrived in range -> cast spell immediately
            const cast = player.pendingCast;
            player.pendingCast = null;
            player.path = undefined;
            player.targetMove = null;
            onExecuteSpell?.(entity, cast.slot, cast.targetPos, cast.targetEntityId);
          } else if (!rooted) {
            // Walk towards destination
            player.targetMove = destPos;
            if ((!player.path || player.path.length === 0) && pathfinder) {
              const computed = pathfinder.findPath(
                { x: entity.position.x, z: entity.position.z },
                destPos
              );
              player.path = computed.length > 0 ? computed : [destPos];
            }

            const path = player.path ?? [destPos];
            const step = stepPath(
              { x: entity.position.x, z: entity.position.z },
              path,
              speed,
              simDt,
              0.55,
              map
            );

            const prevX = entity.position.x;
            const prevZ = entity.position.z;
            moveEntityTo(entity, step.nextPos, map);
            updateFacingFromDelta(entity, entity.position.x - prevX, entity.position.z - prevZ);
            player.path = step.remainingPath;
          }
          continue;
        }
      }

      // 2. Handle targeted auto-attacks
      if (player.targetEntityId !== null && player.targetEntityId !== undefined) {
        const target = resolveEntity(world, entityById, player.targetEntityId);
        const viewerTeam = entity.team === 'blue' || entity.team === 'red' ? entity.team : null;
        const isVisible =
          !canSeeTarget ||
          !viewerTeam ||
          (target ? Boolean(target.objectiveState) || canSeeTarget(viewerTeam, target) : false);

        // Target validity check
        if (
          !target ||
          !target.position ||
          target.altarState ||
          target.relicState ||
          target.deployableState ||
          target.persistentZoneState ||
          target.projectile ||
          target.team === entity.team ||
          target.deathState?.isDead ||
          target.objectiveState?.destroyed ||
          target.objectiveState?.untargetable ||
          (target.objectiveState && !target.objectiveState.isActive) ||
          !isVisible
        ) {
          player.targetEntityId = null;
          player.targetMove = null;
          player.path = undefined;
          if (entity.autoAttack) entity.autoAttack.windupRemaining = undefined;
          continue;
        }

        const dist = distance2D(
          { x: entity.position.x, z: entity.position.z },
          { x: target.position.x, z: target.position.z }
        );
        const targetRadius = getEntityHitboxRadius(target);
        const attackRange = (entity.autoAttack?.attackRange ?? defaultMetrics.attackRange) + targetRadius;

        if (dist > attackRange) {
          if (entity.autoAttack) entity.autoAttack.windupRemaining = undefined;

          if (!rooted) {
            // Chase target: pathfind towards target
            if (!player.path || player.path.length === 0) {
              if (pathfinder) {
                player.path = pathfinder.findPath(
                  { x: entity.position.x, z: entity.position.z },
                  { x: target.position.x, z: target.position.z }
                );
              }
            }

            if (player.path && player.path.length > 0) {
              const step = stepPath(
                { x: entity.position.x, z: entity.position.z },
                player.path,
                speed,
                simDt,
                0.55,
                map
              );
              const prevX = entity.position.x;
              const prevZ = entity.position.z;
              moveEntityTo(entity, step.nextPos, map);
              updateFacingFromDelta(entity, entity.position.x - prevX, entity.position.z - prevZ);
              player.path = step.remainingPath;
            }
          }
        } else {
          // In attack range: stop movement & face target
          player.path = undefined;
          player.targetMove = null;
          updateFacingFromDelta(entity, target.position.x - entity.position.x, target.position.z - entity.position.z);

          // Fire auto-attack on cooldown with windup delay
          if (entity.autoAttack) {
            stepAttackWindup({
              attacker: entity,
              target,
              simDt,
              gameTimeSeconds,
              nextEntityId,
              world,
              combatTracker,
              fallbackWindupDuration: getPureEntityDefinition('champion').combat.windupDuration,
              applyExhaustSlow: true,
              onAttackWindupStart,
              onMeleeHit: (tgt, result, att) => {
                onMeleeHit?.(att, tgt);
                onAutoAttackHit?.(att, tgt, result.finalDamage);
                if (result.isDead) {
                  onEntityDeath(tgt, entity);
                }
              },
              onAttackExecuted,
            });
          }
        }
      } else if (!rooted && ((player.path && player.path.length > 0) || player.targetMove)) {
        // Standard non-combat movement
        if ((!player.path || player.path.length === 0) && player.targetMove && pathfinder) {
          const computed = pathfinder.findPath(
            { x: entity.position.x, z: entity.position.z },
            player.targetMove
          );
          player.path = computed.length > 0 ? computed : [player.targetMove];
        }

        const path =
          player.path && player.path.length > 0
            ? player.path
            : player.targetMove
              ? [player.targetMove]
              : [];
        const step = stepPath(
          { x: entity.position.x, z: entity.position.z },
          path,
          speed,
          simDt,
          0.55,
          map
        );

        const prevX = entity.position.x;
        const prevZ = entity.position.z;
        moveEntityTo(entity, step.nextPos, map);
        updateFacingFromDelta(entity, entity.position.x - prevX, entity.position.z - prevZ);
        player.path = step.remainingPath.length > 0 ? step.remainingPath : undefined;

        if (step.arrived) {
          player.targetMove = null;
          player.path = undefined;
        }
      }
    }
  }
}
