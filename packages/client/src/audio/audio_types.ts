import type { AudioChannel } from '../settings/client_settings';

export type MixerChannel = Exclude<AudioChannel, 'master'>;

export type MusicTrackId =
  | 'mus_champ_select'
  | 'mus_main_game'
  | 'mus_stinger_victory'
  | 'mus_stinger_defeat';

export type AnnouncerClipId =
  | 'ann_ace'
  | 'ann_ally_slain'
  | 'ann_base_under_attack'
  | 'ann_boss_ally_slain'
  | 'ann_boss_enemy_slain'
  | 'ann_boss_spawn'
  | 'ann_defeat'
  | 'ann_double_kill_ally'
  | 'ann_double_kill_enemy'
  | 'ann_enemy_slain'
  | 'ann_executed'
  | 'ann_first_blood'
  | 'ann_inhib_ally_down'
  | 'ann_inhib_enemy_down'
  | 'ann_inhib_respawned_ally'
  | 'ann_inhib_respawned_enemy'
  | 'ann_inhib_respawning_ally'
  | 'ann_inhib_respawning_enemy'
  | 'ann_minions_30s'
  | 'ann_minions_spawn'
  | 'ann_shutdown'
  | 'ann_triple_kill_ally'
  | 'ann_triple_kill_enemy'
  | 'ann_turret_ally_down'
  | 'ann_turret_enemy_down'
  | 'ann_victory'
  | 'ann_welcome'
  | 'ann_well_ally_cap'
  | 'ann_well_enemy_cap'
  | 'ann_wells_unlock'
  | 'ann_you_slain'
  | 'ann_you_slain_enemy';

export type UiClipId =
  | 'sfx_ui_champ_lock'
  | 'sfx_ui_champ_select_enter'
  | 'sfx_ui_champ_swap'
  | 'sfx_ui_chat_ingame'
  | 'sfx_ui_chat_lobby'
  | 'sfx_ui_chat_send'
  | 'sfx_ui_click'
  | 'sfx_ui_countdown_tick'
  | 'sfx_ui_error_blocked'
  | 'sfx_ui_hover'
  | 'sfx_ui_lobby_join'
  | 'sfx_ui_lobby_ready'
  | 'sfx_ui_match_start'
  | 'sfx_ui_panel_close'
  | 'sfx_ui_panel_open'
  | 'sfx_ui_slot_swap'
  | 'sfx_ui_summoner_swap';

export type CoreClipId =
  | 'sfx_attack_click'
  | 'sfx_combat_crit'
  | 'sfx_fountain_heal'
  | 'sfx_gold_earn'
  | 'sfx_level_up'
  | 'sfx_move_click'
  | 'sfx_player_death'
  | 'sfx_player_respawn'
  | 'sfx_shield_break'
  | 'sfx_shop_buy'
  | 'sfx_shop_close'
  | 'sfx_shop_open'
  | 'sfx_shop_sell'
  | 'sfx_shop_undo'
  | 'sfx_spell_upgrade'
  | 'sfx_turret_aggro_alert'
  | 'sfx_unit_inspect';

export type StructureClipId =
  | 'sfx_fountain_laser'
  | 'sfx_obj_inhibitor_explode'
  | 'sfx_obj_inhibitor_respawn'
  | 'sfx_obj_inner_turret_explode'
  | 'sfx_obj_nexus_explode'
  | 'sfx_obj_outer_turret_explode'
  | 'sfx_turret_damaged'
  | 'sfx_turret_fire'
  | 'sfx_turret_hit';

export type MapClipId =
  | 'sfx_brush_crop_rustle'
  | 'sfx_primal_harvest_expire'
  | 'sfx_relic_pickup'
  | 'sfx_relic_spawn'
  | 'sfx_well_capture_loop'
  | 'sfx_well_captured'
  | 'sfx_well_contest'
  | 'sfx_well_unlock';

export type MinionClipId =
  | 'sfx_minion_death'
  | 'sfx_minion_melee_atk'
  | 'sfx_minion_ranged_cast'
  | 'sfx_minion_ranged_hit'
  | 'sfx_minion_siege_fire'
  | 'sfx_minion_siege_hit';

export type MonsterClipId =
  | 'sfx_mob_camp_reset'
  | 'sfx_mob_crow_atk'
  | 'sfx_mob_crow_death'
  | 'sfx_mob_crow_hit'
  | 'sfx_mob_hog_atk'
  | 'sfx_mob_hog_death'
  | 'sfx_mob_scarecrow_atk'
  | 'sfx_mob_scarecrow_death'
  | 'sfx_boss_bramblehorn_aggro'
  | 'sfx_boss_bramblehorn_atk'
  | 'sfx_boss_bramblehorn_death'
  | 'sfx_boss_bramblehorn_shockwave_slam'
  | 'sfx_boss_bramblehorn_shockwave_windup';

export type SummonerClipId =
  | 'sfx_recall_cancel'
  | 'sfx_recall_channel'
  | 'sfx_recall_complete'
  | 'sfx_sum_barrier'
  | 'sfx_sum_cleanse'
  | 'sfx_sum_exhaust'
  | 'sfx_sum_flash'
  | 'sfx_sum_ghost'
  | 'sfx_sum_heal'
  | 'sfx_sum_ignite'
  | 'sfx_sum_smite';

