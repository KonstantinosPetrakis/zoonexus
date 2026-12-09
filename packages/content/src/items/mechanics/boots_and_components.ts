import { ItemMechanicsSpec } from '../types';

export const PURE_STAT_ITEM_IDS: readonly string[] = [
  '1004',
  '1006',
  '1011',
  '1018',
  '1026',
  '1027',
  '1028',
  '1029',
  '1031',
  '1033',
  '1036',
  '1037',
  '1038',
  '1042',
  '1051',
  '1052',
  '1053',
  '1055',
  '1057',
  '1058',
  '3105',
  '3801',
];

export const BOOTS_AND_COMPONENTS_MECHANICS: Record<string, ItemMechanicsSpec> = {
  // Boots (8)
  '1001': {
    itemId: '1001',
    category: 'boots',
    limitGroup: 'boots',
    passiveBehaviors: ['enhanced_movement_boots'],
  },
  '3006': {
    itemId: '3006',
    category: 'boots',
    limitGroup: 'boots',
    passiveBehaviors: ['enhanced_movement_boots'],
  },
  '3009': {
    itemId: '3009',
    category: 'boots',
    limitGroup: 'boots',
    uniqueStats: [{ groupId: 'slow_resist', slowResistPercent: 25 }],
    passiveBehaviors: ['enhanced_movement_boots'],
  },
  '3020': {
    itemId: '3020',
    category: 'boots',
    limitGroup: 'boots',
    passiveBehaviors: ['enhanced_movement_boots'],
  },
  '3047': {
    itemId: '3047',
    category: 'boots',
    limitGroup: 'boots',
    passiveBehaviors: ['enhanced_movement_boots', 'ninja_tabi_block'],
  },
  '3111': {
    itemId: '3111',
    category: 'boots',
    limitGroup: 'boots',
    uniqueStats: [{ groupId: 'tenacity', tenacityPercent: 30 }],
    passiveBehaviors: ['enhanced_movement_boots'],
  },
  '3117': {
    itemId: '3117',
    category: 'boots',
    limitGroup: 'boots',
    passiveBehaviors: ['enhanced_movement_boots', 'mobi_boots_ooc'],
  },
  '3158': {
    itemId: '3158',
    category: 'boots',
    limitGroup: 'boots',
    uniqueStats: [
      { groupId: 'unique_cdr_3158', cooldownReductionPercent: 10 },
      { groupId: 'unique_summoner_cdr_3158', summonerCooldownReductionPercent: 10 },
    ],
    passiveBehaviors: ['enhanced_movement_boots'],
  },

  // UNIQUE Stat-Only Components & Pen/Harmony Upgrades (13)
  '3024': {
    itemId: '3024',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'unique_cdr_3024', cooldownReductionPercent: 10 }],
  },
  '3067': {
    itemId: '3067',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'unique_cdr_3067', cooldownReductionPercent: 10 }],
  },
  '3101': {
    itemId: '3101',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'unique_cdr_3101', cooldownReductionPercent: 10 }],
  },
  '3108': {
    itemId: '3108',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'unique_cdr_3108', cooldownReductionPercent: 10 }],
  },
  '3133': {
    itemId: '3133',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'unique_cdr_3133', cooldownReductionPercent: 10 }],
  },
  '3113': {
    itemId: '3113',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'unique_ms_3113', movementSpeedPercent: 5 }],
  },
  '3086': {
    itemId: '3086',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'unique_ms_3086', movementSpeedPercent: 5 }],
  },
  '3114': {
    itemId: '3114',
    category: 'unique_stat',
    uniqueStats: [
      { groupId: 'unique_cdr_3114', cooldownReductionPercent: 10 },
      { groupId: 'unique_hsp_3114', healAndShieldPowerPercent: 5 },
    ],
  },
  '3028': {
    itemId: '3028',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'harmony', harmonyHpRegenFromManaRegen: true }],
  },
  '3035': {
    itemId: '3035',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'last_whisper', armorPenPercent: 20 }],
  },
  '3036': {
    itemId: '3036',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'last_whisper', armorPenPercent: 35 }],
  },
  '3135': {
    itemId: '3135',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'dissolve', magicPenPercent: 40 }],
  },
  '3916': {
    itemId: '3916',
    category: 'unique_stat',
    uniqueStats: [{ groupId: 'touch_of_death', magicPenFlat: 15 }],
  },
};
