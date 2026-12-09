import { ChampionArchetypeDefinition, computeChampionStats, ComputedChampionStats } from '../archetypes/types';
import { EntityStats } from '../combat/types';
import { mobaToMeters } from '../config';
import { GameEntity, GameWorld } from '../ecs/types';
import { distance2D } from '../math/vector2d';
import { calculateDecayingBuffValue, calculateDecayingSlow } from '../spells/spell_math';
import { ITEM_ID } from './item_ids';
import { computeEffectiveUniqueStats, EffectiveUniqueStats, resolveEffectiveMechanics } from './shop_math';
import {
  InventorySlot,
  ItemCatalogEntry,
  ItemInventoryComponent,
  ItemMechanicsSpec,
  ItemPassiveBehaviorId,
} from './types';

export interface StatCalculationContext {
  currentSimSec?: number;
  world?: GameWorld;
  isNearTurret?: boolean;
  nearbyEnemyChampions?: number;
  teamControlledAltars?: number;
}

export interface FullComputedChampionStats extends EntityStats {
  level: number;
  maxHealth: number;
  maxMana: number;
  pathingRadius: number;
  bonusHealth: number;
  bonusAttackDamage: number;
  baseAttackDamage: number;
  isOutOfCombat: boolean;
}

const MOBILITY_BOOTS_ITEM_ID = '3117';
const TEAR_STACKING_ITEM_IDS = new Set<string>([
  ITEM_ID.TEAR_OF_THE_GODDESS,
  ITEM_ID.ARCHANGELS_STAFF,
  ITEM_ID.MANAMUNE,
]);
const OOC_THRESHOLD_SECONDS = 5;
const NEARBY_ENEMY_RANGE_METERS = 17;
const MS_SOFT_CAP_1 = 415;
const MS_SOFT_CAP_2 = 490;
const MS_MIN = 110;
const ATTACK_SPEED_CAP = 2.5;
const CDR_CAP = 0.4;
const PERCENT_PEN_CAP = 0.65;
const ROA_MAX_STACKS = 10;
const JAURIM_MAX_STACKS = 20;
const SEEKER_MAX_STACKS = 30;
const TEAR_MAX_MANA = 750;
const DMP_MAX_STACKS = 100;
const DMP_MAX_MS = 60;

interface StatAccumulator {
  bonusHealth: number;
  bonusHealthPercent: number;
  bonusMana: number;
  bonusAd: number;
  abilityPower: number;
  bonusArmor: number;
  bonusMr: number;
  bonusAsPercent: number;
  critChancePercent: number;
  baseHpRegenPercent: number;
  baseMpRegenPercent: number;
  flatHpRegenPer5: number;
  flatMpRegenPer5: number;
  flatMsFromNonBoots: number;
  bestBootsFlatMs: number;
  percentMsFromItems: number;
  flatCdrFromItems: number;
  flatMagicPenFromItems: number;
  lifeStealPercent: number;
  goldPer10s: number;
  ownedBehaviors: Set<ItemPassiveBehaviorId>;
  hasFullRfc: boolean;
  elixirTenacityFrac: number;
  physicalVampVsChampions: number;
  bonusRange: number;
  buffPercentMs: number;
  buffFlatMs: number;
  buffAsPercent: number;
  buffArmor: number;
  buffMr: number;
  buffOmnivamp: number;
  gargoyleHpMultiplier: number;
  gargoyleDamagePenalty: number;
}

function applyMoveSpeedSoftCap(rawMs: number): number {
  if (rawMs <= MS_SOFT_CAP_1) return Math.max(MS_MIN, rawMs);
  if (rawMs <= MS_SOFT_CAP_2) return MS_SOFT_CAP_1 + (rawMs - MS_SOFT_CAP_1) * 0.8;
  return MS_SOFT_CAP_1 + (MS_SOFT_CAP_2 - MS_SOFT_CAP_1) * 0.8 + (rawMs - MS_SOFT_CAP_2) * 0.5;
}

function countNearbyEnemyChampions(entity: GameEntity, world?: GameWorld, rangeM = NEARBY_ENEMY_RANGE_METERS): number {
  if (!world || !entity.position) return 0;
  let count = 0;
  for (const other of world.entities) {
    if (other.id === entity.id || !other.champion || other.team === entity.team) continue;
    if (other.deathState?.isDead || !other.position) continue;
    if (distance2D(entity.position, other.position) <= rangeM) {
      count += 1;
    }
  }
  return count;
}

