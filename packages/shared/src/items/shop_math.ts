import {
  ActiveElixirState,
  InventorySlot,
  ItemCatalogEntry,
  ItemLimitGroup,
  ItemMechanicsSpec,
  ItemPassiveBehaviorId,
  MAX_ITEM_SLOTS,
  UniqueStatModifierSpec,
} from './types';

export interface EffectiveUniqueStats {
  cooldownReductionPercent: number;
  summonerCooldownReductionPercent: number;
  movementSpeedPercent: number;
  outOfCombatMoveSpeedFlat: number;
  lethality: number;
  armorPenPercent: number;
  magicPenFlat: number;
  magicPenPercent: number;
  lifeStealPercent: number;
  spellVampPercent: number;
  spellVampSingleTargetPercent: number;
  healAndShieldPowerPercent: number;
  tenacityPercent: number;
  slowResistPercent: number;
  critDamageBonusPercent: number;
  abilityPowerMultiplierPercent: number;
  bonusAttackDamagePercentBase: number;
  aweManaToApPercent: number;
  aweManaToAdPercent: number;
  aweManaRefundPercent: number;
  harmonyHpRegenFromManaRegen: boolean;
  dissonanceManaRegenToAp: boolean;
}

export interface PurchasePlanSuccess {
  ok: true;
  itemId: string;
  goldCost: number;
  consumedSlotIndices: number[];
  targetSlotIndex: number;
  stacksIntoExistingSlot: boolean;
  autoConsumeElixir: boolean;
}

export interface PurchasePlanFailure {
  ok: false;
  reason: string;
}

export type PurchasePlanResult = PurchasePlanSuccess | PurchasePlanFailure;

const resolvedMechanicsCache = new WeakMap<
  Readonly<Record<string, ItemMechanicsSpec>>,
  Map<string, ItemMechanicsSpec | undefined>
>();

/**
 * Merges inherited item mechanics (e.g. Smite enchantments inheriting Stalker's/Skirmisher's Blade).
 * Results are memoized per mechanics registry instance for O(1) hot-path lookups.
 */
export function resolveEffectiveMechanics(
  itemId: string,
  mechanicsById: Readonly<Record<string, ItemMechanicsSpec>>,
  visited?: Set<string>
): ItemMechanicsSpec | undefined {
  let cache = resolvedMechanicsCache.get(mechanicsById);
  if (!visited && cache?.has(itemId)) {
    return cache.get(itemId);
  }

  const activeVisited = visited ?? new Set<string>();
  if (activeVisited.has(itemId)) return undefined;
  const spec = mechanicsById[itemId];
  if (!spec) {
    if (!visited) {
      if (!cache) {
        cache = new Map();
        resolvedMechanicsCache.set(mechanicsById, cache);
      }
      cache.set(itemId, undefined);
    }
    return undefined;
  }

  let resolved: ItemMechanicsSpec;
  if (!spec.inheritsMechanicsFromIds || spec.inheritsMechanicsFromIds.length === 0) {
    resolved = spec;
  } else {
    activeVisited.add(itemId);
    const passiveSet = new Set<ItemPassiveBehaviorId>(spec.passiveBehaviors ?? []);
    const uniqueMap = new Map<string, UniqueStatModifierSpec>();
    let limitGroup = spec.limitGroup;

    for (const parentId of spec.inheritsMechanicsFromIds) {
      const parent = resolveEffectiveMechanics(parentId, mechanicsById, activeVisited);
      if (!parent) continue;
      if (!limitGroup && parent.limitGroup) limitGroup = parent.limitGroup;
      for (const p of parent.passiveBehaviors ?? []) passiveSet.add(p);
      for (const u of parent.uniqueStats ?? []) uniqueMap.set(u.groupId, u);
    }
    for (const u of spec.uniqueStats ?? []) uniqueMap.set(u.groupId, u);

    resolved = {
      ...spec,
      limitGroup,
      passiveBehaviors: Array.from(passiveSet),
      uniqueStats: Array.from(uniqueMap.values()),
    };
  }

  if (!visited) {
    if (!cache) {
      cache = new Map();
      resolvedMechanicsCache.set(mechanicsById, cache);
    }
    cache.set(itemId, resolved);
  }
  return resolved;
}

const equivalentIdCache = new WeakMap<
  Readonly<Record<string, ItemCatalogEntry>>,
  Map<string, string[]>
>();

/**
 * Returns all catalog item IDs equivalent to `componentId` for recipe matching & shop discounts
 * using `identicalShoppingWiseItems` metadata from the JSON catalog.
 */
