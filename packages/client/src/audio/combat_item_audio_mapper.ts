import type { SpellVisualEvent } from '@zoonexus/shared';
import type { AudioClipId } from './audio_types';

const TEAR_STACK_ITEM_IDS: ReadonlySet<string> = new Set(['3070', '3003', '3004']);

const TEAR_EVOLVED_MAP: Readonly<Record<string, string>> = {
  '3003': '3040', // Archangel's -> Seraph's Embrace
  '3004': '3042', // Manamune -> Muramana
};

const POTION_ITEM_IDS: ReadonlySet<string> = new Set(['2003', '2031', '2033']);

const ELIXIR_ITEM_IDS: ReadonlySet<string> = new Set(['2138', '2139', '2140']);

const POWER_STACK_ITEM_IDS: ReadonlySet<string> = new Set([
  '3027', // Rod of Ages
  '3124', // Guinsoo's Rageblade
  '3191', // Seeker's Armguard
  '1082', // The Dark Seal
  '3041', // Mejai's Soulstealer
  '3072', // Bloodthirster / Stacking passive items
]);

const ITEM_ACTIVE_BEHAVIOR_CLIPS: Readonly<Record<string, AudioClipId>> = {
  // Part A unique item actives / passives
  consume_health_potion: 'sfx_item_potion',
  consume_refillable_potion: 'sfx_item_potion',
  consume_corrupting_potion: 'sfx_item_potion',
  consume_elixir_iron: 'sfx_item_elixir',
  consume_elixir_sorcery: 'sfx_item_elixir',
  consume_elixir_wrath: 'sfx_item_elixir',
  active_redemption_start: 'sfx_item_redemption_cast',
  active_redemption: 'sfx_item_redemption_cast',
  active_redemption_detonate: 'sfx_item_redemption_impact',
  active_righteous_glory_start: 'sfx_item_righteous_glory_cast',
  active_righteous_glory: 'sfx_item_righteous_glory_cast',
  active_righteous_glory_shockwave: 'sfx_item_shockwave_slam',
  active_crescent_tiamat: 'sfx_item_hydra_active',
  active_crescent_titanic: 'sfx_item_hydra_active',
  active_hextech_glp: 'sfx_item_hextech_glp',
  active_hextech_protobelt: 'sfx_item_hextech_protobelt',
  active_twin_shadows: 'sfx_item_spooky_ghosts_cast',
  active_frost_queens_claim: 'sfx_item_spooky_ghosts_cast',
  active_quicksilver: 'sfx_item_cleanse',
  active_scimitar: 'sfx_item_cleanse',
  active_mikaels: 'sfx_item_cleanse',
  active_bilgewater_cutlass: 'sfx_item_siphon_slow',
  active_botrk: 'sfx_item_siphon_slow',
  active_hextech_gunblade: 'sfx_item_siphon_slow',
  active_randuins: 'sfx_item_frost_slow',
  active_zhonyas: 'sfx_item_stasis',
  active_locket: 'sfx_item_shield_pop',
  active_face_of_mountain: 'sfx_item_face_nova',
  active_gargoyle: 'sfx_item_shield_pop',
  active_knights_vow: 'sfx_item_ally_link',
  active_zekes: 'sfx_item_ally_link',
  mana_shield_seraphs: 'sfx_item_shield_pop',
  lifeline_proc: 'sfx_item_shield_pop',
  spell_shield_block: 'sfx_item_spell_shield_break',
  spellblade_proc: 'sfx_item_spellblade_hit',
  spellblade_iceborn: 'sfx_item_iceborn_hit',
  thorns_reflect: 'sfx_item_thorns_block',
  shojin_awakened_dragon: 'sfx_item_awakened_dragon',
  shojin_refund: 'sfx_item_awakened_dragon',
  nightstalker_proc: 'sfx_item_assassin_ambush',
  zekes_storm: 'sfx_item_zekes_storm',

  // Part B reused non-item SFX mappings
  active_youmuus: 'sfx_sum_ghost',
  active_talisman: 'sfx_sum_ghost',
  active_spellbinder: 'sfx_sum_ghost',
  echo_proc: 'sfx_item_echo_burst',
  hextech_revolver_bolt: 'sfx_item_echo_burst',
  energized_shiv: 'sfx_item_energized_lightning',
  energized_proc: 'sfx_item_energized_lightning',
};

const MONSTER_ATTACK_MAP: Readonly<Record<string, { clip: AudioClipId; pitchRate: number }>> = {
  big_golem: { clip: 'sfx_mob_scarecrow_atk', pitchRate: 1 },
  small_golem: { clip: 'sfx_mob_scarecrow_atk', pitchRate: 1.17 },
  giant_wolf: { clip: 'sfx_mob_hog_atk', pitchRate: 1 },
  lesser_wolf: { clip: 'sfx_mob_hog_atk', pitchRate: 1.17 },
  big_wraith: { clip: 'sfx_mob_crow_atk', pitchRate: 1 },
  lesser_wraith: { clip: 'sfx_mob_crow_atk', pitchRate: 1.17 },
  vilemaw: { clip: 'sfx_boss_bramblehorn_atk', pitchRate: 1 },
};