export type ItemClipId =
  | 'sfx_item_ally_link'
  | 'sfx_item_assassin_ambush'
  | 'sfx_item_awakened_dragon'
  | 'sfx_item_burn_curse'
  | 'sfx_item_cleanse'
  | 'sfx_item_echo_burst'
  | 'sfx_item_elixir'
  | 'sfx_item_energized_lightning'
  | 'sfx_item_face_nova'
  | 'sfx_item_fountain_refill'
  | 'sfx_item_frost_slow'
  | 'sfx_item_hextech_glp'
  | 'sfx_item_hextech_protobelt'
  | 'sfx_item_hydra_active'
  | 'sfx_item_iceborn_hit'
  | 'sfx_item_immolate_aura'
  | 'sfx_item_mana_stack'
  | 'sfx_item_potion'
  | 'sfx_item_power_stack'
  | 'sfx_item_redemption_cast'
  | 'sfx_item_redemption_impact'
  | 'sfx_item_righteous_glory_cast'
  | 'sfx_item_shield_pop'
  | 'sfx_item_shockwave_slam'
  | 'sfx_item_siphon_slow'
  | 'sfx_item_spell_shield_arm'
  | 'sfx_item_spell_shield_break'
  | 'sfx_item_spellblade_hit'
  | 'sfx_item_spellblade_prime'
  | 'sfx_item_spooky_ghosts_cast'
  | 'sfx_item_spooky_ghosts_hit'
  | 'sfx_item_stasis'
  | 'sfx_item_tear_evolve'
  | 'sfx_item_thorns_block'
  | 'sfx_item_zekes_storm';

export type ChampionClipId =
  | 'vo_kikicha_pick'
  | 'vo_kikicha_ctrl1'
  | 'vo_kikicha_ctrl2'
  | 'vo_kikicha_ctrl3'
  | 'vo_kikicha_ctrl4'
  | 'sfx_kikicha_aa_cast'
  | 'sfx_kikicha_aa_hit'
  | 'sfx_kikicha_p_charm'
  | 'sfx_kikicha_q_cast'
  | 'sfx_kikicha_q_hit'
  | 'sfx_kikicha_w_telegraph'
  | 'sfx_kikicha_w_detonate'
  | 'sfx_kikicha_e_cast'
  | 'sfx_kikicha_e_hit'
  | 'sfx_kikicha_r_dash'
  | 'sfx_kikicha_r_impact'
  | 'vo_lily_pick'
  | 'vo_lily_ctrl1'
  | 'vo_lily_ctrl2'
  | 'vo_lily_ctrl3'
  | 'vo_lily_ctrl4'
  | 'sfx_lily_aa_cast'
  | 'sfx_lily_aa_hit'
  | 'sfx_lily_p_sprout'
  | 'sfx_lily_p_collect'
  | 'sfx_lily_p_attack_accent'
  | 'sfx_lily_q_cast'
  | 'sfx_lily_q_hit'
  | 'sfx_lily_w_plant'
  | 'sfx_lily_w_arm'
  | 'sfx_lily_w_trigger'
  | 'sfx_lily_e_hop_land'
  | 'sfx_lily_e_bite'
  | 'sfx_lily_r_cast'
  | 'sfx_lily_r_incoming'
  | 'sfx_lily_r_impact'
  | 'vo_ignatius_pick'
  | 'vo_ignatius_ctrl1'
  | 'vo_ignatius_ctrl2'
  | 'vo_ignatius_ctrl3'
  | 'vo_ignatius_ctrl4'
  | 'sfx_ignatius_aa_cast'
  | 'sfx_ignatius_aa_hit'
  | 'sfx_ignatius_p_ash'
  | 'sfx_ignatius_q_loop'
  | 'sfx_ignatius_q_burn'
  | 'sfx_ignatius_q_burst'
  | 'sfx_ignatius_q_end'
  | 'sfx_ignatius_w_cast'
  | 'sfx_ignatius_w_zone_loop'
  | 'sfx_ignatius_w_shield'
  | 'sfx_ignatius_e_reach'
  | 'sfx_ignatius_e_latch'
  | 'sfx_ignatius_e_pull'
  | 'sfx_ignatius_r_channel'
  | 'sfx_ignatius_r_aura'
  | 'sfx_ignatius_r_surge'
  | 'sfx_ignatius_r_cancel';

export type AudioClipId =
  | MusicTrackId
  | AnnouncerClipId
  | UiClipId
  | CoreClipId
  | StructureClipId
  | MapClipId
  | MinionClipId
  | MonsterClipId
  | SummonerClipId
  | ItemClipId
  | ChampionClipId;

export interface AudioClipMetadata {
  id: AudioClipId;
  path: string;
  channel: MixerChannel;
  loop: boolean;
  volumeTrim: number;
  cooldownMs: number;
  maxConcurrent: number;
  pitchJitter: number;
}

export interface SpatialPoint2D {
  x: number;
  z: number;
}

export interface PlayClipOptions {
  volume?: number;
  playbackRate?: number;
  pitchJitter?: number;
  loop?: boolean;
  offsetSec?: number;
  fadeInSec?: number;
  worldPos?: SpatialPoint2D;
  bypassCooldown?: boolean;
  onEnded?: () => void;
}

export interface PlaybackHandle {
  readonly id: number;
  readonly clipId: AudioClipId;
  readonly durationSec: number;
  stop: (fadeOutSec?: number) => void;
  setWorldPos: (worldPos: SpatialPoint2D) => void;
  setVolume: (volume: number) => void;
}