export function getEquivalentItemIds(
  componentId: string,
  catalog: Readonly<Record<string, ItemCatalogEntry>>
): string[] {
  let cache = equivalentIdCache.get(catalog);
  if (!cache) {
    cache = new Map();
    for (const entry of Object.values(catalog)) {
      const group = new Set<string>([entry.id, ...(entry.identicalShoppingWiseItems ?? [])]);
      for (const peerId of group) {
        const existing = cache.get(peerId) ?? [peerId];
        for (const memberId of group) {
          if (!existing.includes(memberId)) existing.push(memberId);
        }
        cache.set(peerId, existing);
      }
    }
    equivalentIdCache.set(catalog, cache);
  }
  return cache.get(componentId) ?? [componentId];
}

function collectComponentDiscount(
  targetChildIds: readonly string[],
  slots: readonly (InventorySlot | null)[],
  availablePerSlot: number[],
  consumedSlotIndices: number[],
  catalog: Readonly<Record<string, ItemCatalogEntry>>
): number {
  let discount = 0;
  const sortedChildren = [...targetChildIds].sort(
    (a, b) => (catalog[b]?.gold.total ?? 0) - (catalog[a]?.gold.total ?? 0)
  );

  for (const childId of sortedChildren) {
    const childEntry = catalog[childId];
    if (!childEntry) continue;

    const acceptableIds = getEquivalentItemIds(childId, catalog);
    const matchingSlotIndex = slots.findIndex(
      (slot, idx) =>
        slot !== null &&
        (availablePerSlot[idx] ?? 0) > 0 &&
        acceptableIds.includes(slot.itemId)
    );

    if (matchingSlotIndex !== -1) {
      availablePerSlot[matchingSlotIndex] = (availablePerSlot[matchingSlotIndex] ?? 0) - 1;
      consumedSlotIndices.push(matchingSlotIndex);
      discount += childEntry.gold.total;
      continue;
    }

    if (childEntry.childItemIds.length > 0) {
      discount += collectComponentDiscount(
        childEntry.childItemIds,
        slots,
        availablePerSlot,
        consumedSlotIndices,
        catalog
      );
    }
  }

  return discount;
}

function formatLimitGroupLabel(limitGroup: ItemLimitGroup): string {
  switch (limitGroup) {
    case 'boots':
      return 'Boots';
    case 'jungle_or_gold_income':
      return 'Jungle or Gold Income';
    case 'tear':
      return 'Tear of the Goddess';
    case 'healing_potion':
      return 'Healing Potion';
    case 'elixir':
      return 'Elixir';
    case 'stopwatch_owned':
      return 'Stopwatch';
  }
}

/**
 * Computes exact component discount, consumed component slots, limit checks, and final purchase cost.
 */
