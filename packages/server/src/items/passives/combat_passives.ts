import { ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import {
  applyHealing,
  calculateSpellbladeDamage,
  GameEntity,
  GameWorld,
  InventorySlot,
  ITEM_ID,
  ItemPassiveBehaviorId,
  mobaToMeters,
  resolveEffectiveMechanics,
  scaleByLevel,
} from '@zoonexus/shared';
import { isRangedAttacker } from '../../combat/combat_helpers';
import { ShopManager } from '../shop_manager';
import {
  addOrRefreshBuff,
  addOrRefreshDebuff,
  applyBlackCleaverStack,
  applyItemSlowCC,
  computeBaseAdAtLevel,
  dealItemDamage,
  executeChainLightning,
  findNearbyEnemiesAroundTarget,
  findOwnedSlotByBehavior,
  getOwnedBehaviorSet,
  ItemPassiveCallbacks,
  triggerMuramanaShock,
  tryTriggerTribute,
} from './shared_helpers';

const ENERGIZED_BEHAVIORS: ReadonlySet<ItemPassiveBehaviorId> = new Set([
  'energized_shard',
  'energized_shiv',
  'energized_rfc',
  'energized_stormrazor',
]);

function isEnergizedSlot(slot: InventorySlot | null): slot is InventorySlot {
  if (!slot) return false;
  const spec = resolveEffectiveMechanics(slot.itemId, ITEM_MECHANICS_BY_ID);
  return Boolean(spec?.passiveBehaviors?.some((b) => ENERGIZED_BEHAVIORS.has(b)));
}

function tryConsumeEnergizedProc(
  inv: NonNullable<GameEntity['itemInventory']>,
  behaviors: Set<ItemPassiveBehaviorId>,
  level: number,
  isTargetStructure: boolean
): { magicDamage: number; isShiv: boolean; isStormrazor: boolean; isRfc: boolean } | null {
  const readySlots = inv.slots.filter((s): s is InventorySlot => isEnergizedSlot(s) && (s.stacks ?? 0) >= 100);
  if (readySlots.length === 0 || (isTargetStructure && !behaviors.has('energized_rfc'))) {
    return null;
  }
  for (const s of readySlots) {
    s.stacks = 0;
  }
  let procMagicDmg = 60;
  if (behaviors.has('energized_shiv') || behaviors.has('energized_rfc')) {
    procMagicDmg = Math.max(procMagicDmg, scaleByLevel(60, 140, level));
  }
  if (behaviors.has('energized_stormrazor')) {
    procMagicDmg = Math.max(procMagicDmg, 120);
  }
  return {
    magicDamage: procMagicDmg,
    isShiv: behaviors.has('energized_shiv'),
    isStormrazor: behaviors.has('energized_stormrazor'),
    isRfc: behaviors.has('energized_rfc'),
  };
}

export function executeOnAttackExecuted(params: {
  attacker: GameEntity;
  target: GameEntity;
  projectile: GameEntity | null | undefined;
  world: GameWorld;
  currentSimSec: number;
  nextEntityId: () => number;
  shopManager: ShopManager;
  projectilesWithRunaansSpawned: WeakSet<GameEntity>;
}): void {
  const {
    attacker,
    target,
    projectile,
    world,
    currentSimSec,
    nextEntityId,
    shopManager,
    projectilesWithRunaansSpawned,
  } = params;
  if (!attacker.champion || !attacker.itemInventory || !target.position || target.deathState?.isDead) return;

  const inv = attacker.itemInventory;
  const behaviors = getOwnedBehaviorSet(attacker);
  const level = attacker.progression?.level ?? 1;

  const procPayload = tryConsumeEnergizedProc(inv, behaviors, level, Boolean(target.objectiveState));
  if (procPayload) {
    if (projectile?.projectile) {
      projectile.projectile.energizedProc = procPayload;
    } else {
      inv.pendingMeleeEnergizedProc = procPayload;
    }
    shopManager.recalculateStats(attacker, world, currentSimSec);
  }

  if (
    behaviors.has('runaans_bolts') &&
    projectile?.projectile &&
    attacker.position &&
    attacker.autoAttack &&
    attacker.autoAttack.projectileSpeed > 0
  ) {
    projectilesWithRunaansSpawned.add(projectile);
    const secondaryTargets = findNearbyEnemiesAroundTarget(
      target,
      attacker.team,
      world,
      mobaToMeters(375),
      2
    );
    for (const other of secondaryTargets) {
      world.add({
        id: nextEntityId(),
        position: {
          x: attacker.position.x,
          z: attacker.position.z,
          yVisual: (attacker.position.yVisual ?? 0) + 1.0,
        },
        velocity: { vx: 0, vz: 0 },
        team: attacker.team,
        projectile: {
          sourceId: attacker.id,
          targetId: other.id,
          speed: attacker.autoAttack.projectileSpeed,
          damage: (attacker.stats?.attackDamage ?? 50) * 0.4,
          damageType: 'physical',
          spellId: 'runaans_bolt',
          isAutoAttack: true,
          isSingleTarget: false,
        },
      });
    }
  }
}

export function applyOnHitEffectPass(
  attacker: GameEntity,
  target: GameEntity,
  world: GameWorld,
  currentSimSec: number,
  level: number,
  isTargetStructure: boolean,
  behaviors: Set<ItemPassiveBehaviorId>,
  callbacks: ItemPassiveCallbacks
): void {
  if (behaviors.has('guinsoos_rageblade')) {
    dealItemDamage(attacker, target, 15, 'magic', world, currentSimSec, callbacks);
  }
  if (behaviors.has('recurve_onhit')) {
    dealItemDamage(attacker, target, 15, 'physical', world, currentSimSec, callbacks);
  }
  if (behaviors.has('dorans_minion_onhit') && target.minion) {
    dealItemDamage(attacker, target, 5, 'physical', world, currentSimSec, callbacks);
  }
  if (behaviors.has('nashors_onhit') && !isTargetStructure) {
    const dmg = 15 + 0.15 * (attacker.stats?.abilityPower ?? 0);
    dealItemDamage(attacker, target, dmg, 'magic', world, currentSimSec, callbacks);
  }
  if (behaviors.has('wits_end') && !isTargetStructure) {
    const dmg = scaleByLevel(15, 80, level);
    dealItemDamage(attacker, target, dmg, 'magic', world, currentSimSec, callbacks);
    if (attacker.health && attacker.health.current < attacker.health.max * 0.5) {
      applyHealing(attacker, dmg);
    }
  }
  if (behaviors.has('bloodrazor_onhit') && target.health && !isTargetStructure) {
    let dmg = target.health.max * 0.04;
    if (target.monster) dmg = Math.min(75, dmg);
    dealItemDamage(attacker, target, dmg, 'physical', world, currentSimSec, callbacks);
  }
  if (behaviors.has('botrk_onhit') && target.health && !isTargetStructure) {
    let dmg = Math.max(15, target.health.current * 0.08);
    if (!target.champion) dmg = Math.min(60, dmg);
    dealItemDamage(attacker, target, dmg, 'physical', world, currentSimSec, callbacks);
  }
}

function applySpellbladeProc(
  attacker: GameEntity,
  target: GameEntity,
  inv: NonNullable<GameEntity['itemInventory']>,
  behaviors: Set<ItemPassiveBehaviorId>,
  level: number,
  isTargetStructure: boolean,
  world: GameWorld,
  currentSimSec: number,
  callbacks: ItemPassiveCallbacks
): void {
  if (!inv.spellbladeReadyUntilSimSec || currentSimSec > inv.spellbladeReadyUntilSimSec) return;
  inv.spellbladeReadyUntilSimSec = undefined;
  inv.spellbladeCooldownUntilSimSec = currentSimSec + 1.5;
  const baseAd = computeBaseAdAtLevel(attacker, level);
  const ap = attacker.stats?.abilityPower ?? 0;

  if (behaviors.has('spellblade_lich_bane')) {
    dealItemDamage(attacker, target, calculateSpellbladeDamage(baseAd, 0.75, ap, 0.5), 'magic', world, currentSimSec, callbacks);
  } else if (behaviors.has('spellblade_trinity')) {
    dealItemDamage(attacker, target, calculateSpellbladeDamage(baseAd, 2.0), 'physical', world, currentSimSec, callbacks);
  } else if (behaviors.has('spellblade_iceborn')) {
    const dmg = calculateSpellbladeDamage(baseAd, 1.0);
    dealItemDamage(attacker, target, dmg, 'physical', world, currentSimSec, callbacks);
    if (!isTargetStructure && target.position) {
      const icyRadius = mobaToMeters(250);
      for (const other of findNearbyEnemiesAroundTarget(target, attacker.team, world, icyRadius)) {
        dealItemDamage(attacker, other, dmg, 'physical', world, currentSimSec, callbacks, { isSingleTarget: false });
        applyItemSlowCC(other, 0.3, 2.0, attacker.id);
      }
      applyItemSlowCC(target, 0.3, 2.0, attacker.id);
      callbacks.onVisualEvent?.({
        type: 'item_active_vfx',
        casterId: attacker.id,
        behaviorId: 'spellblade_iceborn',
        position: { x: target.position.x, yVisual: target.position.yVisual ?? 0, z: target.position.z },
        radius: icyRadius,
        team: attacker.team,
      });
    }
  } else if (behaviors.has('spellblade_sheen')) {
    dealItemDamage(attacker, target, calculateSpellbladeDamage(baseAd, 1.0), 'physical', world, currentSimSec, callbacks);
  }
}

function applyCleaveAndRunaans(
  attacker: GameEntity,
  target: GameEntity,
  behaviors: Set<ItemPassiveBehaviorId>,
  isTargetStructure: boolean,
  world: GameWorld,
  currentSimSec: number,
  callbacks: ItemPassiveCallbacks,
  projectilesWithRunaansSpawned: WeakSet<GameEntity>,
  options?: { skipRunaans?: boolean; projectile?: GameEntity }
): void {
  const hasTitanicCrescent = Boolean(attacker.buffs?.some((b) => b.id === 'item_titanic_crescent'));
  const hasCleave =
    hasTitanicCrescent ||
    behaviors.has('cleave_tiamat') ||
    behaviors.has('cleave_ravenous') ||
    behaviors.has('cleave_titanic');

  if (hasCleave && !isTargetStructure && target.position) {
    const maxHp = attacker.health?.max ?? 1000;
    const totalAd = attacker.stats?.attackDamage ?? 80;
    const isTitanic = hasTitanicCrescent || behaviors.has('cleave_titanic');
    const cleaveRadius = mobaToMeters(hasTitanicCrescent ? 425 : 350);

    let cleaveDmg: number;
    if (hasTitanicCrescent) {
      attacker.buffs = (attacker.buffs ?? []).filter((b) => b.id !== 'item_titanic_crescent');
      cleaveDmg = 40 + maxHp * 0.1;
      dealItemDamage(attacker, target, cleaveDmg, 'physical', world, currentSimSec, callbacks);
    } else {
      if (isTitanic) {
        dealItemDamage(attacker, target, 5 + maxHp * 0.01, 'physical', world, currentSimSec, callbacks);
      }
      cleaveDmg = isTitanic ? 40 + maxHp * 0.025 : totalAd * 0.5;
    }

    for (const other of findNearbyEnemiesAroundTarget(target, attacker.team, world, cleaveRadius)) {
      dealItemDamage(attacker, other, cleaveDmg, 'physical', world, currentSimSec, callbacks, {
        isSingleTarget: false,
      });
    }

    callbacks.onVisualEvent?.({
      type: 'item_active_vfx',
      casterId: attacker.id,
      behaviorId: isTitanic ? 'cleave_titanic' : 'cleave_tiamat',
      isActive: hasTitanicCrescent,
      position: { x: target.position.x, yVisual: target.position.yVisual ?? 0, z: target.position.z },
      radius: cleaveRadius,
      team: attacker.team,
    });
  }

  const runaansAlreadySpawned =
    options?.skipRunaans ||
    options?.projectile?.projectile?.spellId === 'runaans_bolt' ||
    (options?.projectile ? projectilesWithRunaansSpawned.delete(options.projectile) : false);
  if (behaviors.has('runaans_bolts') && !runaansAlreadySpawned) {
    for (const other of findNearbyEnemiesAroundTarget(target, attacker.team, world, mobaToMeters(375), 2)) {
      dealItemDamage(
        attacker,
        other,
        (attacker.stats?.attackDamage ?? 50) * 0.4,
        'physical',
        world,
        currentSimSec,
        callbacks,
        { isSingleTarget: false }
      );
    }
  }
}

function applyEnergizedAndDmpProcs(
  attacker: GameEntity,
  target: GameEntity,
  inv: NonNullable<GameEntity['itemInventory']>,
  behaviors: Set<ItemPassiveBehaviorId>,
  level: number,
  isTargetStructure: boolean,
  world: GameWorld,
  currentSimSec: number,
  callbacks: ItemPassiveCallbacks,
  projectile?: GameEntity
): void {
  const dmpSlot = inv.slots.find((s) => s?.itemId === ITEM_ID.DEAD_MANS_PLATE);
  if (dmpSlot && (dmpSlot.stacks ?? 0) > 0 && !isTargetStructure) {
    const stacks = dmpSlot.stacks ?? 0;
    dmpSlot.stacks = 0;
    dealItemDamage(attacker, target, stacks, 'magic', world, currentSimSec, callbacks);
    if (stacks >= 100) {
      applyItemSlowCC(target, 0.5, 1.0, attacker.id);
    }
  }

  let energizedPayload = projectile?.projectile?.energizedProc;
  if (energizedPayload && projectile?.projectile) {
    projectile.projectile.energizedProc = undefined;
  } else if (!projectile && inv.pendingMeleeEnergizedProc) {
    energizedPayload = inv.pendingMeleeEnergizedProc;
    inv.pendingMeleeEnergizedProc = undefined;
  } else {
    energizedPayload = tryConsumeEnergizedProc(inv, behaviors, level, isTargetStructure) ?? undefined;
  }

  if (!energizedPayload || (isTargetStructure && !energizedPayload.isRfc) || !target.position) return;

  if (!isTargetStructure && energizedPayload.isStormrazor) {
    applyItemSlowCC(target, 0.75, 1.0, attacker.id, true);
  }
  dealItemDamage(attacker, target, energizedPayload.magicDamage, 'magic', world, currentSimSec, callbacks);

  if (energizedPayload.isShiv) {
    executeChainLightning({
      attacker,
      primaryTarget: target,
      damage: energizedPayload.magicDamage,
      bounceRadiusMeters: mobaToMeters(500),
      maxBounces: 4,
      color: 'blue',
      world,
      currentSimSec,
      callbacks,
      emitIfEmpty: true,
    });
  }

  callbacks.onVisualEvent?.({
    type: 'item_active_vfx',
    casterId: attacker.id,
    behaviorId: energizedPayload.isShiv ? 'energized_shiv' : 'energized_proc',
    position: { x: target.position.x, yVisual: target.position.yVisual ?? 0, z: target.position.z },
    radius: 1.6,
    team: attacker.team,
  });
}

function applyUtilityOnHit(
  attacker: GameEntity,
  target: GameEntity,
  inv: NonNullable<GameEntity['itemInventory']>,
  behaviors: Set<ItemPassiveBehaviorId>,
  level: number,
  isTargetStructure: boolean,
  world: GameWorld,
  currentSimSec: number,
  callbacks: ItemPassiveCallbacks,
  triggerSpoilsShare: (attacker: GameEntity, target: GameEntity) => void
): void {
  if (behaviors.has('frozen_mallet_icy') && !isTargetStructure) {
    applyItemSlowCC(target, isRangedAttacker(attacker) ? 0.2 : 0.4, 1.5, attacker.id);
  }
  if (behaviors.has('black_cleaver')) {
    applyBlackCleaverStack(attacker, target, currentSimSec);
  }
  if (behaviors.has('grievous_physical') && target.champion) {
    addOrRefreshDebuff(target, { id: 'grievous_wounds', duration: 3.0, value: 0.4, sourceEntityId: attacker.id });
  }

  if (behaviors.has('essence_reaver_mana_hit') && attacker.mana) {
    const missingMana = Math.max(0, attacker.mana.max - attacker.mana.current);
    const restored = Math.min(missingMana, missingMana * 0.015);
    attacker.mana.current = Math.min(attacker.mana.max, attacker.mana.current + restored);
    inv.manaRestorePopupAccumulator = (inv.manaRestorePopupAccumulator ?? 0) + restored;
    if (inv.manaRestorePopupAccumulator >= 3 && attacker.position) {
      const emitAmt = Math.floor(inv.manaRestorePopupAccumulator);
      inv.manaRestorePopupAccumulator -= emitAmt;
      callbacks.onVisualEvent?.({
        type: 'mana_restore_popup',
        entityId: attacker.id,
        amount: emitAmt,
        position: { x: attacker.position.x, yVisual: (attacker.position.yVisual ?? 0) + 1.8, z: attacker.position.z },
      });
    }
  }

  if (
    behaviors.has('hextech_revolver_bolt') &&
    target.champion &&
    (inv.passiveCooldowns!['hextech_revolver'] ?? 0) <= 0 &&
    target.position
  ) {
    inv.passiveCooldowns!['hextech_revolver'] = 40;
    dealItemDamage(attacker, target, scaleByLevel(50, 125, level), 'magic', world, currentSimSec, callbacks);
    if (attacker.position) {
      callbacks.onVisualEvent?.({
        type: 'item_chain_lightning',
        points: [
          { x: attacker.position.x, yVisual: (attacker.position.yVisual ?? 0) + 1.0, z: attacker.position.z },
          { x: target.position.x, yVisual: (target.position.yVisual ?? 0) + 1.0, z: target.position.z },
        ],
        color: 'blue',
      });
    }
    callbacks.onVisualEvent?.({
      type: 'item_active_vfx',
      casterId: attacker.id,
      behaviorId: 'hextech_revolver_bolt',
      position: { x: target.position.x, yVisual: target.position.yVisual ?? 0, z: target.position.z },
      radius: 1.4,
      team: attacker.team,
    });
  }

  if (behaviors.has('duskblade_nightstalker') && target.champion) {
    if (attacker.buffs?.some((b) => b.id === 'item_nightstalker_ready')) {
      attacker.buffs = (attacker.buffs ?? []).filter((b) => b.id !== 'item_nightstalker_ready');
      dealItemDamage(attacker, target, scaleByLevel(30, 150, level), 'physical', world, currentSimSec, callbacks);
      applyItemSlowCC(target, 0.99, 0.25, attacker.id);
    }
  }

  if (behaviors.has('shojin_awakened_dragon')) {
    if (
      attacker.buffs?.some((b) => b.id === 'item_shojin_primed') &&
      (inv.passiveCooldowns!['shojin_awakened_dragon'] ?? 0) <= 0
    ) {
      attacker.buffs = (attacker.buffs ?? []).filter((b) => b.id !== 'item_shojin_primed');
      inv.passiveCooldowns!['shojin_awakened_dragon'] = 30;
      addOrRefreshBuff(attacker, { id: 'item_awakened_dragon', duration: 6.0 });
      if (attacker.position) {
        callbacks.onVisualEvent?.({
          type: 'item_active_vfx',
          casterId: attacker.id,
          behaviorId: 'shojin_awakened_dragon',
          position: { x: attacker.position.x, yVisual: attacker.position.yVisual ?? 0, z: attacker.position.z },
          radius: 2.2,
          team: attacker.team,
        });
      }
    }
    if (attacker.buffs?.some((b) => b.id === 'item_awakened_dragon') && attacker.championSpells) {
      let refundedAny = false;
      for (const key of ['Q', 'W', 'E'] as const) {
        const s = attacker.championSpells.slots[key];
        if (s && s.cooldownRemaining > 0) {
          s.cooldownRemaining = Math.max(0, s.cooldownRemaining * 0.8);
          refundedAny = true;
        }
      }
      if (refundedAny && attacker.position) {
        callbacks.onVisualEvent?.({
          type: 'item_active_vfx',
          casterId: attacker.id,
          behaviorId: 'shojin_refund',
          position: { x: attacker.position.x, yVisual: attacker.position.yVisual ?? 0, z: attacker.position.z },
          radius: 1.6,
          team: attacker.team,
        });
      }
    }
  }

  if (attacker.buffs?.some((b) => b.id === 'item_pot_corrupting') && target.champion) {
    addOrRefreshDebuff(target, {
      id: 'corrupting_burn',
      duration: 3.0,
      value: 2.5,
      sourceEntityId: attacker.id,
      tickTimer: 0.5,
    });
  }

  if (
    inv.activeElixir?.itemId === ITEM_ID.ELIXIR_OF_SORCERY &&
    inv.activeElixir.expiresAtSimSec > currentSimSec &&
    (target.champion || target.objectiveState) &&
    (inv.passiveCooldowns![`sorcery_elixir_${target.id}`] ?? 0) <= 0
  ) {
    inv.passiveCooldowns![`sorcery_elixir_${target.id}`] = 5;
    dealItemDamage(attacker, target, 25, 'true', world, currentSimSec, callbacks);
  }

  tryTriggerTribute(attacker, target, world, currentSimSec, callbacks);

  const spoilsSlot = findOwnedSlotByBehavior(attacker, 'support_relic_spoils');
  if (spoilsSlot && !isRangedAttacker(attacker) && target.minion && target.health && (inv.spoilsCharges ?? 0) > 0) {
    const executeCap =
      spoilsSlot.itemId === ITEM_ID.RELIC_SHIELD ? 200 : spoilsSlot.itemId === ITEM_ID.TARGONS_BRACE ? 320 : 400;
    if (target.health.current <= executeCap) {
      triggerSpoilsShare(attacker, target);
      target.health.current = 0;
      callbacks.onEntityDeath(target, attacker);
    }
  }
}

export function executeOnAutoAttackHit(params: {
  attacker: GameEntity;
  target: GameEntity;
  world: GameWorld;
  currentSimSec: number;
  callbacks: ItemPassiveCallbacks;
  guinsooHitCountByEntity: Map<number, number>;
  projectilesWithRunaansSpawned: WeakSet<GameEntity>;
  triggerSpoilsShare: (attacker: GameEntity, target: GameEntity) => void;
  options?: { skipRunaans?: boolean; projectile?: GameEntity };
}): void {
  const {
    attacker,
    target,
    world,
    currentSimSec,
    callbacks,
    guinsooHitCountByEntity,
    projectilesWithRunaansSpawned,
    triggerSpoilsShare,
    options,
  } = params;

  if (!attacker.champion || !attacker.itemInventory || target.deathState?.isDead || !target.position) return;

  const inv = attacker.itemInventory;
  inv.passiveCooldowns = inv.passiveCooldowns ?? {};
  const behaviors = getOwnedBehaviorSet(attacker);
  const level = attacker.progression?.level ?? 1;
  const isTargetStructure = Boolean(target.objectiveState);

  for (const slot of inv.slots) {
    if (isEnergizedSlot(slot)) {
      slot.stacks = Math.min(100, (slot.stacks ?? 0) + 10);
    }
  }

  let phantomHit = false;
  if (behaviors.has('guinsoos_rageblade')) {
    inv.guinsooStacks = Math.min(6, (inv.guinsooStacks ?? 0) + 1);
    inv.guinsooExpiresAtSimSec = currentSimSec + 5;
    if (inv.guinsooStacks >= 6) {
      const hitCount = (guinsooHitCountByEntity.get(attacker.id) ?? 0) + 1;
      guinsooHitCountByEntity.set(attacker.id, hitCount);
      phantomHit = hitCount % 3 === 0;
    }
  }

  const onHitPasses = phantomHit ? 2 : 1;
  for (let pass = 0; pass < onHitPasses; pass++) {
    applyOnHitEffectPass(attacker, target, world, currentSimSec, level, isTargetStructure, behaviors, callbacks);
  }

  if (behaviors.has('cull_minion_bounty') && !isTargetStructure) {
    applyHealing(attacker, 3);
  }
  if (behaviors.has('hunter_tooth_nail') && target.monster) {
    dealItemDamage(attacker, target, 35, 'physical', world, currentSimSec, callbacks);
    applyHealing(attacker, 12);
  }
  if (behaviors.has('rage_ms')) {
    addOrRefreshBuff(attacker, { id: 'item_rage_ms', duration: 2.0, value: 20 });
  }
  if (behaviors.has('spectral_waltz')) {
    addOrRefreshBuff(attacker, { id: 'item_spectral_waltz_ms', duration: 2.0, value: 0.07 });
    attacker.isGhosted = true;
  }

  applySpellbladeProc(attacker, target, inv, behaviors, level, isTargetStructure, world, currentSimSec, callbacks);
  if (behaviors.has('muramana_shock')) {
    triggerMuramanaShock(attacker, target, world, currentSimSec, callbacks);
  }
  applyCleaveAndRunaans(
    attacker,
    target,
    behaviors,
    isTargetStructure,
    world,
    currentSimSec,
    callbacks,
    projectilesWithRunaansSpawned,
    options
  );
  applyEnergizedAndDmpProcs(
    attacker,
    target,
    inv,
    behaviors,
    level,
    isTargetStructure,
    world,
    currentSimSec,
    callbacks,
    options?.projectile
  );
  applyUtilityOnHit(
    attacker,
    target,
    inv,
    behaviors,
    level,
    isTargetStructure,
    world,
    currentSimSec,
    callbacks,
    triggerSpoilsShare
  );
}
