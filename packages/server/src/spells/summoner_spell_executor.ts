import { ITEM_MECHANICS_BY_ID, SUMMONER_SPELL_REGISTRY } from '@zoonexus/content';
import {
  applyCrowdControl,
  applyDamage,
  applyHealing,
  calculateBarrierShield,
  calculateHealAmount,
  calculateSmiteDamage,
  canEntityMove,
  distance2D,
  EntityActiveDebuff,
  GameEntity,
  GameWorld,
  getEntityHitboxRadius,
  hasItemPassive,
  isEntityDead,
  MapDefinition,
  mobaToMeters,
  moveEntityTo,
  resolveTeleportDestination,
  SpellSlotState,
  SpellVisualEvent,
  SummonerSpellId,
  Vector2D,
} from '@zoonexus/shared';
import { resolveEntity } from '../combat/combat_helpers';
import {
  addOrRefreshBuff,
  addOrRefreshDebuff,
  applyItemSlowCC,
  findNearestAlliedChampion,
} from '../items/passives/shared_helpers';

export const CLEANSE_STRIPPABLE_DEBUFFS: ReadonlySet<string> = new Set([
  'ignite',
  'exhaust',
  'grievous_wounds',
]);

const SUMMONER_CDR_CAP = 0.4;
const SMITE_CHAMPION_RANGE_MOBA = 500;
const SMITE_MONSTER_RANGE_MOBA = 750;

export interface SummonerCastContext {
  entity: GameEntity;
  spellId: SummonerSpellId;
  slotState: SpellSlotState;
  world: GameWorld;
  map: MapDefinition;
  targetPos?: Vector2D;
  targetEntityId?: number;
  entityTenacity: (target: GameEntity) => number;
  onHealOrShieldAlly?: (caster: GameEntity, ally: GameEntity) => void;
  onVisualEvent?: (evt: SpellVisualEvent) => void;
  onEntityDeath?: (target: GameEntity, killer?: GameEntity) => void;
  canSeeTarget?: (caster: GameEntity, target: GameEntity) => boolean;
  onOffensiveTargetedCast?: (caster: GameEntity, target: GameEntity) => void;
  entityById?: ReadonlyMap<number, GameEntity>;
}

type SummonerSpellHandler = (ctx: SummonerCastContext, level: number) => boolean;

function finalizeSummonerCast(entity: GameEntity, slotState: SpellSlotState): void {
  const scdr = Math.min(SUMMONER_CDR_CAP, entity.stats?.summonerCooldownReduction ?? 0);
  slotState.cooldownRemaining = slotState.maxCooldown * (1 - scdr);
  if (entity.recallState) entity.recallState = undefined;
  if (entity.autoAttack) entity.autoAttack.windupRemaining = undefined;
}

function getValidatedEnemyChampion(ctx: SummonerCastContext): GameEntity | null {
  const { entity, world, targetEntityId, entityById, canSeeTarget } = ctx;
  if (targetEntityId === undefined || !entity.position) return null;
  const target = resolveEntity(world, entityById, targetEntityId);
  if (
    !target ||
    !target.position ||
    target.deathState?.isDead ||
    target.team === entity.team ||
    !target.champion ||
    target.objectiveState ||
    target.minion ||
    target.monster ||
    (canSeeTarget && !canSeeTarget(entity, target))
  ) {
    return null;
  }
  const rangeMoba = SUMMONER_SPELL_REGISTRY[ctx.spellId].rangeMobaUnits ?? 600;
  const dist = Math.max(0, distance2D(entity.position, target.position) - getEntityHitboxRadius(target));
  return dist <= mobaToMeters(rangeMoba) ? target : null;
}

function executeFlash(ctx: SummonerCastContext): boolean {
  const { entity, slotState, map, targetPos, onVisualEvent } = ctx;
  if (!entity.position || !targetPos || !canEntityMove(entity)) return false;

  const rangeMoba = SUMMONER_SPELL_REGISTRY.flash.rangeMobaUnits ?? 400;
  const origin = { x: entity.position.x, z: entity.position.z };
  const oldPos = { ...entity.position };
  const dest = resolveTeleportDestination(origin, targetPos, mobaToMeters(rangeMoba), map);

  if (!moveEntityTo(entity, dest, map)) return false;
  if (entity.pathNav) entity.pathNav.waypoints = [];

  finalizeSummonerCast(entity, slotState);
  onVisualEvent?.({
    type: 'flash_blink',
    origin: { x: oldPos.x, yVisual: oldPos.yVisual, z: oldPos.z },
    destination: { x: dest.x, yVisual: entity.position.yVisual, z: dest.z },
  });
  return true;
}