export function computePurchasePlan(params: {
  itemId: string;
  currentSlots: readonly (InventorySlot | null)[];
  activeElixir: ActiveElixirState | null;
  currentGold: number;
  championLevel: number;
  catalog: Readonly<Record<string, ItemCatalogEntry>>;
  mechanicsById: Readonly<Record<string, ItemMechanicsSpec>>;
}): PurchasePlanResult {
  const { itemId, currentSlots, currentGold, championLevel, catalog, mechanicsById } = params;
  const entry = catalog[itemId];
  if (!entry) {
    return { ok: false, reason: 'Item does not exist in catalog.' };
  }
  if (!entry.gold.purchasable) {
    return { ok: false, reason: 'This item cannot be purchased directly.' };
  }

  const spec = resolveEffectiveMechanics(itemId, mechanicsById);
  const reqLevel = entry.requiredLevel ?? spec?.requiredLevel ?? 1;
  if (championLevel < reqLevel) {
    return { ok: false, reason: `Requires champion level ${reqLevel}.` };
  }

  if (spec?.autoConsumeOnPurchase && currentSlots.every((slot) => slot !== null)) {
    if (currentGold < entry.gold.total) {
      return { ok: false, reason: 'Insufficient gold.' };
    }
    return {
      ok: true,
      itemId,
      goldCost: entry.gold.total,
      consumedSlotIndices: [],
      targetSlotIndex: -1,
      stacksIntoExistingSlot: false,
      autoConsumeElixir: true,
    };
  }

  const availablePerSlot = currentSlots.map((slot) => (slot ? slot.quantity : 0));
  const consumedSlotIndices: number[] = [];
  const discount = collectComponentDiscount(
    entry.childItemIds,
    currentSlots,
    availablePerSlot,
    consumedSlotIndices,
    catalog
  );

  const goldCost = Math.max(0, entry.gold.total - discount);
  if (currentGold < goldCost) {
    return { ok: false, reason: 'Insufficient gold.' };
  }

  const consumedSet = new Set(consumedSlotIndices);

  if (spec?.maxStackCount && spec.maxStackCount > 1) {
    const existingIdx = currentSlots.findIndex(
      (slot, idx) => !consumedSet.has(idx) && slot?.itemId === itemId
    );
    if (existingIdx !== -1) {
      const existingSlot = currentSlots[existingIdx];
      if (existingSlot && existingSlot.quantity >= spec.maxStackCount) {
        return { ok: false, reason: `Maximum stack (${spec.maxStackCount}) reached.` };
      }
      return {
        ok: true,
        itemId,
        goldCost,
        consumedSlotIndices,
        targetSlotIndex: existingIdx,
        stacksIntoExistingSlot: true,
        autoConsumeElixir: false,
      };
    }
  }

  if (spec?.limitGroup) {
    const conflictingSlot = currentSlots.find((slot, idx) => {
      if (!slot || consumedSet.has(idx)) return false;
      const otherSpec = resolveEffectiveMechanics(slot.itemId, mechanicsById);
      return otherSpec?.limitGroup === spec.limitGroup;
    });
    if (conflictingSlot) {
      return {
        ok: false,
        reason: `Limited to 1 ${formatLimitGroupLabel(spec.limitGroup)} item.`,
      };
    }
  }

  // Pick destination slot: reuse first consumed component slot, else first empty slot
  consumedSlotIndices.sort((a, b) => a - b);
  let targetSlotIndex = consumedSlotIndices[0] ?? -1;
  if (targetSlotIndex === -1) {
    targetSlotIndex = currentSlots.findIndex((slot, idx) => slot === null && !consumedSet.has(idx));
  }

  if (targetSlotIndex === -1 || targetSlotIndex >= MAX_ITEM_SLOTS) {
    return { ok: false, reason: 'Inventory is full (6 slots).' };
  }

  return {
    ok: true,
    itemId,
    goldCost,
    consumedSlotIndices,
    targetSlotIndex,
    stacksIntoExistingSlot: false,
    autoConsumeElixir: false,
  };
}

const UNIQUE_NUMERIC_KEYS = [
  'cooldownReductionPercent',
  'summonerCooldownReductionPercent',
  'movementSpeedPercent',
  'outOfCombatMoveSpeedFlat',
  'lethality',
  'armorPenPercent',
  'magicPenFlat',
  'magicPenPercent',
  'lifeStealPercent',
  'spellVampPercent',
  'spellVampSingleTargetPercent',
  'healAndShieldPowerPercent',
  'tenacityPercent',
  'slowResistPercent',
  'critDamageBonusPercent',
  'abilityPowerMultiplierPercent',
  'bonusAttackDamagePercentBase',
  'aweManaToApPercent',
  'aweManaToAdPercent',
  'aweManaRefundPercent',
] as const;

const UNIQUE_ADDITIVE_KEYS = [
  'cooldownReductionPercent',
  'summonerCooldownReductionPercent',
  'movementSpeedPercent',
  'outOfCombatMoveSpeedFlat',
  'lethality',
  'armorPenPercent',
  'magicPenFlat',
  'magicPenPercent',
  'lifeStealPercent',
  'spellVampPercent',
  'spellVampSingleTargetPercent',
  'healAndShieldPowerPercent',
  'critDamageBonusPercent',
  'abilityPowerMultiplierPercent',
  'bonusAttackDamagePercentBase',
  'aweManaToApPercent',
  'aweManaToAdPercent',
] as const;

/**
 * Deduplicates UNIQUE stats across inventory slots by groupId and enforces Dissonance disabling Harmony.
 */