function countTeamControlledAltars(entity: GameEntity, world?: GameWorld): number {
  if (!world || !entity.team || entity.team === 'neutral') return 0;
  let count = 0;
  for (const other of world.entities) {
    if (other.altarState?.controllingTeam === entity.team) count += 1;
  }
  return count;
}

function accumulateItemAndStackBonuses(
  slots: readonly (InventorySlot | null)[],
  catalog: Readonly<Record<string, ItemCatalogEntry>>,
  mechanicsById: Readonly<Record<string, ItemMechanicsSpec>>,
  unique: EffectiveUniqueStats,
  isOutOfCombat: boolean
): StatAccumulator {
  const acc: StatAccumulator = {
    bonusHealth: 0,
    bonusHealthPercent: 0,
    bonusMana: 0,
    bonusAd: 0,
    abilityPower: 0,
    bonusArmor: 0,
    bonusMr: 0,
    bonusAsPercent: 0,
    critChancePercent: 0,
    baseHpRegenPercent: 0,
    baseMpRegenPercent: 0,
    flatHpRegenPer5: 0,
    flatMpRegenPer5: 0,
    flatMsFromNonBoots: 0,
    bestBootsFlatMs: 0,
    percentMsFromItems: unique.movementSpeedPercent,
    flatCdrFromItems: unique.cooldownReductionPercent,
    flatMagicPenFromItems: unique.magicPenFlat,
    lifeStealPercent: unique.lifeStealPercent,
    goldPer10s: 0,
    ownedBehaviors: new Set<ItemPassiveBehaviorId>(),
    hasFullRfc: false,
    elixirTenacityFrac: 0,
    physicalVampVsChampions: 0,
    bonusRange: 0,
    buffPercentMs: 0,
    buffFlatMs: 0,
    buffAsPercent: 0,
    buffArmor: 0,
    buffMr: 0,
    buffOmnivamp: 0,
    gargoyleHpMultiplier: 1,
    gargoyleDamagePenalty: 0,
  };

  for (const slot of slots) {
    if (!slot) continue;
    const spec = resolveEffectiveMechanics(slot.itemId, mechanicsById);
    for (const b of spec?.passiveBehaviors ?? []) {
      acc.ownedBehaviors.add(b);
      if (b === 'energized_rfc' && (slot.stacks ?? 0) >= 100) {
        acc.hasFullRfc = true;
      }
    }
    const entry = catalog[slot.itemId];
    if (!entry) continue;
    const qty = Math.max(1, slot.quantity);
    const s = entry.stats;

    acc.bonusHealth += (s.health ?? 0) * qty;
    acc.bonusHealthPercent += (s.bonusHealthPercent ?? 0) * qty;
    acc.bonusMana += (s.mana ?? 0) * qty;
    acc.bonusAd += (s.attackDamage ?? 0) * qty;
    acc.abilityPower += (s.abilityPower ?? 0) * qty;
    acc.bonusArmor += (s.armor ?? 0) * qty;
    acc.bonusMr += (s.magicResist ?? 0) * qty;
    acc.bonusAsPercent += (s.attackSpeedPercent ?? 0) * qty;
    acc.critChancePercent += (s.critChancePercent ?? 0) * qty;
    acc.baseHpRegenPercent += (s.baseHealthRegenPercent ?? 0) * qty;
    acc.baseMpRegenPercent += (s.baseManaRegenPercent ?? 0) * qty;
    acc.flatHpRegenPer5 += (s.flatHealthRegenPerSec ?? 0) * 5 * qty;
    acc.flatMpRegenPer5 += (s.manaPer5Seconds ?? 0) * qty;
    acc.goldPer10s += (s.goldPer10Seconds ?? 0) * qty;

    if (!spec?.uniqueStats?.some((u) => u.cooldownReductionPercent !== undefined)) {
      acc.flatCdrFromItems += (s.cooldownReductionPercent ?? 0) * qty;
    }
    if (!spec?.uniqueStats?.some((u) => u.movementSpeedPercent !== undefined)) {
      acc.percentMsFromItems += (s.movementSpeedPercent ?? 0) * qty;
    }
    if (!spec?.uniqueStats?.some((u) => u.magicPenFlat !== undefined)) {
      acc.flatMagicPenFromItems += (s.magicPenetrationFlat ?? 0) * qty;
    }
    if (!spec?.uniqueStats?.some((u) => u.lifeStealPercent !== undefined)) {
      acc.lifeStealPercent += (s.lifeStealPercent ?? 0) * qty;
    }

    const rawMsFlat = s.movementSpeedFlat ?? 0;
    if (spec?.limitGroup === 'boots') {
      const effectiveBootMs =
        slot.itemId === MOBILITY_BOOTS_ITEM_ID && !isOutOfCombat
          ? Math.max(0, rawMsFlat - 90)
          : rawMsFlat;
      acc.bestBootsFlatMs = Math.max(acc.bestBootsFlatMs, effectiveBootMs);
    } else {
      acc.flatMsFromNonBoots += rawMsFlat * qty;
    }

    const stacks = slot.stacks ?? 0;
    if (stacks <= 0) continue;
    if (slot.itemId === ITEM_ID.ROD_OF_AGES) {
      const capped = Math.min(ROA_MAX_STACKS, stacks);
      acc.bonusHealth += capped * 20;
      acc.bonusMana += capped * 10;
      acc.abilityPower += capped * 4;
    } else if (slot.itemId === ITEM_ID.JAUFIMS_FIST) {
      acc.bonusHealth += Math.min(JAURIM_MAX_STACKS, stacks) * 5;
    } else if (slot.itemId === ITEM_ID.SEEKERS_ARMGUARD) {
      const capped = Math.min(SEEKER_MAX_STACKS, stacks);
      acc.abilityPower += capped * 0.5;
      acc.bonusArmor += capped * 0.5;
    } else if (TEAR_STACKING_ITEM_IDS.has(slot.itemId)) {
      acc.bonusMana += Math.min(TEAR_MAX_MANA, stacks);
    } else if (slot.itemId === ITEM_ID.DEAD_MANS_PLATE) {
      acc.flatMsFromNonBoots += DMP_MAX_MS * (Math.min(DMP_MAX_STACKS, stacks) / DMP_MAX_STACKS);
    }
  }

  return acc;
}

