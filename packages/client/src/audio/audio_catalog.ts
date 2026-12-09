import type {
  AudioClipId,
  AudioClipMetadata,
  MixerChannel,
} from "./audio_types";

interface ClipSpecOverrides {
  loop?: boolean;
  volumeTrim?: number;
  cooldownMs?: number;
  maxConcurrent?: number;
  pitchJitter?: number;
}

function makeClip(
  id: AudioClipId,
  relPath: string,
  channel: MixerChannel,
  overrides: ClipSpecOverrides = {},
): readonly [AudioClipId, AudioClipMetadata] {
  return [
    id,
    {
      id,
      path: `/audio/${relPath}`,
      channel,
      loop: overrides.loop ?? false,
      volumeTrim: overrides.volumeTrim ?? 1,
      cooldownMs: overrides.cooldownMs ?? 0,
      maxConcurrent: overrides.maxConcurrent ?? 4,
      pitchJitter: overrides.pitchJitter ?? 0,
    },
  ];
}

function makeBatch<T extends AudioClipId>(
  dir: string,
  channel: MixerChannel,
  ids: readonly T[],
  overrides: Readonly<Partial<Record<AudioClipId, ClipSpecOverrides>>> = {},
  defaults: ClipSpecOverrides = {},
): (readonly [AudioClipId, AudioClipMetadata])[] {
  return ids.map((id) =>
    makeClip(id, `${dir}/${id}.mp3`, channel, {
      ...defaults,
      ...(overrides[id] ?? {}),
    }),
  );
}

const MUSIC_ENTRIES = makeBatch(
  "music",
  "music",
  [
    "mus_champ_select",
    "mus_main_game",
    "mus_stinger_victory",
    "mus_stinger_defeat",
  ],
  {
    mus_champ_select: { loop: true, volumeTrim: 0.75, maxConcurrent: 2 },
    mus_main_game: { loop: true, volumeTrim: 0.72, maxConcurrent: 2 },
    mus_stinger_victory: { volumeTrim: 0.85, maxConcurrent: 1 },
    mus_stinger_defeat: { volumeTrim: 0.85, maxConcurrent: 1 },
  },
);

const ANNOUNCER_ENTRIES = makeBatch(
  "announcer",
  "announcer",
  [
    "ann_ace",
    "ann_ally_slain",
    "ann_base_under_attack",
    "ann_boss_ally_slain",
    "ann_boss_enemy_slain",
    "ann_boss_spawn",
    "ann_defeat",
    "ann_double_kill_ally",
    "ann_double_kill_enemy",
    "ann_enemy_slain",
    "ann_executed",
    "ann_first_blood",
    "ann_inhib_ally_down",
    "ann_inhib_enemy_down",
    "ann_inhib_respawned_ally",
    "ann_inhib_respawned_enemy",
    "ann_inhib_respawning_ally",
    "ann_inhib_respawning_enemy",
    "ann_minions_30s",
    "ann_minions_spawn",
    "ann_shutdown",
    "ann_triple_kill_ally",
    "ann_triple_kill_enemy",
    "ann_turret_ally_down",
    "ann_turret_enemy_down",
    "ann_victory",
    "ann_welcome",
    "ann_well_ally_cap",
    "ann_well_enemy_cap",
    "ann_wells_unlock",
    "ann_you_slain",
    "ann_you_slain_enemy",
  ],
  {},
  { volumeTrim: 0.95, maxConcurrent: 1 },
);

