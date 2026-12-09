export interface ItemStatsData {
  attackDamage?: number;
  abilityPower?: number;
  armor?: number;
  magicResist?: number;
  health?: number;
  mana?: number;
  bonusHealthPercent?: number;
  attackSpeedPercent?: number;
  critChancePercent?: number;
  lifeStealPercent?: number;
  lifeStealVsMonstersPercent?: number;
  lifeOnHit?: number;
  movementSpeedFlat?: number;
  movementSpeedPercent?: number;
  cooldownReductionPercent?: number;
  baseHealthRegenPercent?: number;
  baseManaRegenPercent?: number;
  flatHealthRegenPerSec?: number;
  manaPer5Seconds?: number;
  magicPenetrationFlat?: number;
  goldPer10Seconds?: number;
}

export interface ItemGoldData {
  base: number;
  total: number;
  sell: number;
  purchasable: boolean;
}

export interface ItemCatalogEntry {
  id: string;
  name: string;
  plaintext: string;
  description: string;
  stats: ItemStatsData;
  gold: ItemGoldData;
  childItemIds: string[];
  parentItemIds: string[];
  tags: string[];
  icon: string;
  requiredLevel?: number;
  evolvesFrom?: string;
  identicalShoppingWiseItems?: string[];
}

export interface ItemCatalogFile {
  totalItems: number;
  items: Record<string, ItemCatalogEntry>;
}

export type ItemLimitGroup =
  | 'boots'
  | 'jungle_or_gold_income'
  | 'tear'
  | 'healing_potion'
  | 'elixir'
  | 'stopwatch_owned';

export type ItemActiveTargetMode =
  | 'self'
  | 'ground_point'
  | 'enemy_champion'
  | 'ally_champion'
  | 'ally_or_self';

export interface UniqueStatModifierSpec {
  groupId: string;
  cooldownReductionPercent?: number;
  summonerCooldownReductionPercent?: number;
  movementSpeedPercent?: number;
  outOfCombatMoveSpeedFlat?: number;
  lethality?: number;
  armorPenPercent?: number;
  magicPenFlat?: number;
  magicPenPercent?: number;
  lifeStealPercent?: number;
  spellVampPercent?: number;
  spellVampSingleTargetPercent?: number;
  healAndShieldPowerPercent?: number;
  tenacityPercent?: number;
  slowResistPercent?: number;
  critDamageBonusPercent?: number;
  abilityPowerMultiplierPercent?: number;
  bonusAttackDamagePercentBase?: number;
  aweManaToApPercent?: number;
  aweManaToAdPercent?: number;
  aweManaRefundPercent?: number;
  harmonyHpRegenFromManaRegen?: boolean;
  dissonanceManaRegenToAp?: boolean;
}