function applyElixirBonuses(
  inv: ItemInventoryComponent | undefined,
  acc: StatAccumulator,
  currentSimSec: number
): void {
  if (!inv?.activeElixir || inv.activeElixir.expiresAtSimSec <= currentSimSec) return;
  switch (inv.activeElixir.itemId) {
    case ITEM_ID.ELIXIR_OF_IRON:
      acc.bonusHealth += 300;
      acc.elixirTenacityFrac = 0.25;
      break;
    case ITEM_ID.ELIXIR_OF_SORCERY:
      acc.abilityPower += 50;
      acc.flatMpRegenPer5 += 15;
      break;
    case ITEM_ID.ELIXIR_OF_WRATH:
      acc.bonusAd += 30;
      acc.physicalVampVsChampions = 0.15;
      break;
  }
}

function applyActiveBuffModifiers(
  entity: GameEntity,
  acc: StatAccumulator,
  meterToMobaScale: number
): void {
  for (const buff of entity.buffs ?? []) {
    if (buff.remainingDuration !== undefined && buff.remainingDuration <= 0) continue;
    if (buff.bonusAttackRange) acc.bonusRange += buff.bonusAttackRange * meterToMobaScale;
    if (buff.bonusAttackSpeedPercent) acc.buffAsPercent += buff.bonusAttackSpeedPercent * 100;
    if (buff.bonusArmor) acc.buffArmor += buff.bonusArmor;
    if (buff.bonusMr) acc.buffMr += buff.bonusMr;
    if (buff.decay && buff.value !== undefined) {
      const scale = buff.reducedByChampionDamage ? (buff.damageReductionFactor ?? 0.5) : 1;
      acc.buffPercentMs +=
        calculateDecayingBuffValue(buff.value, buff.remainingDuration ?? 0, buff.duration ?? 2.5, scale) *
        100;
      continue;
    }
    switch (buff.id) {
      case 'curseclaw':
      case 'ghost':
      case 'heal_ms':
      case 'item_youmuus_ms':
      case 'item_scimitar_ms':
      case 'item_mikaels_ms':
      case 'item_botrk_ms':
      case 'item_righteous_glory_ms':
      case 'item_talisman_ms':
      case 'item_spellbinder_ms':
      case 'item_spectral_waltz_ms':
      case 'item_point_runner_ms':
      case 'item_shurelya_ms':
        acc.buffPercentMs += (buff.value ?? 0) * 100;
        break;
      case 'item_rage_ms':
        acc.buffFlatMs += buff.value ?? 20;
        break;
      case 'item_ardent_censer':
        acc.buffAsPercent += (buff.value ?? 0.1) * 100;
        break;
      case 'item_awakened_dragon':
        acc.buffAsPercent += 50;
        break;
      case 'item_spellbinder_ap':
        acc.abilityPower += buff.value ?? 0;
        break;
      case 'item_gargoyle_metallicize':
        acc.gargoyleHpMultiplier = Math.max(acc.gargoyleHpMultiplier, buff.value ?? 1.4);
        acc.gargoyleDamagePenalty = 0.6;
        break;
      case 'item_wits_end_mr':
        acc.buffMr += buff.value ?? 0;
        break;
      case 'item_maw_lifegrip':
        acc.bonusAd += 20;
        acc.buffOmnivamp += 0.1;
        break;
      case 'primal_harvest':
        acc.buffAsPercent += 30;
        acc.flatCdrFromItems += 10;
        acc.baseHpRegenPercent += 50;
        acc.baseMpRegenPercent += 50;
        break;
    }
  }
}