function executeIgnite(ctx: SummonerCastContext, level: number): boolean {
  const target = getValidatedEnemyChampion(ctx);
  if (!target) return false;

  ctx.onOffensiveTargetedCast?.(ctx.entity, target);
  addOrRefreshDebuff(target, {
    id: 'ignite',
    duration: 5.0,
    value: level,
    sourceEntityId: ctx.entity.id,
    tickTimer: 1.0,
  });
  addOrRefreshDebuff(target, {
    id: 'grievous_wounds',
    duration: 5.0,
    value: 0.5,
  });

  finalizeSummonerCast(ctx.entity, ctx.slotState);
  ctx.onVisualEvent?.({ type: 'ignite_applied', targetId: target.id, duration: 5.0 });
  return true;
}

function executeSmite(ctx: SummonerCastContext, level: number): boolean {
  const {
    entity,
    slotState,
    world,
    targetEntityId,
    entityById,
    canSeeTarget,
    onOffensiveTargetedCast,
    onVisualEvent,
    onEntityDeath,
  } = ctx;
  if (!entity.position || targetEntityId === undefined) return false;

  const target = resolveEntity(world, entityById, targetEntityId);
  if (!target || !target.position || target.deathState?.isDead || target.objectiveState) {
    return false;
  }
  if (target.team === entity.team) return false;
  if (canSeeTarget && !canSeeTarget(entity, target)) return false;

  const slots = entity.itemInventory?.slots ?? [];
  const hasChilling = hasItemPassive(slots, 'chilling_smite', ITEM_MECHANICS_BY_ID);
  const hasChallenging = hasItemPassive(slots, 'challenging_smite', ITEM_MECHANICS_BY_ID);

  if (target.champion) {
    if (!hasChilling && !hasChallenging) return false;
    const dist = Math.max(0, distance2D(entity.position, target.position) - getEntityHitboxRadius(target));
    if (dist > mobaToMeters(SMITE_CHAMPION_RANGE_MOBA)) return false;

    onOffensiveTargetedCast?.(entity, target);
    if (hasChilling) {
      const dmgResult = applyDamage(
        target,
        { rawAmount: 20 + 8 * level, type: 'true', sourceEntityId: entity.id },
        world,
        entity
      );
      applyItemSlowCC(target, 0.2, 2.0, entity.id);
      addOrRefreshBuff(entity, { id: 'item_talisman_ms', duration: 2.0, value: 0.2 });
      if (dmgResult.isDead) onEntityDeath?.(target, entity);
    } else if (hasChallenging) {
      addOrRefreshDebuff(target, {
        id: 'challenging_smite_mark',
        duration: 4.0,
        value: 0.2,
        sourceEntityId: entity.id,
      });
      addOrRefreshDebuff(target, {
        id: 'challenging_smite_burn',
        duration: 2.5,
        value: (48 + 12 * level) / 5,
        sourceEntityId: entity.id,
        tickTimer: 0.5,
      });
    }

    finalizeSummonerCast(entity, slotState);
    onVisualEvent?.({
      type: 'smite_impact',
      targetId: target.id,
      position: { x: target.position.x, yVisual: target.position.yVisual ?? 0, z: target.position.z },
    });
    return true;
  }

  if (!target.minion && !target.monster) return false;

  const dist = Math.max(0, distance2D(entity.position, target.position) - getEntityHitboxRadius(target));
  if (dist > mobaToMeters(SMITE_MONSTER_RANGE_MOBA)) return false;

  const dmgResult = applyDamage(
    target,
    { rawAmount: calculateSmiteDamage(level), type: 'true', sourceEntityId: entity.id },
    world,
    entity
  );

  finalizeSummonerCast(entity, slotState);
  onVisualEvent?.({
    type: 'smite_impact',
    targetId: target.id,
    position: { x: target.position.x, yVisual: target.position.yVisual ?? 0, z: target.position.z },
  });
  if (dmgResult.isDead) onEntityDeath?.(target, entity);
  return true;
}

