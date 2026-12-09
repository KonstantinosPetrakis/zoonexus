import { ItemMechanicsSpec } from '../types';

export const TEAR_AND_MAGE_MECHANICS: Record<string, ItemMechanicsSpec> = {
  // Mana / Tear / Catalyst Eternity (8)
  '3070': {
    itemId: '3070',
    category: 'tear_mana',
    limitGroup: 'tear',
    uniqueStats: [{ groupId: 'awe', aweManaRefundPercent: 10 }],
    passiveBehaviors: ['tear_mana_charge'],
  },
  '3003': {
    itemId: '3003',
    category: 'tear_mana',
    limitGroup: 'tear',
    uniqueStats: [
      { groupId: 'haste', cooldownReductionPercent: 10 },
      { groupId: 'awe', aweManaToApPercent: 1, aweManaRefundPercent: 25 },
    ],
    passiveBehaviors: ['tear_mana_charge'],
    evolvesToItemId: '3040',
    evolvesAtStacks: 750,
  },
  '3040': {
    itemId: '3040',
    category: 'tear_mana',
    limitGroup: 'tear',
    uniqueStats: [
      { groupId: 'haste', cooldownReductionPercent: 10 },
      { groupId: 'awe', aweManaToApPercent: 3, aweManaRefundPercent: 25 },
    ],
    active: {
      behaviorId: 'mana_shield_seraphs',
      cooldownSeconds: 120,
      targetMode: 'self',
    },
  },
  '3004': {
    itemId: '3004',
    category: 'tear_mana',
    limitGroup: 'tear',
    uniqueStats: [{ groupId: 'awe', aweManaToAdPercent: 2, aweManaRefundPercent: 15 }],
    passiveBehaviors: ['tear_mana_charge'],
    evolvesToItemId: '3042',
    evolvesAtStacks: 750,
  },
  '3042': {
    itemId: '3042',
    category: 'tear_mana',
    limitGroup: 'tear',
    uniqueStats: [{ groupId: 'awe', aweManaToAdPercent: 2, aweManaRefundPercent: 15 }],
    passiveBehaviors: ['muramana_shock'],
  },
  '3010': {
    itemId: '3010',
    category: 'tear_mana',
    passiveBehaviors: ['eternity'],
  },
  '3001': {
    itemId: '3001',
    category: 'tear_mana',
    passiveBehaviors: ['eternity', 'abyssal_magic_amp'],
  },
  '3027': {
    itemId: '3027',
    category: 'tear_mana',
    passiveBehaviors: ['rod_of_ages_growth', 'eternity'],
  },

  // Stacking, Level-Up, Stasis & Spellbinder (8)
  '1083': {
    itemId: '1083',
    category: 'stacking_stasis_mage',
    passiveBehaviors: ['cull_minion_bounty'],
  },
  '3802': {
    itemId: '3802',
    category: 'stacking_stasis_mage',
    uniqueStats: [{ groupId: 'haste', cooldownReductionPercent: 10 }],
    passiveBehaviors: ['lost_chapter_levelup'],
  },
  '3052': {
    itemId: '3052',
    category: 'stacking_stasis_mage',
    passiveBehaviors: ['jaurims_stack'],
  },
  '3191': {
    itemId: '3191',
    category: 'stacking_stasis_mage',
    passiveBehaviors: ['seekers_stack'],
  },
  '3090': {
    itemId: '3090',
    category: 'stacking_stasis_mage',
    uniqueStats: [{ groupId: 'unique_ap_mult_3090', abilityPowerMultiplierPercent: 25 }],
    active: {
      behaviorId: 'stasis_wooglet',
      cooldownSeconds: 120,
      cooldownGroupId: 'stasis',
      targetMode: 'self',
    },
  },
  '2420': {
    itemId: '2420',
    category: 'stacking_stasis_mage',
    limitGroup: 'stopwatch_owned',
    active: {
      behaviorId: 'stasis_stopwatch',
      cooldownSeconds: 0,
      targetMode: 'self',
      singleUseStopwatch: true,
    },
  },
  '2421': {
    itemId: '2421',
    category: 'stacking_stasis_mage',
    limitGroup: 'stopwatch_owned',
  },
  '3285': {
    itemId: '3285',
    category: 'stacking_stasis_mage',
    uniqueStats: [{ groupId: 'haste', cooldownReductionPercent: 10 }],
    passiveBehaviors: ['echo_proc'],
  },
  '3907': {
    itemId: '3907',
    category: 'stacking_stasis_mage',
    passiveBehaviors: ['spellbinder_charge'],
    active: {
      behaviorId: 'active_spellbinder',
      cooldownSeconds: 60,
      targetMode: 'self',
    },
  },

  // AP Combat, Hextech, Spell Shield & Altar Items (12)
  '3145': {
    itemId: '3145',
    category: 'ap_hextech_altar',
    passiveBehaviors: ['hextech_revolver_bolt'],
  },
  '3146': {
    itemId: '3146',
    category: 'ap_hextech_altar',
    uniqueStats: [
      { groupId: 'unique_omnivamp_3146', lifeStealPercent: 0, spellVampPercent: 15 },
    ],
    passiveBehaviors: ['omnivamp_item'],
    active: {
      behaviorId: 'active_hextech_gunblade',
      cooldownSeconds: 40,
      targetMode: 'enemy_champion',
      rangeMobaUnits: 700,
    },
  },
  '3030': {
    itemId: '3030',
    category: 'ap_hextech_altar',
    uniqueStats: [{ groupId: 'haste', cooldownReductionPercent: 10 }],
    active: {
      behaviorId: 'active_hextech_glp',
      cooldownSeconds: 40,
      targetMode: 'ground_point',
      rangeMobaUnits: 800,
    },
  },
  '3152': {
    itemId: '3152',
    category: 'ap_hextech_altar',
    active: {
      behaviorId: 'active_hextech_protobelt',
      cooldownSeconds: 40,
      targetMode: 'ground_point',
      rangeMobaUnits: 300,
    },
  },
  '3102': {
    itemId: '3102',
    category: 'ap_hextech_altar',
    passiveBehaviors: ['banshees_spell_shield'],
  },
  '3104': {
    itemId: '3104',
    category: 'ap_hextech_altar',
    passiveBehaviors: ['pillager_altar_aura'],
  },
  '3116': {
    itemId: '3116',
    category: 'ap_hextech_altar',
    passiveBehaviors: ['rylais_slow'],
  },
  '3136': {
    itemId: '3136',
    category: 'ap_hextech_altar',
    passiveBehaviors: ['haunting_madness'],
  },
  '3151': {
    itemId: '3151',
    category: 'ap_hextech_altar',
    passiveBehaviors: ['haunting_madness', 'liandrys_torment'],
  },
  '3165': {
    itemId: '3165',
    category: 'ap_hextech_altar',
    uniqueStats: [{ groupId: 'touch_of_death', magicPenFlat: 15 }],
    passiveBehaviors: ['grievous_magic'],
  },
  '3170': {
    itemId: '3170',
    category: 'ap_hextech_altar',
    uniqueStats: [{ groupId: 'tenacity', tenacityPercent: 35 }],
    passiveBehaviors: ['moonflair_tenacity'],
  },
  '3905': {
    itemId: '3905',
    category: 'ap_hextech_altar',
    active: {
      behaviorId: 'active_twin_shadows',
      cooldownSeconds: 90,
      targetMode: 'self',
    },
  },
};