function finalizeAndCapChampionStats(
  entity: GameEntity,
  archetype: ChampionArchetypeDefinition,
  base: ComputedChampionStats,
  level: number,
  acc: StatAccumulator,
  unique: EffectiveUniqueStats,
  context: StatCalculationContext,
  isOutOfCombat: boolean
): FullComputedChampionStats {
  const inv = entity.itemInventory;

  if (unique.bonusAttackDamagePercentBase > 0) {
    acc.bonusAd += base.attackDamage * (unique.bonusAttackDamagePercentBase / 100);
  }
  if (unique.dissonanceManaRegenToAp) {
    acc.abilityPower += Math.floor(acc.baseMpRegenPercent / 25) * 5;
  } else if (unique.harmonyHpRegenFromManaRegen) {
    acc.baseHpRegenPercent += acc.baseMpRegenPercent;
  }

  const scaledBonusHealth = acc.bonusHealth * (1 + acc.bonusHealthPercent / 100);
  const maxHealth = Math.round((base.maxHealth + scaledBonusHealth) * acc.gargoyleHpMultiplier);
  const maxMana = Math.round(base.maxMana + acc.bonusMana);
  if (unique.aweManaToApPercent > 0) {
    acc.abilityPower += maxMana * (unique.aweManaToApPercent / 100);
  }
  if (unique.aweManaToAdPercent > 0) {
    acc.bonusAd += maxMana * (unique.aweManaToAdPercent / 100);
  }

  const controlledAltars =
    context.teamControlledAltars ?? countTeamControlledAltars(entity, context.world);
  if (acc.ownedBehaviors.has('pillager_altar_aura') && controlledAltars >= 1) {
    acc.abilityPower += 15 * controlledAltars;
  }
  if (controlledAltars >= 2) {
    acc.bonusAd += (base.attackDamage + acc.bonusAd) * 0.1;
    acc.abilityPower *= 1.1;
  }
  if (unique.abilityPowerMultiplierPercent > 0) {
    acc.abilityPower *= 1 + unique.abilityPowerMultiplierPercent / 100;
  }

  let asDebuffMult = 1;
  for (const debuff of entity.activeDebuffs ?? []) {
    if (debuff.remainingDuration !== undefined && debuff.remainingDuration <= 0) continue;
    if (debuff.id === 'cold_steel_as_slow' || debuff.id === 'frozen_heart_as_aura') {
      asDebuffMult *= 1 - Math.max(0, Math.min(0.5, debuff.value));
    } else if (debuff.attackSpeedSlowPercent && debuff.attackSpeedSlowPercent > 0) {
      asDebuffMult *= 1 - Math.max(0, Math.min(0.6, debuff.attackSpeedSlowPercent));
    } else if (debuff.id === 'bramblehorn_shred') {
      const shred = Math.max(0, Math.min(60, debuff.value));
      acc.buffArmor -= shred;
      acc.buffMr -= shred;
    }
  }

  const rawAttackSpeed =
    archetype.attackSpeed.base *
    (1 + archetype.attackSpeed.bonusPercentPerLevel * (level - 1) + (acc.bonusAsPercent + acc.buffAsPercent) / 100);
  const attackSpeed = Math.min(ATTACK_SPEED_CAP, Math.round(rawAttackSpeed * asDebuffMult * 1000) / 1000);

  const oocItemMs = isOutOfCombat ? unique.outOfCombatMoveSpeedFlat : 0;
  const rawFlatMs =
    base.moveSpeed + acc.bestBootsFlatMs + acc.flatMsFromNonBoots + oocItemMs + acc.buffFlatMs;
  const combinedPctMs = acc.percentMsFromItems + acc.buffPercentMs;
  let moveSpeed = applyMoveSpeedSoftCap(rawFlatMs * (1 + combinedPctMs / 100));

  if (
    entity.crowdControl &&
    (entity.crowdControl.remainingDuration === undefined || entity.crowdControl.remainingDuration > 0) &&
    entity.crowdControl.slowPercent &&
    entity.crowdControl.slowPercent > 0
  ) {
    const remaining =
      entity.crowdControl.remainingDuration ?? 0;
    const baseSlow = entity.crowdControl.decay
      ? calculateDecayingSlow(entity.crowdControl.slowPercent, remaining, entity.crowdControl.duration)
      : entity.crowdControl.slowPercent;
    const slowFactor = baseSlow * (1 - unique.slowResistPercent / 100);
    moveSpeed = Math.max(MS_MIN, moveSpeed * (1 - Math.max(0, Math.min(0.95, slowFactor))));
  }

  if (acc.hasFullRfc) {
    acc.bonusRange += Math.min(150, base.attackRange * 0.35);
  }

  let totalTenacityFrac = unique.tenacityPercent / 100;
  if (acc.elixirTenacityFrac > 0) {
    totalTenacityFrac = 1 - (1 - totalTenacityFrac) * (1 - acc.elixirTenacityFrac);
  }
  const cleanseTenacity = entity.buffs?.find(
    (b) => b.id === 'cleanse_tenacity' && (b.remainingDuration === undefined || b.remainingDuration > 0)
  )?.value;
  if (cleanseTenacity && cleanseTenacity > 0) {
    totalTenacityFrac = 1 - (1 - totalTenacityFrac) * (1 - cleanseTenacity);
  }

  const armorPenFlat = Math.round(unique.lethality * (0.6 + (0.4 * level) / 18) * 10) / 10;
  const totalOmnivamp = unique.spellVampPercent / 100 + acc.buffOmnivamp;
  const madnessStacks =
    inv?.hauntingMadnessStacks && acc.ownedBehaviors.has('haunting_madness')
      ? Math.min(5, inv.hauntingMadnessStacks)
      : 0;

  return {
    level,
    maxHealth,
    maxMana,
    pathingRadius: base.pathingRadius,
    bonusHealth: Math.round(scaledBonusHealth),
    bonusAttackDamage: Math.round(acc.bonusAd * 10) / 10,
    baseAttackDamage: base.attackDamage,
    isOutOfCombat,
    attackDamage: Math.round((base.attackDamage + acc.bonusAd) * 10) / 10,
    abilityPower: Math.round(acc.abilityPower * 10) / 10,
    armor: Math.round((base.armor + acc.bonusArmor + acc.buffArmor) * 10) / 10,
    magicResist: Math.round((base.magicResist + acc.bonusMr + acc.buffMr) * 10) / 10,
    moveSpeed: Math.round(moveSpeed * 10) / 10,
    healthRegenPer5s:
      Math.round(
        ((base.healthRegenPer5s ?? 0) * (1 + acc.baseHpRegenPercent / 100) + acc.flatHpRegenPer5) * 100
      ) / 100,
    manaRegenPer5s:
      Math.round(
        ((base.manaRegenPer5s ?? 0) * (1 + acc.baseMpRegenPercent / 100) + acc.flatMpRegenPer5) * 100
      ) / 100,
    tenacity: Math.round(totalTenacityFrac * 1000) / 1000,
    attackSpeed,
    attackRange: Math.round((base.attackRange + acc.bonusRange) * 100) / 100,
    cooldownReduction: Math.min(CDR_CAP, Math.round(acc.flatCdrFromItems * 10) / 1000),
    summonerCooldownReduction:
      Math.min(CDR_CAP, Math.round(unique.summonerCooldownReductionPercent * 10) / 1000),
    critChance: Math.min(1, Math.round(acc.critChancePercent * 10) / 1000),
    critDamageMultiplier: 2 + unique.critDamageBonusPercent / 100,
    armorPenFlat,
    armorPenPercent: Math.min(PERCENT_PEN_CAP, Math.round(unique.armorPenPercent * 10) / 1000),
    magicPenFlat: acc.flatMagicPenFromItems,
    magicPenPercent: Math.min(PERCENT_PEN_CAP, Math.round(unique.magicPenPercent * 10) / 1000),
    lifeSteal: Math.round(acc.lifeStealPercent * 10) / 1000,
    spellVamp: totalOmnivamp,
    omnivamp: totalOmnivamp,
    healAndShieldPower: Math.round(unique.healAndShieldPowerPercent * 10) / 1000,
    goldPer10s: acc.goldPer10s,
    selfHealingMultiplier: acc.ownedBehaviors.has('spirit_visage_heal') ? 1.3 : 1,
    physicalVampVsChampions: acc.physicalVampVsChampions,
    critDamageReduction: acc.ownedBehaviors.has('randuins_crit_reduction') ? 0.2 : 0,
    autoAttackDamageReduction: acc.ownedBehaviors.has('ninja_tabi_block') ? 0.12 : 0,
    hasOverhealShield: acc.ownedBehaviors.has('overheal_bloodthirster'),
    gargoyleDamagePenalty: acc.gargoyleDamagePenalty,
    eternityManaRestoreRatio: acc.ownedBehaviors.has('eternity') ? 0.15 : 0,
    deathsDanceBleedRatio: acc.ownedBehaviors.has('deaths_dance_bleed') ? 0.3 : 0,
    madnessDamageAmp: madnessStacks * 0.02,
    hasAbyssalMagicAmp: acc.ownedBehaviors.has('abyssal_magic_amp'),
    hasAdaptiveHelm: acc.ownedBehaviors.has('adaptive_helm'),
  };
}

