import { ItemMechanicsSpec } from '../types';

export const TANK_AND_SUPPORT_MECHANICS: Record<string, ItemMechanicsSpec> = {
  // Tank, Immolate, Defensive Auras & Actives (16)
  '3751': {
    itemId: '3751',
    category: 'tank_defensive',
    passiveBehaviors: ['immolate_aura'],
  },
  '3068': {
    itemId: '3068',
    category: 'tank_defensive',
    passiveBehaviors: ['immolate_aura'],
  },
  '3065': {
    itemId: '3065',
    category: 'tank_defensive',
    passiveBehaviors: ['spirit_visage_heal'],
  },
  '3076': {
    itemId: '3076',
    category: 'tank_defensive',
    passiveBehaviors: ['thorns_bramble'],
  },
  '3075': {
    itemId: '3075',
    category: 'tank_defensive',
    passiveBehaviors: ['thorns_thornmail', 'cold_steel'],
  },
  '3082': {
    itemId: '3082',
    category: 'tank_defensive',
    passiveBehaviors: ['cold_steel'],
  },
  '3143': {
    itemId: '3143',
    category: 'tank_defensive',
    passiveBehaviors: ['randuins_crit_reduction', 'cold_steel'],
    active: {
      behaviorId: 'active_randuins',
      cooldownSeconds: 60,
      targetMode: 'self',
      radiusMobaUnits: 500,
    },
  },
  '3110': {
    itemId: '3110',
    category: 'tank_defensive',
    passiveBehaviors: ['frozen_heart_aura'],
  },
  '3083': {
    itemId: '3083',
    category: 'tank_defensive',
    uniqueStats: [{ groupId: 'unique_cdr_3083', cooldownReductionPercent: 10 }],
    passiveBehaviors: ['warmogs_heart'],
  },
  '3211': {
    itemId: '3211',
    category: 'tank_defensive',
    passiveBehaviors: ['spectres_cowl_regen'],
  },
  '3194': {
    itemId: '3194',
    category: 'tank_defensive',
    passiveBehaviors: ['adaptive_helm'],
  },
  '3190': {
    itemId: '3190',
    category: 'tank_defensive',
    active: {
      behaviorId: 'active_locket_shield',
      cooldownSeconds: 120,
      targetMode: 'self',
      radiusMobaUnits: 600,
    },
  },
  '3193': {
    itemId: '3193',
    category: 'tank_defensive',
    passiveBehaviors: ['stone_skin'],
    active: {
      behaviorId: 'active_gargoyle_metallicize',
      cooldownSeconds: 90,
      targetMode: 'self',
    },
  },
  '3742': {
    itemId: '3742',
    category: 'tank_defensive',
    passiveBehaviors: ['dead_mans_momentum'],
  },
  '3800': {
    itemId: '3800',
    category: 'tank_defensive',
    active: {
      behaviorId: 'active_righteous_glory',
      cooldownSeconds: 90,
      targetMode: 'self',
    },
  },
  '2053': {
    itemId: '2053',
    category: 'tank_defensive',
    passiveBehaviors: ['point_runner'],
  },

  // Support, Heal/Shield Synergy & Gold Income Quests (15)
  '3174': {
    itemId: '3174',
    category: 'support_gold_income',
    uniqueStats: [{ groupId: 'dissonance', dissonanceManaRegenToAp: true }],
    passiveBehaviors: ['athe_unholy_grail'],
  },
  '3504': {
    itemId: '3504',
    category: 'support_gold_income',
    uniqueStats: [
      { groupId: 'unique_hsp_3504', healAndShieldPowerPercent: 10 },
      { groupId: 'unique_ms_3504', movementSpeedPercent: 8 },
    ],
    passiveBehaviors: ['ardent_censer'],
  },
  '3107': {
    itemId: '3107',
    category: 'support_gold_income',
    uniqueStats: [{ groupId: 'unique_hsp_3107', healAndShieldPowerPercent: 10 }],
    active: {
      behaviorId: 'active_redemption',
      cooldownSeconds: 120,
      targetMode: 'ground_point',
      rangeMobaUnits: 5500,
      radiusMobaUnits: 550,
      usableWhileDead: true,
    },
  },
  '3222': {
    itemId: '3222',
    category: 'support_gold_income',
    uniqueStats: [
      { groupId: 'unique_hsp_3222', healAndShieldPowerPercent: 20 },
      { groupId: 'harmony', harmonyHpRegenFromManaRegen: true },
    ],
    active: {
      behaviorId: 'active_mikaels',
      cooldownSeconds: 120,
      targetMode: 'ally_or_self',
      rangeMobaUnits: 600,
    },
  },
  '3050': {
    itemId: '3050',
    category: 'support_gold_income',
    passiveBehaviors: ['zekes_passive'],
    active: {
      behaviorId: 'active_zekes_conduit',
      cooldownSeconds: 2,
      targetMode: 'ally_champion',
      rangeMobaUnits: 1200,
    },
  },
  '3109': {
    itemId: '3109',
    category: 'support_gold_income',
    passiveBehaviors: ['knights_vow_passive'],
    active: {
      behaviorId: 'active_knights_vow_partner',
      cooldownSeconds: 90,
      targetMode: 'ally_champion',
      rangeMobaUnits: 1200,
    },
  },
  '3304': {
    itemId: '3304',
    category: 'support_gold_income',
    limitGroup: 'jungle_or_gold_income',
    passiveBehaviors: ['support_coin_favor'],
  },
  '3305': {
    itemId: '3305',
    category: 'support_gold_income',
    limitGroup: 'jungle_or_gold_income',
    passiveBehaviors: ['support_coin_favor'],
  },
  '3306': {
    itemId: '3306',
    category: 'support_gold_income',
    limitGroup: 'jungle_or_gold_income',
    passiveBehaviors: ['point_runner', 'support_coin_favor'],
    active: {
      behaviorId: 'active_talisman_ascension',
      cooldownSeconds: 60,
      targetMode: 'self',
      radiusMobaUnits: 700,
    },
  },
  '3307': {
    itemId: '3307',
    category: 'support_gold_income',
    limitGroup: 'jungle_or_gold_income',
    passiveBehaviors: ['support_relic_spoils'],
  },
  '3308': {
    itemId: '3308',
    category: 'support_gold_income',
    limitGroup: 'jungle_or_gold_income',
    passiveBehaviors: ['support_relic_spoils'],
  },
  '3309': {
    itemId: '3309',
    category: 'support_gold_income',
    limitGroup: 'jungle_or_gold_income',
    passiveBehaviors: ['support_relic_spoils'],
    active: {
      behaviorId: 'active_face_of_mountain',
      cooldownSeconds: 60,
      targetMode: 'ally_or_self',
      rangeMobaUnits: 850,
    },
  },
  '3310': {
    itemId: '3310',
    category: 'support_gold_income',
    limitGroup: 'jungle_or_gold_income',
    passiveBehaviors: ['support_spellthief_tribute'],
  },
  '3311': {
    itemId: '3311',
    category: 'support_gold_income',
    limitGroup: 'jungle_or_gold_income',
    passiveBehaviors: ['support_spellthief_tribute'],
  },
  '3312': {
    itemId: '3312',
    category: 'support_gold_income',
    limitGroup: 'jungle_or_gold_income',
    passiveBehaviors: ['support_spellthief_tribute'],
    active: {
      behaviorId: 'active_frost_queens_claim',
      cooldownSeconds: 90,
      targetMode: 'self',
    },
  },
};