const UI_ENTRIES = makeBatch(
  "ui",
  "ui",
  [
    "sfx_ui_champ_lock",
    "sfx_ui_champ_select_enter",
    "sfx_ui_champ_swap",
    "sfx_ui_chat_ingame",
    "sfx_ui_chat_lobby",
    "sfx_ui_chat_send",
    "sfx_ui_click",
    "sfx_ui_countdown_tick",
    "sfx_ui_error_blocked",
    "sfx_ui_hover",
    "sfx_ui_lobby_join",
    "sfx_ui_lobby_ready",
    "sfx_ui_match_start",
    "sfx_ui_panel_close",
    "sfx_ui_panel_open",
    "sfx_ui_slot_swap",
    "sfx_ui_summoner_swap",
  ],
  {
    sfx_ui_hover: {
      volumeTrim: 0.45,
      cooldownMs: 90,
      maxConcurrent: 2,
      pitchJitter: 0.04,
    },
    sfx_ui_click: {
      volumeTrim: 0.72,
      cooldownMs: 50,
      maxConcurrent: 3,
      pitchJitter: 0.03,
    },
    sfx_ui_error_blocked: {
      volumeTrim: 0.75,
      cooldownMs: 260,
      maxConcurrent: 1,
    },
    sfx_ui_countdown_tick: {
      volumeTrim: 0.65,
      cooldownMs: 400,
      maxConcurrent: 1,
    },
  },
  { volumeTrim: 0.8, cooldownMs: 60, maxConcurrent: 3 },
);

const CORE_ENTRIES = makeBatch(
  "core",
  "sfx",
  [
    "sfx_attack_click",
    "sfx_combat_crit",
    "sfx_fountain_heal",
    "sfx_gold_earn",
    "sfx_level_up",
    "sfx_move_click",
    "sfx_player_death",
    "sfx_player_respawn",
    "sfx_shield_break",
    "sfx_shop_buy",
    "sfx_shop_close",
    "sfx_shop_open",
    "sfx_shop_sell",
    "sfx_shop_undo",
    "sfx_spell_upgrade",
    "sfx_turret_aggro_alert",
    "sfx_unit_inspect",
  ],
  {
    sfx_move_click: {
      volumeTrim: 0.55,
      cooldownMs: 110,
      maxConcurrent: 2,
      pitchJitter: 0.06,
    },
    sfx_attack_click: {
      volumeTrim: 0.65,
      cooldownMs: 110,
      maxConcurrent: 2,
      pitchJitter: 0.05,
    },
    sfx_combat_crit: {
      volumeTrim: 0.85,
      cooldownMs: 90,
      maxConcurrent: 3,
      pitchJitter: 0.05,
    },
    sfx_gold_earn: {
      volumeTrim: 0.7,
      cooldownMs: 120,
      maxConcurrent: 3,
      pitchJitter: 0.06,
    },
    sfx_fountain_heal: { volumeTrim: 0.55, cooldownMs: 1400, maxConcurrent: 1 },
    sfx_turret_aggro_alert: {
      volumeTrim: 0.9,
      cooldownMs: 1200,
      maxConcurrent: 1,
    },
    sfx_shield_break: { volumeTrim: 0.82, cooldownMs: 150, maxConcurrent: 3 },
  },
  { volumeTrim: 0.82, cooldownMs: 60, maxConcurrent: 3 },
);

const STRUCTURE_ENTRIES = makeBatch(
  "structures",
  "sfx",
  [
    "sfx_fountain_laser",
    "sfx_obj_inhibitor_explode",
    "sfx_obj_inhibitor_respawn",
    "sfx_obj_inner_turret_explode",
    "sfx_obj_nexus_explode",
    "sfx_obj_outer_turret_explode",
    "sfx_turret_damaged",
    "sfx_turret_fire",
    "sfx_turret_hit",
  ],
  {
    sfx_fountain_laser: { volumeTrim: 0.85, cooldownMs: 180, maxConcurrent: 2 },
    sfx_turret_fire: {
      volumeTrim: 0.78,
      cooldownMs: 180,
      maxConcurrent: 2,
      pitchJitter: 0.04,
    },
    sfx_turret_hit: {
      volumeTrim: 0.8,
      cooldownMs: 160,
      maxConcurrent: 2,
      pitchJitter: 0.04,
    },
    sfx_turret_damaged: {
      volumeTrim: 0.6,
      cooldownMs: 320,
      maxConcurrent: 2,
      pitchJitter: 0.05,
    },
  },
  { volumeTrim: 0.9, cooldownMs: 100, maxConcurrent: 2 },
);