/**
 * Single canonical stat calculator combining archetype level stats, owned items, stacks,
 * unique stats, elixirs, active buffs, and debuffs.
 */
export function computeFullChampionStats(params: {
  entity: GameEntity;
  archetype: ChampionArchetypeDefinition;
  catalog: Readonly<Record<string, ItemCatalogEntry>>;
  mechanicsById: Readonly<Record<string, ItemMechanicsSpec>>;
  context?: StatCalculationContext;
}): FullComputedChampionStats {
  const { entity, archetype, catalog, mechanicsById, context = {} } = params;
  const level = Math.max(1, Math.min(18, Math.floor(entity.progression?.level ?? 1)));
  const base = computeChampionStats(archetype, level);
  const currentSimSec = context.currentSimSec ?? 0;

  const inv = entity.itemInventory;
  const slots = inv?.slots ?? [];
  const isOutOfCombat = inv ? currentSimSec - inv.lastCombatTimeSimSec >= OOC_THRESHOLD_SECONDS : true;
  const unique = computeEffectiveUniqueStats(slots, mechanicsById);

  const acc = accumulateItemAndStackBonuses(slots, catalog, mechanicsById, unique, isOutOfCombat);

  if (acc.ownedBehaviors.has('stone_skin')) {
    const nearbyEnemies =
      context.nearbyEnemyChampions ?? countNearbyEnemyChampions(entity, context.world);
    if (nearbyEnemies >= 3) {
      acc.bonusArmor += 40;
      acc.bonusMr += 40;
    }
  }

  if (
    inv?.guinsooStacks &&
    inv.guinsooStacks > 0 &&
    (inv.guinsooExpiresAtSimSec ?? -1) > currentSimSec &&
    acc.ownedBehaviors.has('guinsoos_rageblade')
  ) {
    acc.bonusAsPercent += Math.min(6, inv.guinsooStacks) * 8;
  }

  applyElixirBonuses(inv, acc, currentSimSec);
  applyActiveBuffModifiers(entity, acc, 1 / mobaToMeters(1));

  if (context.isNearTurret && acc.ownedBehaviors.has('point_runner')) {
    acc.buffPercentMs = Math.max(acc.buffPercentMs, 20);
  }

  return finalizeAndCapChampionStats(entity, archetype, base, level, acc, unique, context, isOutOfCombat);
}

