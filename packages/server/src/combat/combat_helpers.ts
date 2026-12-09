import {
  AutoAttackParams,
  DamageResult,
  executeAutoAttack,
  GameEntity,
  GameWorld,
  getPureEntityDefinition,
  ObjectiveType,
  RecentCombatTracker,
  Vector2D,
} from '@zoonexus/shared';

const EXHAUST_AS_MULTIPLIER = 0.7;
const DEFAULT_RANGED_THRESHOLD_MOBA = 250;
const DEFAULT_FALLBACK_ATTACK_RANGE_MOBA = 525;

export interface PlayerMoveCombatState {
  targetMove?: Vector2D | null;
  targetEntityId?: number | null;
  pendingCast?: unknown | null;
  path?: Vector2D[];
}

export function resolveEntity(
  world: GameWorld,
  entityById: ReadonlyMap<number, GameEntity> | undefined,
  id: number
): GameEntity | undefined {
  return entityById ? entityById.get(id) : world.entities.find((e: GameEntity) => e.id === id);
}

export function isTurretObjective(type: ObjectiveType | undefined): boolean {
  return type === 'outer_turret' || type === 'inhibitor_turret' || type === 'nexus_turret';
}

export function isRangedAttacker(entity: GameEntity): boolean {
  return (entity.stats?.attackRange ?? DEFAULT_FALLBACK_ATTACK_RANGE_MOBA) > DEFAULT_RANGED_THRESHOLD_MOBA;
}

export function clearPlayerMovementAndCombatState(
  player: PlayerMoveCombatState,
  options: { clearPendingCast?: boolean } = {}
): void {
  player.targetMove = null;
  player.targetEntityId = null;
  player.path = undefined;
  if (options.clearPendingCast !== false) {
    player.pendingCast = null;
  }
}

export interface StepAttackWindupParams {
  attacker: GameEntity;
  target: GameEntity;
  simDt: number;
  gameTimeSeconds: number;
  nextEntityId: () => number;
  world: GameWorld;
  combatTracker: RecentCombatTracker;
  fallbackWindupDuration: number;
  applyExhaustSlow?: boolean;
  onAttackWindupStart?: (
    attacker: GameEntity,
    target: GameEntity,
    windupSec: number,
    cyclePeriodSec: number
  ) => void;
  onMeleeHit?: (target: GameEntity, result: DamageResult, attacker: GameEntity) => void;
  onAttackExecuted?: AutoAttackParams['onAttackExecuted'];
  onPostDamage?: AutoAttackParams['onPostDamage'];
}

/**
 * Shared auto-attack windup & execution state machine for champions, minions, and jungle monsters.
 */
export function stepAttackWindup(params: StepAttackWindupParams): void {
  const { attacker, target, simDt, gameTimeSeconds, fallbackWindupDuration } = params;
  const aa = attacker.autoAttack;
  if (!aa) return;

  if (aa.cooldownRemaining > 0) {
    aa.windupRemaining = undefined;
    return;
  }

  const windupDuration = aa.windupDuration ?? fallbackWindupDuration;
  if (aa.windupRemaining === undefined) {
    aa.windupRemaining = windupDuration;
    const isExhausted = params.applyExhaustSlow && attacker.activeDebuffs?.some((d) => d.id === 'exhaust');
    const effectiveAs = isExhausted ? aa.attackSpeed * EXHAUST_AS_MULTIPLIER : aa.attackSpeed;
    const cyclePeriod = effectiveAs > 0 ? 1 / effectiveAs : 1;
    params.onAttackWindupStart?.(attacker, target, windupDuration, cyclePeriod);
  }

  aa.windupRemaining -= simDt;
  if (aa.windupRemaining <= 0) {
    executeAutoAttack({
      attacker,
      target,
      nextEntityId: params.nextEntityId,
      world: params.world,
      combatTracker: params.combatTracker,
      currentSimTime: gameTimeSeconds,
      onMeleeHit: params.onMeleeHit,
      onAttackExecuted: params.onAttackExecuted,
      onPostDamage: params.onPostDamage,
    });
  }
}

export function resolveFallbackWindup(entity: GameEntity): number {
  if (entity.minion) {
    return getPureEntityDefinition('minion', entity.minion.type).combat.windupDuration;
  }
  if (entity.monster) {
    return getPureEntityDefinition('monster', entity.monster.monsterType).combat.windupDuration;
  }
  return getPureEntityDefinition('champion').combat.windupDuration;
}
