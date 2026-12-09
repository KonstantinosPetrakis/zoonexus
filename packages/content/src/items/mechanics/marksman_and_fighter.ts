import { ItemMechanicsSpec } from '../types';

export const MARKSMAN_AND_FIGHTER_MECHANICS: Record<string, ItemMechanicsSpec> = {
  // On-Hit, Crit, Cleave & Weapon Passives/Actives (17)
  '1043': {
    itemId: '1043',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['recurve_onhit'],
  },
  '1054': {
    itemId: '1054',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['dorans_minion_onhit', 'dorans_shield_regen'],
  },
  '1056': {
    itemId: '1056',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['dorans_minion_onhit'],
  },
  '3031': {
    itemId: '3031',
    category: 'weapon_cleave_onhit',
    uniqueStats: [{ groupId: 'unique_crit_dmg_3031', critDamageBonusPercent: 25 }],
  },
  '3044': {
    itemId: '3044',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['rage_ms'],
  },
  '3057': {
    itemId: '3057',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['spellblade_sheen'],
  },
  '3025': {
    itemId: '3025',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['spellblade_iceborn'],
  },
  '3078': {
    itemId: '3078',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['rage_ms', 'spellblade_trinity'],
  },
  '3100': {
    itemId: '3100',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['spellblade_lich_bane'],
  },
  '3077': {
    itemId: '3077',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['cleave_tiamat'],
    active: {
      behaviorId: 'active_crescent_tiamat',
      cooldownSeconds: 10,
      cooldownGroupId: 'crescent',
      targetMode: 'self',
      radiusMobaUnits: 400,
    },
  },
  '3074': {
    itemId: '3074',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['cleave_ravenous'],
    active: {
      behaviorId: 'active_crescent_tiamat',
      cooldownSeconds: 10,
      cooldownGroupId: 'crescent',
      targetMode: 'self',
      radiusMobaUnits: 400,
    },
  },
  '3748': {
    itemId: '3748',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['cleave_titanic'],
    active: {
      behaviorId: 'active_crescent_titanic',
      cooldownSeconds: 20,
      cooldownGroupId: 'crescent',
      targetMode: 'self',
    },
  },
  '3085': {
    itemId: '3085',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['runaans_bolts'],
  },
  '3091': {
    itemId: '3091',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['wits_end'],
  },
  '3115': {
    itemId: '3115',
    category: 'weapon_cleave_onhit',
    uniqueStats: [{ groupId: 'unique_cdr_3115', cooldownReductionPercent: 20 }],
    passiveBehaviors: ['nashors_onhit'],
  },
  '3124': {
    itemId: '3124',
    category: 'weapon_cleave_onhit',
    uniqueStats: [
      { groupId: 'last_whisper', armorPenPercent: 15 },
      { groupId: 'dissolve', magicPenPercent: 15 },
    ],
    passiveBehaviors: ['guinsoos_rageblade'],
  },
  '3153': {
    itemId: '3153',
    category: 'weapon_cleave_onhit',
    passiveBehaviors: ['botrk_onhit'],
    active: {
      behaviorId: 'active_botrk',
      cooldownSeconds: 90,
      targetMode: 'enemy_champion',
      rangeMobaUnits: 550,
    },
  },

  // Energized Attacks (4)
  '2015': {
    itemId: '2015',
    category: 'energized',
    passiveBehaviors: ['energized_shard'],
  },
  '3087': {
    itemId: '3087',
    category: 'energized',
    passiveBehaviors: ['energized_shiv'],
  },
  '3094': {
    itemId: '3094',
    category: 'energized',
    passiveBehaviors: ['energized_rfc'],
  },
  '3095': {
    itemId: '3095',
    category: 'energized',
    passiveBehaviors: ['energized_stormrazor'],
  },

  // AD Caster, Pen/Lethality, Lifeline, Cleanses & Drain (19)
  '3022': {
    itemId: '3022',
    category: 'ad_caster_lifeline_cleanse',
    passiveBehaviors: ['frozen_mallet_icy'],
  },
  '3033': {
    itemId: '3033',
    category: 'ad_caster_lifeline_cleanse',
    uniqueStats: [{ groupId: 'last_whisper', armorPenPercent: 25 }],
    passiveBehaviors: ['grievous_physical'],
  },
  '3123': {
    itemId: '3123',
    category: 'ad_caster_lifeline_cleanse',
    passiveBehaviors: ['grievous_physical'],
  },
  '3071': {
    itemId: '3071',
    category: 'ad_caster_lifeline_cleanse',
    passiveBehaviors: ['black_cleaver', 'rage_ms'],
  },
  '3072': {
    itemId: '3072',
    category: 'ad_caster_lifeline_cleanse',
    uniqueStats: [{ groupId: 'unique_ls_3072', lifeStealPercent: 20 }],
    passiveBehaviors: ['overheal_bloodthirster'],
  },
  '3134': {
    itemId: '3134',
    category: 'ad_caster_lifeline_cleanse',
    uniqueStats: [{ groupId: 'unique_lethality_3134', lethality: 10 }],
    passiveBehaviors: ['serrated_dirk_headhunter'],
  },
  '3142': {
    itemId: '3142',
    category: 'ad_caster_lifeline_cleanse',
    uniqueStats: [
      { groupId: 'unique_lethality_3142', lethality: 18 },
      { groupId: 'unique_ooc_ms_3142', outOfCombatMoveSpeedFlat: 40 },
    ],
    active: {
      behaviorId: 'active_youmuus',
      cooldownSeconds: 45,
      targetMode: 'self',
    },
  },
  '3147': {
    itemId: '3147',
    category: 'ad_caster_lifeline_cleanse',
    uniqueStats: [{ groupId: 'unique_lethality_3147', lethality: 21 }],
    passiveBehaviors: ['duskblade_nightstalker'],
  },
  '3814': {
    itemId: '3814',
    category: 'ad_caster_lifeline_cleanse',
    uniqueStats: [{ groupId: 'unique_lethality_3814', lethality: 18 }],
    active: {
      behaviorId: 'active_edge_of_night',
      cooldownSeconds: 40,
      targetMode: 'self',
    },
  },
  '3144': {
    itemId: '3144',
    category: 'ad_caster_lifeline_cleanse',
    active: {
      behaviorId: 'active_cutlass',
      cooldownSeconds: 90,
      targetMode: 'enemy_champion',
      rangeMobaUnits: 550,
    },
  },
  '3155': {
    itemId: '3155',
    category: 'ad_caster_lifeline_cleanse',
    passiveBehaviors: ['lifeline_hexdrinker'],
  },
  '3156': {
    itemId: '3156',
    category: 'ad_caster_lifeline_cleanse',
    passiveBehaviors: ['lifeline_maw'],
  },
  '3161': {
    itemId: '3161',
    category: 'ad_caster_lifeline_cleanse',
    passiveBehaviors: ['shojin_awakened_dragon'],
  },
  '3508': {
    itemId: '3508',
    category: 'ad_caster_lifeline_cleanse',
    uniqueStats: [{ groupId: 'unique_cdr_3508', cooldownReductionPercent: 20 }],
    passiveBehaviors: ['essence_reaver_mana_hit'],
  },
  '3812': {
    itemId: '3812',
    category: 'ad_caster_lifeline_cleanse',
    uniqueStats: [{ groupId: 'unique_omnivamp_3812', spellVampPercent: 15 }],
    passiveBehaviors: ['omnivamp_item', 'deaths_dance_bleed'],
  },
  '3140': {
    itemId: '3140',
    category: 'ad_caster_lifeline_cleanse',
    active: {
      behaviorId: 'active_quicksilver',
      cooldownSeconds: 90,
      cooldownGroupId: 'quicksilver',
      targetMode: 'self',
      usableDuringCrowdControl: true,
    },
  },
  '3139': {
    itemId: '3139',
    category: 'ad_caster_lifeline_cleanse',
    active: {
      behaviorId: 'active_scimitar',
      cooldownSeconds: 90,
      cooldownGroupId: 'quicksilver',
      targetMode: 'self',
      usableDuringCrowdControl: true,
    },
  },
  '3046': {
    itemId: '3046',
    category: 'ad_caster_lifeline_cleanse',
    passiveBehaviors: ['spectral_waltz', 'lifeline_pd'],
  },
  '3053': {
    itemId: '3053',
    category: 'ad_caster_lifeline_cleanse',
    uniqueStats: [{ groupId: 'giant_strength_3053', bonusAttackDamagePercentBase: 50 }],
    passiveBehaviors: ['lifeline_steraks'],
  },
};