const MAP_ENTRIES = makeBatch(
  "map",
  "sfx",
  [
    "sfx_brush_crop_rustle",
    "sfx_primal_harvest_expire",
    "sfx_relic_pickup",
    "sfx_relic_spawn",
    "sfx_well_capture_loop",
    "sfx_well_captured",
    "sfx_well_contest",
    "sfx_well_unlock",
  ],
  {
    sfx_brush_crop_rustle: {
      volumeTrim: 0.62,
      cooldownMs: 650,
      maxConcurrent: 2,
      pitchJitter: 0.08,
    },
    sfx_well_capture_loop: { loop: true, volumeTrim: 0.65, maxConcurrent: 2 },
    sfx_well_contest: { volumeTrim: 0.82, cooldownMs: 900, maxConcurrent: 1 },
  },
  { volumeTrim: 0.84, cooldownMs: 120, maxConcurrent: 2 },
);

const MINION_ENTRIES = makeBatch(
  "minions",
  "sfx",
  [
    "sfx_minion_death",
    "sfx_minion_melee_atk",
    "sfx_minion_ranged_cast",
    "sfx_minion_ranged_hit",
    "sfx_minion_siege_fire",
    "sfx_minion_siege_hit",
  ],
  {
    sfx_minion_melee_atk: {
      volumeTrim: 0.045,
      cooldownMs: 95,
      maxConcurrent: 3,
      pitchJitter: 0.08,
    },
    sfx_minion_ranged_cast: {
      volumeTrim: 0.042,
      cooldownMs: 110,
      maxConcurrent: 3,
      pitchJitter: 0.07,
    },
    sfx_minion_ranged_hit: {
      volumeTrim: 0.045,
      cooldownMs: 95,
      maxConcurrent: 3,
      pitchJitter: 0.07,
    },
    sfx_minion_siege_fire: {
      volumeTrim: 0.065,
      cooldownMs: 180,
      maxConcurrent: 2,
      pitchJitter: 0.04,
    },
    sfx_minion_siege_hit: {
      volumeTrim: 0.068,
      cooldownMs: 160,
      maxConcurrent: 2,
      pitchJitter: 0.04,
    },
    sfx_minion_death: {
      volumeTrim: 0.05,
      cooldownMs: 110,
      maxConcurrent: 3,
      pitchJitter: 0.08,
    },
  },
);

const CAMP_MONSTER_ENTRIES = makeBatch(
  "monsters/camps",
  "sfx",
  [
    "sfx_mob_camp_reset",
    "sfx_mob_crow_atk",
    "sfx_mob_crow_death",
    "sfx_mob_crow_hit",
    "sfx_mob_hog_atk",
    "sfx_mob_hog_death",
    "sfx_mob_scarecrow_atk",
    "sfx_mob_scarecrow_death",
  ],
  {},
  { volumeTrim: 0.29, cooldownMs: 110, maxConcurrent: 3, pitchJitter: 0.06 },
);

const BOSS_MONSTER_ENTRIES = makeBatch(
  "monsters/boss",
  "sfx",
  [
    "sfx_boss_bramblehorn_aggro",
    "sfx_boss_bramblehorn_atk",
    "sfx_boss_bramblehorn_death",
    "sfx_boss_bramblehorn_shockwave_slam",
    "sfx_boss_bramblehorn_shockwave_windup",
  ],
  {
    sfx_boss_bramblehorn_atk: {
      volumeTrim: 0.34,
      cooldownMs: 180,
      maxConcurrent: 2,
      pitchJitter: 0.05,
    },
  },
  { volumeTrim: 0.36, cooldownMs: 120, maxConcurrent: 2 },
);