export function computeEffectiveUniqueStats(
  slots: readonly (InventorySlot | null)[],
  mechanicsById: Readonly<Record<string, ItemMechanicsSpec>>
): EffectiveUniqueStats {
  const byGroup = new Map<string, UniqueStatModifierSpec>();

  for (const slot of slots) {
    if (!slot) continue;
    const spec = resolveEffectiveMechanics(slot.itemId, mechanicsById);
    for (const u of spec?.uniqueStats ?? []) {
      const prev = byGroup.get(u.groupId);
      if (!prev) {
        byGroup.set(u.groupId, { ...u });
        continue;
      }
      const merged: UniqueStatModifierSpec = {
        groupId: u.groupId,
        harmonyHpRegenFromManaRegen:
          Boolean(prev.harmonyHpRegenFromManaRegen) || Boolean(u.harmonyHpRegenFromManaRegen),
        dissonanceManaRegenToAp:
          Boolean(prev.dissonanceManaRegenToAp) || Boolean(u.dissonanceManaRegenToAp),
      };
      for (const key of UNIQUE_NUMERIC_KEYS) {
        merged[key] = maxOpt(prev[key], u[key]);
      }
      byGroup.set(u.groupId, merged);
    }
  }

  const acc: EffectiveUniqueStats = {
    cooldownReductionPercent: 0,
    summonerCooldownReductionPercent: 0,
    movementSpeedPercent: 0,
    outOfCombatMoveSpeedFlat: 0,
    lethality: 0,
    armorPenPercent: 0,
    magicPenFlat: 0,
    magicPenPercent: 0,
    lifeStealPercent: 0,
    spellVampPercent: 0,
    spellVampSingleTargetPercent: 0,
    healAndShieldPowerPercent: 0,
    tenacityPercent: 0,
    slowResistPercent: 0,
    critDamageBonusPercent: 0,
    abilityPowerMultiplierPercent: 0,
    bonusAttackDamagePercentBase: 0,
    aweManaToApPercent: 0,
    aweManaToAdPercent: 0,
    aweManaRefundPercent: 0,
    harmonyHpRegenFromManaRegen: false,
    dissonanceManaRegenToAp: false,
  };

  for (const mod of byGroup.values()) {
    for (const key of UNIQUE_ADDITIVE_KEYS) {
      acc[key] += mod[key] ?? 0;
    }
    acc.slowResistPercent = Math.max(acc.slowResistPercent, mod.slowResistPercent ?? 0);
    acc.aweManaRefundPercent = Math.max(acc.aweManaRefundPercent, mod.aweManaRefundPercent ?? 0);
    if (mod.tenacityPercent) {
      const existingFrac = acc.tenacityPercent / 100;
      const incomingFrac = mod.tenacityPercent / 100;
      acc.tenacityPercent = (1 - (1 - existingFrac) * (1 - incomingFrac)) * 100;
    }
    if (mod.harmonyHpRegenFromManaRegen) acc.harmonyHpRegenFromManaRegen = true;
    if (mod.dissonanceManaRegenToAp) acc.dissonanceManaRegenToAp = true;
  }

  // Athene's Dissonance disables Harmony passive
  if (acc.dissonanceManaRegenToAp) {
    acc.harmonyHpRegenFromManaRegen = false;
  }

  return acc;
}

function maxOpt(a?: number, b?: number): number | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return Math.max(a, b);
}

/**
 * Checks whether an owned inventory contains a specific passive behavior ID.
 */
export function hasItemPassive(
  slots: readonly (InventorySlot | null)[],
  behaviorId: ItemPassiveBehaviorId,
  mechanicsById: Readonly<Record<string, ItemMechanicsSpec>>
): boolean {
  for (const slot of slots) {
    if (!slot) continue;
    const spec = resolveEffectiveMechanics(slot.itemId, mechanicsById);
    if (spec?.passiveBehaviors?.includes(behaviorId)) return true;
  }
  return false;
}

const STACK_COUNTER_BEHAVIORS = new Set<ItemPassiveBehaviorId>([
  'tear_mana_charge',
  'rod_of_ages_growth',
  'jaurims_stack',
  'seekers_stack',
  'dead_mans_momentum',
  'energized_shard',
  'energized_shiv',
  'energized_rfc',
  'energized_stormrazor',
  'echo_proc',
  'spellbinder_charge',
  'athe_unholy_grail',
  'haunting_madness',
]);

const QUEST_COUNTER_BEHAVIORS = new Set<ItemPassiveBehaviorId>([
  'cull_minion_bounty',
  'support_coin_favor',
  'support_relic_spoils',
  'support_spellthief_tribute',
]);

export function doesItemTrackStacks(spec?: ItemMechanicsSpec): boolean {
  return Boolean(spec?.passiveBehaviors?.some((b) => STACK_COUNTER_BEHAVIORS.has(b)));
}

export function doesItemTrackQuest(spec?: ItemMechanicsSpec): boolean {
  return Boolean(spec?.passiveBehaviors?.some((b) => QUEST_COUNTER_BEHAVIORS.has(b)));
}
