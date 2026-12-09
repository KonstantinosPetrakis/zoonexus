import { DEFAULT_CHAMPION_ID, getChampionArchetype, ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import {
  applyCrowdControl,
  applyDamage,
  distance2D,
  GameEntity,
  GameWorld,
  InventorySlot,
  isEntityDead,
  ItemPassiveBehaviorId,
  resolveEffectiveMechanics,
  SpellVisualEvent,
} from '@zoonexus/shared';

export interface ItemPassiveCallbacks {
  grantGold: (entity: GameEntity, amount: number) => void;
  onEntityDeath: (target: GameEntity, killer?: GameEntity) => void;
  onVisualEvent?: (evt: SpellVisualEvent) => void;
}

export function getOwnedBehaviorSet(entity: GameEntity): Set<ItemPassiveBehaviorId> {
  const behaviors = new Set<ItemPassiveBehaviorId>();
  for (const slot of entity.itemInventory?.slots ?? []) {
    if (!slot) continue;
    const spec = resolveEffectiveMechanics(slot.itemId, ITEM_MECHANICS_BY_ID);
    for (const p of spec?.passiveBehaviors ?? []) {
      behaviors.add(p);
    }
  }
  return behaviors;
}

export function hasOwnedItemId(entity: GameEntity, itemId: string): boolean {
  return Boolean(entity.itemInventory?.slots.some((s) => s?.itemId === itemId));
}

export function findOwnedSlotByBehavior(
  entity: GameEntity,
  behaviorId: ItemPassiveBehaviorId
): InventorySlot | undefined {
  for (const slot of entity.itemInventory?.slots ?? []) {
    if (!slot) continue;
    const spec = resolveEffectiveMechanics(slot.itemId, ITEM_MECHANICS_BY_ID);
    if (spec?.passiveBehaviors?.includes(behaviorId)) {
      return slot;
    }
  }
  return undefined;
}

export function addOrRefreshBuff(
  entity: GameEntity,
  buff: {
    id: string;
    duration: number;
    value?: number;
    bonusAttackRange?: number;
    percentMaxHp?: number;
  }
): void {
  entity.buffs = (entity.buffs ?? []).filter((b) => b.id !== buff.id);
  entity.buffs.push({
    id: buff.id,
    duration: buff.duration,
    remainingDuration: buff.duration,
    expiresAt: 0,
    value: buff.value,
    bonusAttackRange: buff.bonusAttackRange,
    percentMaxHp: buff.percentMaxHp,
  });
}

export function addOrRefreshDebuff(
  target: GameEntity,
  debuff: {
    id: string;
    duration: number;
    value: number;
    sourceEntityId?: number;
    tickTimer?: number;
  }
): void {
  target.activeDebuffs = (target.activeDebuffs ?? []).filter(
    (d) => !(d.id === debuff.id && d.sourceEntityId === debuff.sourceEntityId)
  );
  target.activeDebuffs.push({
    id: debuff.id,
    duration: debuff.duration,
    remainingDuration: debuff.duration,
    expiresAt: 0,
    value: debuff.value,
    sourceEntityId: debuff.sourceEntityId,
    tickTimer: debuff.tickTimer,
  });
}

export function applyItemSlowCC(
  target: GameEntity,
  slowPercent: number,
  durationSec: number,
  sourceEntityId: number,
  decay = false
): void {
  if (!target.health || isEntityDead(target) || target.objectiveState) return;
  const tenacity = target.stats?.tenacity ?? 0;
  const effectiveDuration = Math.max(0.1, durationSec * (1 - tenacity));
  const currentSlow = target.crowdControl?.slowPercent ?? 0;
  if (!target.crowdControl || target.crowdControl.type === 'slow') {
    if (!target.crowdControl || slowPercent >= currentSlow) {
      applyCrowdControl(target, {
        type: 'slow',
        duration: effectiveDuration,
        remainingDuration: effectiveDuration,
        expiresAt: 0,
        slowPercent,
        sourceEntityId,
        decay,
      });
    }
  }
}

export function dealItemDamage(
  source: GameEntity,
  target: GameEntity,
  rawAmount: number,
  type: 'magic' | 'physical' | 'true',
  world: GameWorld,
  currentSimSec: number,
  callbacks: ItemPassiveCallbacks,
  options?: { isDoT?: boolean; isSingleTarget?: boolean; spellKey?: string }
): void {
  if (!target.health || target.deathState?.isDead || rawAmount <= 0) return;
  const result = applyDamage(
    target,
    {
      rawAmount,
      type,
      sourceEntityId: source.id,
      isDoT: options?.isDoT,
      isSingleTarget: options?.isSingleTarget ?? true,
      spellKey: options?.spellKey,
    },
    world,
    source,
    { currentSimSec }
  );
  if (result.isDead) {
    callbacks.onEntityDeath(target, source);
  }
}

export function tryTriggerTribute(
  attacker: GameEntity,
  target: GameEntity,
  world: GameWorld,
  currentSimSec: number,
  callbacks: ItemPassiveCallbacks
): void {
  const inv = attacker.itemInventory;
  if (!inv || (!target.champion && !target.objectiveState)) return;
  if (inv.tributeLockoutUntilSimSec && currentSimSec < inv.tributeLockoutUntilSimSec) return;
  const slot = findOwnedSlotByBehavior(attacker, 'support_spellthief_tribute');
  if (!slot || (inv.tributeCharges ?? 3) <= 0) return;

  inv.tributeCharges = (inv.tributeCharges ?? 3) - 1;
  const bonusGold = slot.itemId === '3310' ? 11 : 22;
  const bonusDmg = slot.itemId === '3310' ? 13 : 18;
  callbacks.grantGold(attacker, bonusGold);
  slot.questProgress = (slot.questProgress ?? 0) + bonusGold;
  dealItemDamage(attacker, target, bonusDmg, 'magic', world, currentSimSec, callbacks);
}

export function applyBlackCleaverStack(
  attacker: GameEntity,
  target: GameEntity,
  currentSimSec: number
): void {
  const inv = attacker.itemInventory;
  if (!inv) return;
  inv.cleaverStacksByTarget = inv.cleaverStacksByTarget ?? {};
  const prev = inv.cleaverStacksByTarget[target.id];
  const stacks = prev && prev.expiresAtSimSec > currentSimSec ? Math.min(6, prev.stacks + 1) : 1;
  inv.cleaverStacksByTarget[target.id] = { stacks, expiresAtSimSec: currentSimSec + 6 };
  addOrRefreshDebuff(target, {
    id: 'black_cleaver_shred',
    duration: 6.0,
    value: stacks * 0.04,
    sourceEntityId: attacker.id,
  });
}

export function findNearestAlliedChampion(
  entity: GameEntity,
  world: GameWorld,
  rangeMeters: number
): GameEntity | undefined {
  let best: GameEntity | undefined;
  let bestDist = Infinity;
  for (const other of world.entities) {
    if (
      other.id === entity.id ||
      !other.champion ||
      other.team !== entity.team ||
      other.deathState?.isDead ||
      !other.position
    ) {
      continue;
    }
    const d = distance2D(entity.position!, other.position);
    if (d <= rangeMeters && d < bestDist) {
      best = other;
      bestDist = d;
    }
  }
  return best;
}

export function computeBaseAdAtLevel(entity: GameEntity, level: number): number {
  const championId = entity.champion?.championId ?? DEFAULT_CHAMPION_ID;
  const archetype = getChampionArchetype(championId);
  const levelOffset = Math.max(0, Math.min(17, level - 1));
  const mult = levelOffset * (0.7025 + 0.0175 * levelOffset);
  return archetype.attackDamage.base + archetype.attackDamage.growthPerLevel * mult;
}

export function triggerMuramanaShock(
  attacker: GameEntity,
  target: GameEntity,
  world: GameWorld,
  currentSimSec: number,
  callbacks: ItemPassiveCallbacks
): void {
  if (!target.champion || !attacker.mana || attacker.mana.current <= attacker.mana.max * 0.2) {
    return;
  }
  const drained = attacker.mana.current * 0.03;
  attacker.mana.current -= drained;
  dealItemDamage(attacker, target, drained * 2, 'physical', world, currentSimSec, callbacks);
}

export function findNearbyEnemiesAroundTarget(
  target: GameEntity,
  attackerTeam: GameEntity['team'],
  world: GameWorld,
  radiusMeters: number,
  maxCount = Infinity
): GameEntity[] {
  if (!target.position) return [];
  const found: GameEntity[] = [];
  for (const other of world.entities) {
    if (found.length >= maxCount) break;
    if (
      other.id === target.id ||
      other.team === attackerTeam ||
      other.deathState?.isDead ||
      !other.position ||
      other.objectiveState
    ) {
      continue;
    }
    if (distance2D(target.position, other.position) <= radiusMeters) {
      found.push(other);
    }
  }
  return found;
}

export function executeChainLightning(params: {
  attacker: GameEntity;
  primaryTarget: GameEntity;
  damage: number;
  bounceRadiusMeters: number;
  maxBounces: number;
  color: 'blue' | 'purple';
  world: GameWorld;
  currentSimSec: number;
  callbacks: ItemPassiveCallbacks;
  emitIfEmpty?: boolean;
}): void {
  const {
    attacker,
    primaryTarget,
    damage,
    bounceRadiusMeters,
    maxBounces,
    color,
    world,
    currentSimSec,
    callbacks,
    emitIfEmpty = false,
  } = params;
  if (!primaryTarget.position) return;

  const secondaryTargets = findNearbyEnemiesAroundTarget(
    primaryTarget,
    attacker.team,
    world,
    bounceRadiusMeters,
    maxBounces
  );
  for (const other of secondaryTargets) {
    dealItemDamage(attacker, other, damage, 'magic', world, currentSimSec, callbacks, {
      isSingleTarget: false,
    });
  }
  if (secondaryTargets.length === 0 && !emitIfEmpty) return;

  callbacks.onVisualEvent?.({
    type: 'item_chain_lightning',
    points: [
      {
        x: primaryTarget.position.x,
        yVisual: (primaryTarget.position.yVisual ?? 0) + 1.0,
        z: primaryTarget.position.z,
      },
      ...secondaryTargets.map((other) => ({
        x: other.position!.x,
        yVisual: 1.0,
        z: other.position!.z,
      })),
    ],
    color,
  });
}