/**
 * Computes full stats and mutates entity.stats, entity.health, entity.mana, entity.autoAttack,
 * and entity.speed cleanly while preserving current HP/Mana ratios or delta gains.
 */
export function applyComputedChampionStats(params: {
  entity: GameEntity;
  archetype: ChampionArchetypeDefinition;
  catalog: Readonly<Record<string, ItemCatalogEntry>>;
  mechanicsById: Readonly<Record<string, ItemMechanicsSpec>>;
  context?: StatCalculationContext;
}): FullComputedChampionStats {
  const { entity, archetype, catalog, mechanicsById, context } = params;
  const computed = computeFullChampionStats({
    entity,
    archetype,
    catalog,
    mechanicsById,
    context,
  });

  if (entity.health) {
    const prevMax = entity.health.max;
    const nextMax = computed.maxHealth;
    if (prevMax !== nextMax) {
      const ratio = prevMax > 0 ? entity.health.current / prevMax : 1;
      entity.health.max = nextMax;
      if (nextMax > prevMax) {
        entity.health.current = Math.min(nextMax, entity.health.current + (nextMax - prevMax));
      } else {
        entity.health.current = Math.max(1, Math.min(nextMax, ratio * nextMax));
      }
    }
  }

  if (entity.mana) {
    const prevMax = entity.mana.max;
    const nextMax = computed.maxMana;
    if (prevMax !== nextMax) {
      entity.mana.max = nextMax;
      if (nextMax > prevMax) {
        entity.mana.current = Math.min(nextMax, entity.mana.current + (nextMax - prevMax));
      } else {
        entity.mana.current = Math.min(nextMax, entity.mana.current);
      }
    }
  }

  entity.stats = {
    attackDamage: computed.attackDamage,
    abilityPower: computed.abilityPower,
    armor: computed.armor,
    magicResist: computed.magicResist,
    moveSpeed: computed.moveSpeed,
    bonusHealth: computed.bonusHealth,
    bonusAttackDamage: computed.bonusAttackDamage,
    healthRegenPer5s: computed.healthRegenPer5s,
    manaRegenPer5s: computed.manaRegenPer5s,
    tenacity: computed.tenacity,
    attackSpeed: computed.attackSpeed,
    attackRange: computed.attackRange,
    cooldownReduction: computed.cooldownReduction,
    summonerCooldownReduction: computed.summonerCooldownReduction,
    critChance: computed.critChance,
    critDamageMultiplier: computed.critDamageMultiplier,
    armorPenFlat: computed.armorPenFlat,
    armorPenPercent: computed.armorPenPercent,
    magicPenFlat: computed.magicPenFlat,
    magicPenPercent: computed.magicPenPercent,
    lifeSteal: computed.lifeSteal,
    spellVamp: computed.spellVamp,
    omnivamp: computed.omnivamp,
    healAndShieldPower: computed.healAndShieldPower,
    goldPer10s: computed.goldPer10s,
    selfHealingMultiplier: computed.selfHealingMultiplier,
    physicalVampVsChampions: computed.physicalVampVsChampions,
    critDamageReduction: computed.critDamageReduction,
    autoAttackDamageReduction: computed.autoAttackDamageReduction,
    hasOverhealShield: computed.hasOverhealShield,
    gargoyleDamagePenalty: computed.gargoyleDamagePenalty,
    eternityManaRestoreRatio: computed.eternityManaRestoreRatio,
    deathsDanceBleedRatio: computed.deathsDanceBleedRatio,
    madnessDamageAmp: computed.madnessDamageAmp,
    hasAbyssalMagicAmp: computed.hasAbyssalMagicAmp,
    hasAdaptiveHelm: computed.hasAdaptiveHelm,
  };

  if (entity.autoAttack) {
    entity.autoAttack.attackDamage = computed.attackDamage;
    entity.autoAttack.attackSpeed = computed.attackSpeed ?? entity.autoAttack.attackSpeed;
    entity.autoAttack.attackRange = mobaToMeters(computed.attackRange ?? baseFallbackRange(archetype));
  }

  const moveSpeedMeters = mobaToMeters(computed.moveSpeed);
  entity.speed = moveSpeedMeters;
  if (entity.pathNav) {
    entity.pathNav.speed = moveSpeedMeters;
  }

  return computed;
}

function baseFallbackRange(archetype: ChampionArchetypeDefinition): number {
  return archetype.attackRange;
}