const SUMMONER_ENTRIES = makeBatch(
  "summoner",
  "sfx",
  [
    "sfx_recall_cancel",
    "sfx_recall_channel",
    "sfx_recall_complete",
    "sfx_sum_barrier",
    "sfx_sum_cleanse",
    "sfx_sum_exhaust",
    "sfx_sum_flash",
    "sfx_sum_ghost",
    "sfx_sum_heal",
    "sfx_sum_ignite",
    "sfx_sum_smite",
  ],
  {
    sfx_recall_channel: { volumeTrim: 0.78, cooldownMs: 250, maxConcurrent: 3 },
    sfx_sum_flash: { volumeTrim: 0.6, cooldownMs: 80, maxConcurrent: 3 },
  },
  { volumeTrim: 0.85, cooldownMs: 80, maxConcurrent: 3 },
);

const ITEM_ENTRIES = makeBatch(
  "items",
  "sfx",
  [
    "sfx_item_ally_link",
    "sfx_item_assassin_ambush",
    "sfx_item_awakened_dragon",
    "sfx_item_burn_curse",
    "sfx_item_cleanse",
    "sfx_item_echo_burst",
    "sfx_item_elixir",
    "sfx_item_energized_lightning",
    "sfx_item_face_nova",
    "sfx_item_fountain_refill",
    "sfx_item_frost_slow",
    "sfx_item_hextech_glp",
    "sfx_item_hextech_protobelt",
    "sfx_item_hydra_active",
    "sfx_item_iceborn_hit",
    "sfx_item_immolate_aura",
    "sfx_item_mana_stack",
    "sfx_item_potion",
    "sfx_item_power_stack",
    "sfx_item_redemption_cast",
    "sfx_item_redemption_impact",
    "sfx_item_righteous_glory_cast",
    "sfx_item_shield_pop",
    "sfx_item_shockwave_slam",
    "sfx_item_siphon_slow",
    "sfx_item_spell_shield_arm",
    "sfx_item_spell_shield_break",
    "sfx_item_spellblade_hit",
    "sfx_item_spellblade_prime",
    "sfx_item_spooky_ghosts_cast",
    "sfx_item_spooky_ghosts_hit",
    "sfx_item_stasis",
    "sfx_item_tear_evolve",
    "sfx_item_thorns_block",
    "sfx_item_zekes_storm",
  ],
  {
    sfx_item_immolate_aura: { loop: true, volumeTrim: 0.11, maxConcurrent: 2 },
    sfx_item_burn_curse: {
      volumeTrim: 0.55,
      cooldownMs: 420,
      maxConcurrent: 2,
      pitchJitter: 0.06,
    },
    sfx_item_mana_stack: {
      volumeTrim: 0.58,
      cooldownMs: 300,
      maxConcurrent: 2,
      pitchJitter: 0.04,
    },
    sfx_item_power_stack: {
      volumeTrim: 0.58,
      cooldownMs: 300,
      maxConcurrent: 2,
      pitchJitter: 0.04,
    },
    sfx_item_thorns_block: {
      volumeTrim: 0.65,
      cooldownMs: 250,
      maxConcurrent: 2,
      pitchJitter: 0.05,
    },
  },
  { volumeTrim: 0.8, cooldownMs: 110, maxConcurrent: 3 },
);