export type ItemPassiveBehaviorId =
  | 'enhanced_movement_boots'
  | 'mobi_boots_ooc'
  | 'hunter_tooth_nail'
  | 'chilling_smite'
  | 'challenging_smite'
  | 'immolate_aura'
  | 'echo_proc'
  | 'bloodrazor_onhit'
  | 'recurve_onhit'
  | 'dorans_minion_onhit'
  | 'dorans_shield_regen'
  | 'cull_minion_bounty'
  | 'energized_shard'
  | 'energized_shiv'
  | 'energized_rfc'
  | 'energized_stormrazor'
  | 'point_runner'
  | 'abyssal_magic_amp'
  | 'eternity'
  | 'tear_mana_charge'
  | 'rod_of_ages_growth'
  | 'frozen_mallet_icy'
  | 'spellblade_sheen'
  | 'spellblade_iceborn'
  | 'spellblade_trinity'
  | 'spellblade_lich_bane'
  | 'rage_ms'
  | 'spectral_waltz'
  | 'lifeline_pd'
  | 'lifeline_hexdrinker'
  | 'lifeline_maw'
  | 'lifeline_steraks'
  | 'jaurims_stack'
  | 'seekers_stack'
  | 'black_cleaver'
  | 'overheal_bloodthirster'
  | 'cleave_tiamat'
  | 'cleave_ravenous'
  | 'cleave_titanic'
  | 'thorns_bramble'
  | 'thorns_thornmail'
  | 'cold_steel'
  | 'warmogs_heart'
  | 'runaans_bolts'
  | 'wits_end'
  | 'nashors_onhit'
  | 'rylais_slow'
  | 'haunting_madness'
  | 'liandrys_torment'
  | 'spectres_cowl_regen'
  | 'spirit_visage_heal'
  | 'adaptive_helm'
  | 'grievous_physical'
  | 'grievous_magic'
  | 'guinsoos_rageblade'
  | 'serrated_dirk_headhunter'
  | 'duskblade_nightstalker'
  | 'hextech_revolver_bolt'
  | 'moonflair_tenacity'
  | 'banshees_spell_shield'
  | 'pillager_altar_aura'
  | 'botrk_onhit'
  | 'shojin_awakened_dragon'
  | 'essence_reaver_mana_hit'
  | 'athe_unholy_grail'
  | 'ardent_censer'
  | 'stone_skin'
  | 'dead_mans_momentum'
  | 'deaths_dance_bleed'
  | 'lost_chapter_levelup'
  | 'elixir_iron_passive'
  | 'elixir_sorcery_passive'
  | 'elixir_wrath_passive'
  | 'corrupting_touch_dot'
  | 'ninja_tabi_block'
  | 'muramana_shock'
  | 'spellbinder_charge'
  | 'randuins_crit_reduction'
  | 'frozen_heart_aura'
  | 'zekes_passive'
  | 'knights_vow_passive'
  | 'omnivamp_item'
  | 'support_coin_favor'
  | 'support_relic_spoils'
  | 'support_spellthief_tribute';

export type ItemActiveBehaviorId =
  | 'consume_health_potion'
  | 'consume_refillable_potion'
  | 'consume_corrupting_potion'
  | 'consume_elixir_iron'
  | 'consume_elixir_sorcery'
  | 'consume_elixir_wrath'
  | 'stasis_stopwatch'
  | 'stasis_wooglet'
  | 'mana_shield_seraphs'
  | 'active_quicksilver'
  | 'active_scimitar'
  | 'active_mikaels'
  | 'active_youmuus'
  | 'active_randuins'
  | 'active_cutlass'
  | 'active_botrk'
  | 'active_hextech_gunblade'
  | 'active_hextech_glp'
  | 'active_hextech_protobelt'
  | 'active_crescent_tiamat'
  | 'active_crescent_titanic'
  | 'active_edge_of_night'
  | 'active_zekes_conduit'
  | 'active_knights_vow_partner'
  | 'active_locket_shield'
  | 'active_redemption'
  | 'active_gargoyle_metallicize'
  | 'active_righteous_glory'
  | 'active_twin_shadows'
  | 'active_frost_queens_claim'
  | 'active_spellbinder'
  | 'active_talisman_ascension'
  | 'active_face_of_mountain';

export interface ItemActiveSpec {
  behaviorId: ItemActiveBehaviorId;
  cooldownSeconds: number;
  cooldownGroupId?: string;
  targetMode: ItemActiveTargetMode;
  rangeMobaUnits?: number;
  radiusMobaUnits?: number;
  usableWhileDead?: boolean;
  usableDuringCrowdControl?: boolean;
  consumedOnUse?: boolean;
  singleUseStopwatch?: boolean;
}

export interface ItemMechanicsSpec {
  itemId: string;
  category:
    | 'pure_stat'
    | 'boots'
    | 'unique_stat'
    | 'consumable'
    | 'jungle'
    | 'tear_mana'
    | 'stacking_stasis_mage'
    | 'weapon_cleave_onhit'
    | 'energized'
    | 'ad_caster_lifeline_cleanse'
    | 'ap_hextech_altar'
    | 'tank_defensive'
    | 'support_gold_income';
  limitGroup?: ItemLimitGroup;
  maxStackCount?: number;
  maxCharges?: number;
  refillsAtFountain?: boolean;
  autoConsumeOnPurchase?: boolean;
  requiredLevel?: number;
  inheritsMechanicsFromIds?: string[];
  uniqueStats?: UniqueStatModifierSpec[];
  passiveBehaviors?: ItemPassiveBehaviorId[];
  active?: ItemActiveSpec;
  evolvesToItemId?: string;
  evolvesAtStacks?: number;
}