const MONSTER_DEATH_MAP: Readonly<Record<string, { clip: AudioClipId; pitchRate: number }>> = {
  big_golem: { clip: 'sfx_mob_scarecrow_death', pitchRate: 1 },
  small_golem: { clip: 'sfx_mob_scarecrow_death', pitchRate: 1.17 },
  giant_wolf: { clip: 'sfx_mob_hog_death', pitchRate: 1 },
  lesser_wolf: { clip: 'sfx_mob_hog_death', pitchRate: 1.17 },
  big_wraith: { clip: 'sfx_mob_crow_death', pitchRate: 1 },
  lesser_wraith: { clip: 'sfx_mob_crow_death', pitchRate: 1.17 },
  vilemaw: { clip: 'sfx_boss_bramblehorn_death', pitchRate: 1 },
};

export function resolveMonsterAttackSound(
  monsterType: string | undefined
): { clip: AudioClipId; pitchRate: number } | null {
  if (!monsterType) return null;
  return MONSTER_ATTACK_MAP[monsterType] ?? null;
}

export function resolveMonsterDeathSound(
  monsterType: string | undefined
): { clip: AudioClipId; pitchRate: number } | null {
  if (!monsterType) return null;
  return MONSTER_DEATH_MAP[monsterType] ?? null;
}

export function isTearStackItem(itemId: string): boolean {
  return TEAR_STACK_ITEM_IDS.has(itemId);
}

export function isTearEvolutionTransition(prevItemId: string, nextItemId: string): boolean {
  return TEAR_EVOLVED_MAP[prevItemId] === nextItemId;
}

export function isPotionItem(itemId: string): boolean {
  return POTION_ITEM_IDS.has(itemId);
}

export function isElixirItem(itemId: string): boolean {
  return ELIXIR_ITEM_IDS.has(itemId);
}

export function isPowerStackItem(itemId: string): boolean {
  return POWER_STACK_ITEM_IDS.has(itemId);
}

export function resolveItemBehaviorClip(behaviorId: string, isActive?: boolean): AudioClipId | null {
  if (behaviorId === 'cleave_tiamat' || behaviorId === 'cleave_titanic') {
    return isActive === true ? 'sfx_item_hydra_active' : null;
  }
  if (behaviorId in ITEM_ACTIVE_BEHAVIOR_CLIPS) {
    return ITEM_ACTIVE_BEHAVIOR_CLIPS[behaviorId]!;
  }
  if (behaviorId.includes('redemption') && behaviorId.includes('detonate')) {
    return 'sfx_item_redemption_impact';
  }
  if (behaviorId.includes('redemption')) return 'sfx_item_redemption_cast';
  if (behaviorId.includes('righteous_glory')) return 'sfx_item_righteous_glory_cast';
  if (behaviorId.includes('spooky') || behaviorId.includes('twin_shadows') || behaviorId.includes('frost_queens')) {
    return 'sfx_item_spooky_ghosts_cast';
  }
  if (behaviorId.includes('locket') || behaviorId.includes('gargoyle')) return 'sfx_item_shield_pop';
  if (behaviorId.includes('face_of_mountain')) return 'sfx_item_face_nova';
  if (behaviorId.includes('quicksilver') || behaviorId.includes('scimitar') || behaviorId.includes('mikael')) {
    return 'sfx_item_cleanse';
  }
  if (behaviorId.includes('youmuus') || behaviorId.includes('talisman') || behaviorId.includes('spellbinder')) {
    return 'sfx_sum_ghost';
  }
  if (behaviorId.includes('botrk') || behaviorId.includes('cutlass') || behaviorId.includes('gunblade')) {
    return 'sfx_item_siphon_slow';
  }
  if (behaviorId.includes('stasis') || behaviorId.includes('zhonyas')) return 'sfx_item_stasis';
  if (behaviorId.includes('randuins') || behaviorId.includes('frost')) return 'sfx_item_frost_slow';
  if (behaviorId.includes('knights_vow') || behaviorId.includes('zekes')) return 'sfx_item_ally_link';
  return null;
}

export function resolveChainLightningClip(evt: Extract<SpellVisualEvent, { type: 'item_chain_lightning' }>): AudioClipId {
  void evt;
  return 'sfx_item_energized_lightning';
}

export function resolveProjectileVolleyClip(
  evt: Extract<SpellVisualEvent, { type: 'item_projectile_volley' }>
): AudioClipId {
  return evt.style === 'ice_bolt' ? 'sfx_item_hextech_glp' : 'sfx_item_hextech_protobelt';
}
