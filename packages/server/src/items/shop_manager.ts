import { getChampionArchetype, ITEM_CATALOG_BY_ID, ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import {
  applyComputedChampionStats,
  computePurchasePlan,
  createInitialItemInventory,
  distance2D,
  doesItemTrackQuest,
  doesItemTrackStacks,
  GameEntity,
  GameWorld,
  hasItemPassive,
  InventorySlot,
  isPointOnAlliedFountain,
  MapDefinition,
  mobaToMeters,
  resolveEffectiveMechanics,
  ShopActionResult,
} from '@zoonexus/shared';

function cloneSlots(slots: readonly (InventorySlot | null)[]): (InventorySlot | null)[] {
  return slots.map((slot) => (slot ? { ...slot } : null));
}

function isChampionNearAnyTurret(entity: GameEntity, world?: GameWorld): boolean {
  if (!world || !entity.position) return false;
  const maxDistMeters = mobaToMeters(550);
  for (const other of world.entities) {
    if (!other.objectiveState || !other.position) continue;
    const isTurret =
      other.objectiveState.type === 'outer_turret' ||
      other.objectiveState.type === 'inhibitor_turret' ||
      other.objectiveState.type === 'nexus_turret';
    if (!isTurret) continue;
    if (other.team !== entity.team && !other.objectiveState.destroyed) continue;
    if (distance2D(entity.position, other.position) <= maxDistMeters) {
      return true;
    }
  }
  return false;
}

export class ShopManager {
  /**
   * Players may browse the shop anytime, but may only buy, sell, or undo while
   * on their allied fountain or dead.
   */
  public isEligibleToTransact(entity: GameEntity, map: MapDefinition): boolean {
    if (!entity.champion) return false;
    if (entity.deathState?.isDead) return true;
    if (!entity.position) return false;
    const team = entity.team === 'red' ? 'red' : 'blue';
    return isPointOnAlliedFountain({ x: entity.position.x, z: entity.position.z }, team, map);
  }

  public recalculateStats(
    entity: GameEntity,
    world?: GameWorld,
    currentSimSec = 0
  ): void {
    if (!entity.champion || entity.champion.isPracticeDummy) return;
    const slots = entity.itemInventory?.slots ?? [];
    const hasPointRunner = hasItemPassive(slots, 'point_runner', ITEM_MECHANICS_BY_ID);
    applyComputedChampionStats({
      entity,
      archetype: getChampionArchetype(entity.champion.championId),
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
      context: {
        currentSimSec,
        world,
        isNearTurret: hasPointRunner ? isChampionNearAnyTurret(entity, world) : false,
      },
    });
  }

  public buyItem(
    entity: GameEntity,
    itemId: string,
    world: GameWorld | undefined,
    map: MapDefinition,
    currentSimSec: number
  ): ShopActionResult {
    if (!this.isEligibleToTransact(entity, map)) {
      return { ok: false, reason: 'You must be on the allied fountain or dead to purchase items.' };
    }
    if (!entity.wallet) {
      return { ok: false, reason: 'Champion has no wallet.' };
    }

    entity.itemInventory = entity.itemInventory ?? createInitialItemInventory();
    const inv = entity.itemInventory;
    const level = entity.progression?.level ?? 1;

    const plan = computePurchasePlan({
      itemId,
      currentSlots: inv.slots,
      activeElixir: inv.activeElixir,
      currentGold: entity.wallet.currentGold,
      championLevel: level,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });

    if (!plan.ok) {
      return { ok: false, reason: plan.reason };
    }

    inv.undoStack.push({
      action: 'buy',
      itemId,
      goldDelta: -plan.goldCost,
      previousSlots: cloneSlots(inv.slots),
      previousElixir: inv.activeElixir ? { ...inv.activeElixir } : null,
    });
    if (inv.undoStack.length > 20) inv.undoStack.shift();

    entity.wallet.currentGold -= plan.goldCost;

    const spec = resolveEffectiveMechanics(itemId, ITEM_MECHANICS_BY_ID);

    if (plan.autoConsumeElixir) {
      inv.activeElixir = {
        itemId,
        durationSec: 180,
        expiresAtSimSec: currentSimSec + 180,
      };
      this.recalculateStats(entity, world, currentSimSec);
      return { ok: true, spentGold: plan.goldCost };
    }

    // Preserve accumulated stacks when upgrading Tear -> Manamune/Archangel or Seeker's -> Wooglet's
    let preservedStacks = 0;
    for (const consumedIdx of plan.consumedSlotIndices) {
      const consumed = inv.slots[consumedIdx];
      if (consumed?.itemId === '3070' && (itemId === '3003' || itemId === '3004')) {
        preservedStacks = Math.max(preservedStacks, consumed.stacks ?? 0);
      }
      if (consumed && spec?.limitGroup === 'jungle_or_gold_income') {
        preservedStacks = Math.max(preservedStacks, consumed.questProgress ?? 0);
      }
      inv.slots[consumedIdx] = null;
    }

    if (plan.stacksIntoExistingSlot) {
      const existing = inv.slots[plan.targetSlotIndex];
      if (existing) {
        existing.quantity += 1;
      }
    } else {
      const maxCd = spec?.active?.cooldownSeconds ?? 0;
      const tracksStacks = doesItemTrackStacks(spec);
      const tracksQuest = doesItemTrackQuest(spec);
      const newSlot: InventorySlot = {
        itemId,
        quantity: 1,
        charges: spec?.maxCharges,
        stacks: tracksStacks ? preservedStacks : undefined,
        questProgress: tracksQuest ? preservedStacks : undefined,
        cooldownRemaining: 0,
        maxCooldown: maxCd,
      };
      inv.slots[plan.targetSlotIndex] = newSlot;
    }

    if (itemId === '3102') {
      entity.spellShield = { sourceItemId: '3102', expiresAtSimSec: 1e12 };
    }

    this.recalculateStats(entity, world, currentSimSec);
    return { ok: true, spentGold: plan.goldCost };
  }

  public sellItem(
    entity: GameEntity,
    slotIndex: number,
    world: GameWorld | undefined,
    map: MapDefinition,
    currentSimSec: number
  ): ShopActionResult {
    if (!this.isEligibleToTransact(entity, map)) {
      return { ok: false, reason: 'You must be on the allied fountain or dead to sell items.' };
    }
    if (!entity.wallet || !entity.itemInventory) {
      return { ok: false, reason: 'Invalid inventory.' };
    }
    if (slotIndex < 0 || slotIndex >= entity.itemInventory.slots.length) {
      return { ok: false, reason: 'Invalid inventory slot.' };
    }

    const slot = entity.itemInventory.slots[slotIndex];
    if (!slot) {
      return { ok: false, reason: 'Inventory slot is empty.' };
    }

    const entry = ITEM_CATALOG_BY_ID[slot.itemId];
    const refund = entry?.gold.sell ?? 0;

    entity.itemInventory.undoStack.push({
      action: 'sell',
      itemId: slot.itemId,
      goldDelta: refund,
      previousSlots: cloneSlots(entity.itemInventory.slots),
      previousElixir: entity.itemInventory.activeElixir
        ? { ...entity.itemInventory.activeElixir }
        : null,
    });
    if (entity.itemInventory.undoStack.length > 20) entity.itemInventory.undoStack.shift();

    entity.wallet.currentGold += refund;

    if (slot.quantity > 1) {
      slot.quantity -= 1;
    } else {
      if (slot.itemId === '3102' && entity.spellShield?.sourceItemId === '3102') {
        entity.spellShield = undefined;
      }
      if (slot.itemId === '3050') {
        entity.itemInventory.partnerEntityId = undefined;
      }
      if (slot.itemId === '3109') {
        entity.itemInventory.knightVowTargetId = undefined;
      }
      entity.itemInventory.slots[slotIndex] = null;
    }

    this.recalculateStats(entity, world, currentSimSec);
    return { ok: true, refundedGold: refund };
  }

  public undoLastTransaction(
    entity: GameEntity,
    world: GameWorld | undefined,
    map: MapDefinition,
    currentSimSec: number
  ): ShopActionResult {
    if (!this.isEligibleToTransact(entity, map)) {
      return { ok: false, reason: 'You must be on the allied fountain or dead to undo.' };
    }
    const inv = entity.itemInventory;
    if (!inv || !entity.wallet || inv.undoStack.length === 0) {
      return { ok: false, reason: 'Nothing to undo.' };
    }

    const last = inv.undoStack.pop()!;
    inv.slots = cloneSlots(last.previousSlots);
    inv.activeElixir = last.previousElixir ? { ...last.previousElixir } : null;
    entity.wallet.currentGold = Math.max(0, entity.wallet.currentGold - last.goldDelta);

    const stillHasBanshees = inv.slots.some((s) => s?.itemId === '3102');
    if (!stillHasBanshees && entity.spellShield?.sourceItemId === '3102') {
      entity.spellShield = undefined;
    }

    this.recalculateStats(entity, world, currentSimSec);
    return { ok: true };
  }

  public swapSlots(entity: GameEntity, fromSlot: number, toSlot: number): boolean {
    const inv = entity.itemInventory;
    if (!inv) return false;
    if (fromSlot < 0 || fromSlot >= inv.slots.length || toSlot < 0 || toSlot >= inv.slots.length) {
      return false;
    }
    if (fromSlot === toSlot) return true;
    const temp = inv.slots[fromSlot] ?? null;
    inv.slots[fromSlot] = inv.slots[toSlot] ?? null;
    inv.slots[toSlot] = temp;
    return true;
  }

  public rechargeFountainItems(entity: GameEntity): void {
    const inv = entity.itemInventory;
    if (!inv) return;
    for (const slot of inv.slots) {
      if (!slot) continue;
      const spec = resolveEffectiveMechanics(slot.itemId, ITEM_MECHANICS_BY_ID);
      if (spec?.refillsAtFountain && spec.maxCharges !== undefined) {
        slot.charges = spec.maxCharges;
      }
    }
  }

  public clearUndoHistory(entity: GameEntity): void {
    if (entity.itemInventory && entity.itemInventory.undoStack.length > 0) {
      entity.itemInventory.undoStack = [];
    }
  }
}