const KIKICHA_ENTRIES = [
  ...makeBatch(
    "champions/kikicha/vo",
    "sfx",
    [
      "vo_kikicha_pick",
      "vo_kikicha_ctrl1",
      "vo_kikicha_ctrl2",
      "vo_kikicha_ctrl3",
      "vo_kikicha_ctrl4",
    ],
    { vo_kikicha_ctrl3: { loop: true, volumeTrim: 0.78, maxConcurrent: 2 } },
    { volumeTrim: 0.9, cooldownMs: 350, maxConcurrent: 2 },
  ),
  ...makeBatch(
    "champions/kikicha/sfx",
    "sfx",
    [
      "sfx_kikicha_aa_cast",
      "sfx_kikicha_aa_hit",
      "sfx_kikicha_p_charm",
      "sfx_kikicha_q_cast",
      "sfx_kikicha_q_hit",
      "sfx_kikicha_w_telegraph",
      "sfx_kikicha_w_detonate",
      "sfx_kikicha_e_cast",
      "sfx_kikicha_e_hit",
      "sfx_kikicha_r_dash",
      "sfx_kikicha_r_impact",
    ],
    {
      sfx_kikicha_aa_cast: {
        volumeTrim: 0.72,
        cooldownMs: 90,
        maxConcurrent: 3,
        pitchJitter: 0.06,
      },
      sfx_kikicha_aa_hit: {
        volumeTrim: 0.74,
        cooldownMs: 90,
        maxConcurrent: 3,
        pitchJitter: 0.06,
      },
    },
    { volumeTrim: 0.85, cooldownMs: 80, maxConcurrent: 3 },
  ),
];

const LILY_ENTRIES = [
  ...makeBatch(
    "champions/lily/vo",
    "sfx",
    [
      "vo_lily_pick",
      "vo_lily_ctrl1",
      "vo_lily_ctrl2",
      "vo_lily_ctrl3",
      "vo_lily_ctrl4",
    ],
    { vo_lily_ctrl3: { loop: true, volumeTrim: 0.78, maxConcurrent: 2 } },
    { volumeTrim: 0.9, cooldownMs: 350, maxConcurrent: 2 },
  ),
  ...makeBatch(
    "champions/lily/sfx",
    "sfx",
    [
      "sfx_lily_aa_cast",
      "sfx_lily_aa_hit",
      "sfx_lily_p_sprout",
      "sfx_lily_p_collect",
      "sfx_lily_p_attack_accent",
      "sfx_lily_q_cast",
      "sfx_lily_q_hit",
      "sfx_lily_w_plant",
      "sfx_lily_w_arm",
      "sfx_lily_w_trigger",
      "sfx_lily_e_hop_land",
      "sfx_lily_e_bite",
      "sfx_lily_r_cast",
      "sfx_lily_r_incoming",
      "sfx_lily_r_impact",
    ],
    {
      sfx_lily_aa_cast: {
        volumeTrim: 0.72,
        cooldownMs: 90,
        maxConcurrent: 3,
        pitchJitter: 0.06,
      },
      sfx_lily_aa_hit: {
        volumeTrim: 0.74,
        cooldownMs: 90,
        maxConcurrent: 3,
        pitchJitter: 0.06,
      },
      sfx_lily_e_hop_land: {
        volumeTrim: 0.82,
        cooldownMs: 90,
        maxConcurrent: 2,
        pitchJitter: 0.07,
      },
    },
    { volumeTrim: 0.85, cooldownMs: 80, maxConcurrent: 3 },
  ),
];