function executeHeal(ctx: SummonerCastContext, level: number): boolean {
  const { entity, slotState, world, onHealOrShieldAlly, onVisualEvent } = ctx;
  if (!entity.position) return false;

  const baseHeal = calculateHealAmount(level);
  const healRangeMeters = mobaToMeters(SUMMONER_SPELL_REGISTRY.heal.rangeMobaUnits ?? 850);
  const nearestAlly = findNearestAlliedChampion(entity, world, healRangeMeters);

  const targets = nearestAlly ? [entity, nearestAlly] : [entity];
  for (const tgt of targets) {
    if (!tgt.health) continue;
    const hasRecentHeal = tgt.activeDebuffs?.some((d: EntityActiveDebuff) => d.id === 'recent_heal');
    applyHealing(tgt, baseHeal * (hasRecentHeal ? 0.5 : 1.0), {
      healer: entity,
      isAffectedByHealPower: true,
    });
    onHealOrShieldAlly?.(entity, tgt);
    addOrRefreshBuff(tgt, { id: 'heal_ms', duration: 1.0, value: 0.3 });
    addOrRefreshDebuff(tgt, { id: 'recent_heal', duration: 35.0, value: 0.5 });
  }

  finalizeSummonerCast(entity, slotState);
  onVisualEvent?.({
    type: 'heal_cast',
    casterId: entity.id,
    targetId: nearestAlly?.id,
    casterPos: { x: entity.position.x, yVisual: entity.position.yVisual ?? 0, z: entity.position.z },
    targetPos: nearestAlly?.position
      ? {
          x: nearestAlly.position.x,
          yVisual: nearestAlly.position.yVisual ?? 0,
          z: nearestAlly.position.z,
        }
      : undefined,
  });
  return true;
}

function executeBarrier(ctx: SummonerCastContext, level: number): boolean {
  const { entity, slotState, onHealOrShieldAlly, onVisualEvent } = ctx;
  const shieldAmount = Math.round(
    calculateBarrierShield(level) * (1 + (entity.stats?.healAndShieldPower ?? 0))
  );
  entity.shield = {
    current: shieldAmount,
    max: shieldAmount,
    duration: 2.0,
    remainingDuration: 2.0,
    expiresAt: 0,
  };
  onHealOrShieldAlly?.(entity, entity);

  finalizeSummonerCast(entity, slotState);
  onVisualEvent?.({ type: 'barrier_activated', entityId: entity.id, duration: 2.0 });
  return true;
}

function executeExhaust(ctx: SummonerCastContext): boolean {
  const target = getValidatedEnemyChampion(ctx);
  if (!target) return false;

  ctx.onOffensiveTargetedCast?.(ctx.entity, target);
  addOrRefreshDebuff(target, { id: 'exhaust', duration: 2.5, value: 0.5 });

  const slowDuration = 2.5 * (1 - ctx.entityTenacity(target));
  applyCrowdControl(target, {
    type: 'slow',
    duration: slowDuration,
    remainingDuration: slowDuration,
    expiresAt: 0,
    slowPercent: 0.3,
    sourceEntityId: ctx.entity.id,
  });

  finalizeSummonerCast(ctx.entity, ctx.slotState);
  ctx.onVisualEvent?.({ type: 'exhaust_applied', targetId: target.id, duration: 2.5 });
  return true;
}

function executeGhost(ctx: SummonerCastContext): boolean {
  const { entity, slotState, onVisualEvent } = ctx;
  addOrRefreshBuff(entity, { id: 'ghost', duration: 10.0, value: 0.27 });
  entity.isGhosted = true;

  finalizeSummonerCast(entity, slotState);
  onVisualEvent?.({ type: 'ghost_activated', entityId: entity.id, duration: 10.0 });
  return true;
}

function executeCleanse(ctx: SummonerCastContext): boolean {
  const { entity, slotState, onVisualEvent } = ctx;
  if (!entity.position) return false;

  entity.crowdControl = undefined;
  if (entity.activeDebuffs) {
    entity.activeDebuffs = entity.activeDebuffs.filter(
      (d: EntityActiveDebuff) => !CLEANSE_STRIPPABLE_DEBUFFS.has(d.id)
    );
  }
  addOrRefreshBuff(entity, { id: 'cleanse_tenacity', duration: 3.0, value: 0.65 });

  finalizeSummonerCast(entity, slotState);
  onVisualEvent?.({
    type: 'cleanse_activated',
    entityId: entity.id,
    position: { x: entity.position.x, yVisual: entity.position.yVisual ?? 0, z: entity.position.z },
  });
  return true;
}

const SUMMONER_SPELL_HANDLERS: Record<SummonerSpellId, SummonerSpellHandler> = {
  flash: executeFlash,
  ignite: executeIgnite,
  smite: executeSmite,
  heal: executeHeal,
  barrier: executeBarrier,
  exhaust: executeExhaust,
  ghost: executeGhost,
  cleanse: executeCleanse,
};

/**
 * Authoritatively executes one of the 8 Summoner Spells (Flash, Ignite, Smite,
 * Heal, Barrier, Exhaust, Ghost, Cleanse).
 */
export function executeSummonerSpell(ctx: SummonerCastContext): boolean {
  if (!ctx.entity.position || isEntityDead(ctx.entity)) return false;
  const level = ctx.entity.progression?.level ?? 1;
  return SUMMONER_SPELL_HANDLERS[ctx.spellId](ctx, level);
}