export const MAX_ITEM_SLOTS = 6;
export const BROKEN_STOPWATCH_ITEM_ID = '2421';
export const STOPWATCH_ITEM_ID = '2420';

export interface InventorySlot {
  itemId: string;
  quantity: number;
  charges?: number;
  stacks?: number;
  cooldownRemaining: number;
  maxCooldown: number;
  questProgress?: number;
  questCompleted?: boolean;
}

export interface ActiveElixirState {
  itemId: string;
  expiresAtSimSec: number;
  durationSec: number;
}

export interface ItemPurchaseHistoryEntry {
  action: 'buy' | 'sell';
  itemId: string;
  goldDelta: number;
  previousSlots: (InventorySlot | null)[];
  previousElixir: ActiveElixirState | null;
}

export interface ItemInventoryComponent {
  slots: (InventorySlot | null)[];
  activeElixir: ActiveElixirState | null;
  undoStack: ItemPurchaseHistoryEntry[];
  lastCombatTimeSimSec: number;
  lastDamagedTimeSimSec: number;
  lastDamagedByChampionTimeSimSec: number;
  lastKillOrAssistTimeSimSec: number;
  partnerEntityId?: number;
  knightVowSourceId?: number;
  knightVowTargetId?: number;
  passiveGoldAccumulator?: number;
  cullKills?: number;
  spoilsCharges?: number;
  spoilsRechargeTimer?: number;
  tributeCharges?: number;
  tributeRechargeTimer?: number;
  tributeLockoutUntilSimSec?: number;
  tearCharges?: number;
  tearRechargeTimer?: number;
  roaTimer?: number;
  guinsooStacks?: number;
  guinsooExpiresAtSimSec?: number;
  cleaverStacksByTarget?: Record<number, { stacks: number; expiresAtSimSec: number }>;
  spellbladeReadyUntilSimSec?: number;
  spellbladeCooldownUntilSimSec?: number;
  awakenedDragonUntilSimSec?: number;
  overhealShield?: number;
  overhealExpiresAtSimSec?: number;
  hauntingMadnessStacks?: number;
  hauntingMadnessLastCombatSimSec?: number;
  adaptiveHelmLastSpellBySource?: Record<number, { spellKey: string; expiresAtSimSec: number }>;
  immolateBurningUntilSimSec?: number;
  passiveCooldowns?: Record<string, number>;
  pendingMeleeEnergizedProc?: {
    magicDamage: number;
    isShiv: boolean;
    isStormrazor: boolean;
    isRfc: boolean;
  };
  manaRestorePopupAccumulator?: number;
}

export interface EntityInventorySlotSnapshot {
  slotIndex: number;
  itemId: string;
  quantity: number;
  charges?: number;
  stacks?: number;
  countText?: string;
  isBuffReady?: boolean;
  cooldownRemaining: number;
  maxCooldown: number;
  passiveCooldownRemaining?: number;
  passiveMaxCooldown?: number;
  questProgress?: number;
  questCompleted?: boolean;
}

export type ShopActionResult =
  | { ok: true; spentGold?: number; refundedGold?: number }
  | { ok: false; reason: string };

export function createInitialItemInventory(): ItemInventoryComponent {
  return {
    slots: [null, null, null, null, null, null],
    activeElixir: null,
    undoStack: [],
    lastCombatTimeSimSec: -999,
    lastDamagedTimeSimSec: -999,
    lastDamagedByChampionTimeSimSec: -999,
    lastKillOrAssistTimeSimSec: -999,
    passiveCooldowns: {},
  };
}
