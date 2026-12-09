import { ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import {
  applyHealing,
  distance2D,
  GameEntity,
  GameWorld,
  InventorySlot,
  ItemPassiveBehaviorId,
  metersToMoba,
  mobaToMeters,
  resolveEffectiveMechanics,
} from '@zoonexus/shared';
import { VisionManager } from '../../vision/vision_manager';
import {
  addOrRefreshBuff,
  addOrRefreshDebuff,
  applyItemSlowCC,
  dealItemDamage,
  findOwnedSlotByBehavior,
  hasOwnedItemId,
  ItemPassiveCallbacks,
} from './shared_helpers';

export function stepSupportAndGoldIncome(
  entity: GameEntity,
  behaviors: Set<ItemPassiveBehaviorId>,
  simDt: number,
  callbacks: ItemPassiveCallbacks
): void {
  const inv = entity.itemInventory!;
  const gp10 = entity.stats?.goldPer10s ?? 0;
  if (gp10 > 0) {
    inv.passiveGoldAccumulator = (inv.passiveGoldAccumulator ?? 0) + (gp10 * simDt) / 10;
    if (inv.passiveGoldAccumulator >= 1) {
      const whole = Math.floor(inv.passiveGoldAccumulator);
      inv.passiveGoldAccumulator -= whole;
      callbacks.grantGold(entity, whole);
    }
  }

  if (behaviors.has('support_spellthief_tribute')) {
    const slot = findOwnedSlotByBehavior(entity, 'support_spellthief_tribute');
    const maxCharges = 3;
    const cur = inv.tributeCharges ?? maxCharges;
    if (cur < maxCharges) {
      inv.tributeRechargeTimer = (inv.tributeRechargeTimer ?? 0) + simDt;
      if (inv.tributeRechargeTimer >= 10) {
        inv.tributeRechargeTimer -= 10;
        inv.tributeCharges = cur + 1;
      }
    }
    if (slot && (slot.questProgress ?? 0) >= 500) {
      slot.questCompleted = true;
    }
  }

  if (behaviors.has('support_relic_spoils')) {
    const slot = findOwnedSlotByBehavior(entity, 'support_relic_spoils');
    const maxCharges = slot?.itemId === '3307' ? 2 : slot?.itemId === '3308' ? 3 : 4;
    const cur = inv.spoilsCharges ?? maxCharges;
    if (cur < maxCharges) {
      inv.spoilsRechargeTimer = (inv.spoilsRechargeTimer ?? 0) + simDt;
      if (inv.spoilsRechargeTimer >= 40) {
        inv.spoilsRechargeTimer -= 40;
        inv.spoilsCharges = cur + 1;
      }
    }
    if (slot && (slot.questProgress ?? 0) >= 500) {
      slot.questCompleted = true;
    }
  }
}

export function stepHealthAndManaRegenPassives(
  entity: GameEntity,
  behaviors: Set<ItemPassiveBehaviorId>,
  world: GameWorld,
  simDt: number,
  currentSimSec: number,
  callbacks: ItemPassiveCallbacks
): void {
  const inv = entity.itemInventory!;

  for (const buff of entity.buffs ?? []) {
    if (buff.id === 'item_pot_health') {
      applyHealing(entity, 10 * simDt);
    } else if (buff.id === 'item_pot_refillable') {
      applyHealing(entity, (125 / 12) * simDt);
    } else if (buff.id === 'item_pot_corrupting') {
      applyHealing(entity, (125 / 12) * simDt);
      if (entity.mana) {
        entity.mana.current = Math.min(entity.mana.max, entity.mana.current + (75 / 12) * simDt);
      }
    } else if (buff.id === 'item_dorans_shield_hot') {
      applyHealing(entity, (40 / 8) * simDt);
    } else if (buff.id === 'item_spectres_cowl_hot') {
      const baseHp5 = entity.stats?.healthRegenPer5s ?? 6;
      applyHealing(entity, ((baseHp5 * 1.5) / 5) * simDt);
    }
  }

  if (
    behaviors.has('warmogs_heart') &&
    entity.health &&
    entity.health.max >= 2000 &&
    currentSimSec - inv.lastDamagedTimeSimSec >= 6
  ) {
    applyHealing(entity, entity.health.max * 0.05 * simDt);
  }

  if (entity.bleedDamagePool && entity.bleedDamagePool.remainingDamage > 0) {
    const remainingWindow = Math.max(simDt, entity.bleedDamagePool.expiresAtSimSec - currentSimSec);
    const tickDmg = Math.min(
      entity.bleedDamagePool.remainingDamage,
      (entity.bleedDamagePool.remainingDamage / remainingWindow) * simDt
    );
    entity.bleedDamagePool.remainingDamage = Math.max(0, entity.bleedDamagePool.remainingDamage - tickDmg);
    if (tickDmg > 0) {
      dealItemDamage(entity, entity, tickDmg, 'true', world, currentSimSec, callbacks, {
        isDoT: true,
      });
    }
  }

  if (behaviors.has('hunter_tooth_nail') && entity.mana && currentSimSec - inv.lastCombatTimeSimSec < 5) {
    entity.mana.current = Math.min(entity.mana.max, entity.mana.current + 4 * simDt);
  }
}

export function stepRighteousGlory(
  entity: GameEntity,
  world: GameWorld,
  currentSimSec: number,
  movedVec: { dx: number; dz: number } | null,
  callbacks: ItemPassiveCallbacks
): void {
  const chaseBuff = entity.buffs?.find(
    (b) => b.id === 'item_righteous_glory_chase' && (b.remainingDuration ?? 1) > 0
  );
  if (!chaseBuff || !entity.position) {
    entity.buffs = (entity.buffs ?? []).filter((b) => b.id !== 'item_righteous_glory_ms');
    return;
  }

  const maxSeekDist = mobaToMeters(2500);
  let movingTowardEnemy = false;
  let nearestEnemyChampDist = Infinity;

  for (const other of world.entities) {
    if (other.team === entity.team || other.deathState?.isDead || !other.position) continue;
    const isEnemyTurret =
      other.objectiveState &&
      (other.objectiveState.type === 'outer_turret' ||
        other.objectiveState.type === 'inhibitor_turret' ||
        other.objectiveState.type === 'nexus_turret');
    if (!other.champion && !isEnemyTurret) continue;

    const dx = other.position.x - entity.position.x;
    const dz = other.position.z - entity.position.z;
    const dist = Math.hypot(dx, dz);
    if (other.champion && dist < nearestEnemyChampDist) {
      nearestEnemyChampDist = dist;
    }
    if (movedVec && dist > 0.05 && dist <= maxSeekDist) {
      const dot = (dx / dist) * movedVec.dx + (dz / dist) * movedVec.dz;
      if (dot > 0.15) {
        movingTowardEnemy = true;
      }
    }
  }

  if (movingTowardEnemy) {
    addOrRefreshBuff(entity, { id: 'item_righteous_glory_ms', duration: 0.35, value: 0.75 });
  } else {
    entity.buffs = (entity.buffs ?? []).filter((b) => b.id !== 'item_righteous_glory_ms');
  }

  const startedAtSimSec = chaseBuff.value ?? currentSimSec;
  const elapsed = currentSimSec - startedAtSimSec;
  const armReady = elapsed >= 0.2;
  const nearEnemyChamp = nearestEnemyChampDist <= mobaToMeters(225);
  const expiringNow = (chaseBuff.remainingDuration ?? 1) <= 0.12;

  if ((armReady && nearEnemyChamp) || expiringNow) {
    entity.buffs = (entity.buffs ?? []).filter(
      (b) => b.id !== 'item_righteous_glory_chase' && b.id !== 'item_righteous_glory_ms'
    );
    const radius = mobaToMeters(450);
    for (const other of world.entities) {
      if (other.champion && other.team !== entity.team && !other.deathState?.isDead && other.position) {
        if (distance2D(entity.position, other.position) <= radius) {
          applyItemSlowCC(other, 0.75, 2.0, entity.id);
        }
      }
    }
    callbacks.onVisualEvent?.({
      type: 'item_active_vfx',
      casterId: entity.id,
      behaviorId: 'active_righteous_glory_shockwave',
      position: { x: entity.position.x, yVisual: entity.position.yVisual ?? 0, z: entity.position.z },
      radius,
      team: entity.team,
    });
  }
}

export function chargeMovementPassives(slots: (InventorySlot | null)[], distanceMeters: number): void {
  const mobaDist = metersToMoba(distanceMeters);
  for (const slot of slots) {
    if (!slot) continue;
    if (slot.itemId === '3742') {
      slot.stacks = Math.min(100, (slot.stacks ?? 0) + mobaDist * 0.04);
    } else {
      const spec = resolveEffectiveMechanics(slot.itemId, ITEM_MECHANICS_BY_ID);
      if (
        spec?.passiveBehaviors?.some(
          (b) =>
            b === 'energized_shard' ||
            b === 'energized_shiv' ||
            b === 'energized_rfc' ||
            b === 'energized_stormrazor' ||
            b === 'echo_proc'
        )
      ) {
        slot.stacks = Math.min(100, (slot.stacks ?? 0) + mobaDist * 0.05);
      }
    }
  }
}

export function stepTearAndRoaTimers(entity: GameEntity, simDt: number): void {
  const inv = entity.itemInventory!;
  const tearSlot = inv.slots.find((s) => s && (s.itemId === '3070' || s.itemId === '3003' || s.itemId === '3004'));
  if (tearSlot) {
    const charges = inv.tearCharges ?? 3;
    if (charges < 3) {
      inv.tearRechargeTimer = (inv.tearRechargeTimer ?? 0) + simDt;
      if (inv.tearRechargeTimer >= 4) {
        inv.tearRechargeTimer -= 4;
        inv.tearCharges = charges + 1;
      }
    }
    if ((tearSlot.stacks ?? 0) >= 750 && (tearSlot.itemId === '3003' || tearSlot.itemId === '3004')) {
      const spec = ITEM_MECHANICS_BY_ID[tearSlot.itemId];
      if (spec?.evolvesToItemId) {
        tearSlot.itemId = spec.evolvesToItemId;
        tearSlot.maxCooldown = ITEM_MECHANICS_BY_ID[tearSlot.itemId]?.active?.cooldownSeconds ?? 0;
        tearSlot.cooldownRemaining = 0;
      }
    }
  }

  const roaSlot = inv.slots.find((s) => s?.itemId === '3027');
  if (roaSlot && (roaSlot.stacks ?? 0) < 10) {
    inv.roaTimer = (inv.roaTimer ?? 0) + simDt;
    if (inv.roaTimer >= 60) {
      inv.roaTimer -= 60;
      roaSlot.stacks = Math.min(10, (roaSlot.stacks ?? 0) + 1);
    }
  }
}

export function stepCombatAuras(
  entity: GameEntity,
  behaviors: Set<ItemPassiveBehaviorId>,
  world: GameWorld,
  simDt: number,
  currentSimSec: number,
  visionManager: VisionManager | null,
  teamVisCache: Partial<Record<'blue' | 'red', ReturnType<VisionManager['computeTeamVisibility']>>>,
  callbacks: ItemPassiveCallbacks
): void {
  const inv = entity.itemInventory!;
  inv.passiveCooldowns = inv.passiveCooldowns ?? {};

  if (behaviors.has('immolate_aura')) {
    const immolateCd = inv.passiveCooldowns['immolate_tick'] ?? 0;
    if (immolateCd <= 0) {
      inv.passiveCooldowns['immolate_tick'] = 1.0;
      const level = entity.progression?.level ?? 1;
      const hasSunfire = hasOwnedItemId(entity, '3068');
      const hasCinderhulk = hasOwnedItemId(entity, '1401') || hasOwnedItemId(entity, '1413');
      const champDmg = hasSunfire ? 25 + level : hasCinderhulk ? 12 + level : 5 + level;
      const bonusPct = hasSunfire ? 1.5 : hasCinderhulk ? 3.0 : 1.5;
      const radius = mobaToMeters(325);

      let burnedAny = false;
      for (const other of world.entities) {
        if (other.id === entity.id || other.team === entity.team || other.deathState?.isDead || !other.position || other.objectiveState) {
          continue;
        }
        if (distance2D(entity.position!, other.position) <= radius) {
          const dmg = other.champion ? champDmg : champDmg * bonusPct;
          dealItemDamage(entity, other, dmg, 'magic', world, currentSimSec, callbacks, { isDoT: true });
          burnedAny = true;
        }
      }
      if (burnedAny) {
        inv.immolateBurningUntilSimSec = currentSimSec + 1.15;
      }
    }
  }

  if (behaviors.has('frozen_heart_aura')) {
    const auraRange = mobaToMeters(700);
    for (const other of world.entities) {
      if (!other.champion || other.team === entity.team || other.deathState?.isDead || !other.position) continue;
      if (distance2D(entity.position!, other.position) <= auraRange) {
        addOrRefreshDebuff(other, {
          id: 'frozen_heart_as_aura',
          duration: 0.5,
          value: 0.15,
          sourceEntityId: entity.id,
        });
      }
    }
  }

  if (
    entity.buffs?.some(
      (b) => b.id === 'item_zekes_storm' && (b.remainingDuration === undefined || b.remainingDuration > 0)
    )
  ) {
    const zekeRadius = mobaToMeters(300);
    for (const other of world.entities) {
      if (!other.champion || other.team === entity.team || other.deathState?.isDead || !other.position) continue;
      if (distance2D(entity.position!, other.position) <= zekeRadius) {
        dealItemDamage(entity, other, 40 * simDt, 'magic', world, currentSimSec, callbacks, {
          isDoT: true,
        });
        applyItemSlowCC(other, 0.2, 1.0, entity.id);
      }
    }
  }

  if (behaviors.has('duskblade_nightstalker') && visionManager && (entity.team === 'blue' || entity.team === 'red')) {
    const opposingTeam = entity.team === 'blue' ? 'red' : 'blue';
    const vis =
      teamVisCache[opposingTeam] ??
      (teamVisCache[opposingTeam] = visionManager.computeTeamVisibility(world, opposingTeam, currentSimSec));
    if (!vis.canSeeEntity(entity)) {
      addOrRefreshBuff(entity, { id: 'item_nightstalker_ready', duration: 5.0 });
    }
  }
}

export function stepPeriodicBurnDebuffs(
  world: GameWorld,
  simDt: number,
  currentSimSec: number,
  callbacks: ItemPassiveCallbacks,
  entityById?: ReadonlyMap<number, GameEntity>
): void {
  for (const target of world.entities) {
    if (!target.activeDebuffs || target.activeDebuffs.length === 0 || target.deathState?.isDead || !target.health) {
      continue;
    }
    for (const debuff of target.activeDebuffs) {
      if (
        debuff.id !== 'liandrys_burn' &&
        debuff.id !== 'challenging_smite_burn' &&
        debuff.id !== 'corrupting_burn'
      ) {
        continue;
      }
      if (debuff.sourceEntityId === undefined) continue;
      const source = entityById
        ? entityById.get(debuff.sourceEntityId)
        : world.entities.find((e: GameEntity) => e.id === debuff.sourceEntityId);
      if (!source) continue;

      debuff.tickTimer = (debuff.tickTimer ?? 0.5) - simDt;
      if (debuff.tickTimer <= 0) {
        debuff.tickTimer += 0.5;
        const dmgType = debuff.id === 'challenging_smite_burn' ? 'true' : 'magic';
        dealItemDamage(source, target, debuff.value, dmgType, world, currentSimSec, callbacks, {
          isDoT: true,
        });
      }
    }
  }
}