const IGNATIUS_ENTRIES = [
  ...makeBatch(
    "champions/ignatius/vo",
    "sfx",
    [
      "vo_ignatius_pick",
      "vo_ignatius_ctrl1",
      "vo_ignatius_ctrl2",
      "vo_ignatius_ctrl3",
      "vo_ignatius_ctrl4",
    ],
    { vo_ignatius_ctrl3: { loop: true, volumeTrim: 0.78, maxConcurrent: 2 } },
    { volumeTrim: 0.9, cooldownMs: 350, maxConcurrent: 2 },
  ),
  ...makeBatch(
    "champions/ignatius/sfx",
    "sfx",
    [
      "sfx_ignatius_aa_cast",
      "sfx_ignatius_aa_hit",
      "sfx_ignatius_p_ash",
      "sfx_ignatius_q_loop",
      "sfx_ignatius_q_burn",
      "sfx_ignatius_q_burst",
      "sfx_ignatius_q_end",
      "sfx_ignatius_w_cast",
      "sfx_ignatius_w_zone_loop",
      "sfx_ignatius_w_shield",
      "sfx_ignatius_e_reach",
      "sfx_ignatius_e_latch",
      "sfx_ignatius_e_pull",
      "sfx_ignatius_r_channel",
      "sfx_ignatius_r_aura",
      "sfx_ignatius_r_surge",
      "sfx_ignatius_r_cancel",
    ],
    {
      sfx_ignatius_aa_cast: {
        volumeTrim: 0.72,
        cooldownMs: 90,
        maxConcurrent: 3,
        pitchJitter: 0.06,
      },
      sfx_ignatius_aa_hit: {
        volumeTrim: 0.76,
        cooldownMs: 90,
        maxConcurrent: 3,
        pitchJitter: 0.06,
      },
      sfx_ignatius_q_loop: { loop: true, volumeTrim: 0.3, maxConcurrent: 2 },
      sfx_ignatius_q_burn: {
        volumeTrim: 0.24,
        cooldownMs: 220,
        maxConcurrent: 3,
        pitchJitter: 0.07,
      },
      sfx_ignatius_q_burst: {
        volumeTrim: 0.34,
        cooldownMs: 80,
        maxConcurrent: 3,
      },
      sfx_ignatius_q_end: {
        volumeTrim: 0.34,
        cooldownMs: 80,
        maxConcurrent: 3,
      },
      sfx_ignatius_w_zone_loop: {
        loop: true,
        volumeTrim: 0.72,
        maxConcurrent: 2,
      },
      sfx_ignatius_r_aura: {
        volumeTrim: 0.85,
        cooldownMs: 250,
        maxConcurrent: 2,
      },
    },
    { volumeTrim: 0.85, cooldownMs: 80, maxConcurrent: 3 },
  ),
];

const ALL_ENTRIES: readonly (readonly [AudioClipId, AudioClipMetadata])[] = [
  ...MUSIC_ENTRIES,
  ...ANNOUNCER_ENTRIES,
  ...UI_ENTRIES,
  ...CORE_ENTRIES,
  ...STRUCTURE_ENTRIES,
  ...MAP_ENTRIES,
  ...MINION_ENTRIES,
  ...CAMP_MONSTER_ENTRIES,
  ...BOSS_MONSTER_ENTRIES,
  ...SUMMONER_ENTRIES,
  ...ITEM_ENTRIES,
  ...KIKICHA_ENTRIES,
  ...LILY_ENTRIES,
  ...IGNATIUS_ENTRIES,
];

export const AUDIO_CATALOG: Readonly<Record<AudioClipId, AudioClipMetadata>> =
  Object.fromEntries(ALL_ENTRIES) as Record<AudioClipId, AudioClipMetadata>;

export const ALL_AUDIO_CLIP_IDS: readonly AudioClipId[] = ALL_ENTRIES.map(
  ([id]) => id,
);

export const CHAMPION_PICK_VO_BY_ID: Readonly<Record<string, AudioClipId>> = {
  kikicha: "vo_kikicha_pick",
  lily: "vo_lily_pick",
  ignatius: "vo_ignatius_pick",
};

export const CHAMPION_EMOTE_VO_BY_ID: Readonly<
  Record<
    string,
    Readonly<Record<"joke" | "taunt" | "dance" | "laugh", AudioClipId>>
  >
> = {
  kikicha: {
    joke: "vo_kikicha_ctrl1",
    taunt: "vo_kikicha_ctrl2",
    dance: "vo_kikicha_ctrl3",
    laugh: "vo_kikicha_ctrl4",
  },
  lily: {
    joke: "vo_lily_ctrl1",
    taunt: "vo_lily_ctrl2",
    dance: "vo_lily_ctrl3",
    laugh: "vo_lily_ctrl4",
  },
  ignatius: {
    joke: "vo_ignatius_ctrl1",
    taunt: "vo_ignatius_ctrl2",
    dance: "vo_ignatius_ctrl3",
    laugh: "vo_ignatius_ctrl4",
  },
};

export function getAudioClipMetadata(id: AudioClipId): AudioClipMetadata {
  return AUDIO_CATALOG[id];
}
