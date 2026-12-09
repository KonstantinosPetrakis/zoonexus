import { EntityAnimationTrigger, getEntityWorldMetrics } from '@zoonexus/shared';

export type UnitAnimState =
  | 'idle'
  | 'move'
  | 'move_hop'
  | 'attack'
  | 'death'
  | 'spawn'
  | 'cast_q'
  | 'cast_w'
  | 'cast_e'
  | 'cast_r'
  | 'recall'
  | 'emote_joke'
  | 'emote_taunt'
  | 'emote_dance'
  | 'emote_laugh'
  | 'turn_in_place'
  | 'aggro'
  | 'attack_shockwave';

export type ClipDurationMode = 'fit' | 'compress_only';

export interface UnitClipConfig {
  clipName: string;
  loop: boolean;
  speedRatio?: number;
  holdLastFrame?: boolean;
  blendDurationSec?: number;
  interruptibleByMove?: boolean;
  preservesRecall?: boolean;
  fitDurationSec?: number;
  durationMode?: ClipDurationMode;
  minDurationSec?: number;
  maxSpeedRatio?: number;
  maxDurationSec?: number;
  releaseFraction?: number;
}

const SPELL_SLOT_TO_ANIM_TRIGGER: Readonly<Record<'Q' | 'W' | 'E' | 'R', EntityAnimationTrigger>> = {
  Q: 'cast_q',
  W: 'cast_w',
  E: 'cast_e',
  R: 'cast_r',
};

export function getSpellCastAnimTrigger(slot: 'Q' | 'W' | 'E' | 'R'): EntityAnimationTrigger {
  return SPELL_SLOT_TO_ANIM_TRIGGER[slot];
}

export interface WheelNodeConfig {
  name: string;
  radiusMeters: number;
}

export interface UnitModelSpec {
  id: string;
  glbPath: string;
  targetHeightMeters?: number;
  modelYawOffsetRad?: number;
  useTeamMaterialTinting?: boolean;
  muzzleNodeNames?: readonly string[];
  socketNodeNames?: readonly string[];
  wheelNodes?: readonly WheelNodeConfig[];
  secondaryAttackClips?: readonly string[];
  clips: Partial<Record<UnitAnimState, UnitClipConfig>>;
}

export interface ResolveUnitModelOptions {
  championId?: string;
  minionType?: 'melee' | 'ranged' | 'siege';
  monsterType?: string;
  isEmpowered?: boolean;
  isPracticeDummy?: boolean;
}

export function createStandardUnitClips(
  overrides?: Partial<Record<UnitAnimState, UnitClipConfig>>
): Partial<Record<UnitAnimState, UnitClipConfig>> {
  return {
    idle: { clipName: 'idle', loop: true, blendDurationSec: 0.14 },
    move: { clipName: 'move', loop: true, blendDurationSec: 0.1 },
    attack: {
      clipName: 'attack',
      loop: false,
      blendDurationSec: 0.08,
      interruptibleByMove: true,
      durationMode: 'compress_only',
      minDurationSec: 0.05,
      maxSpeedRatio: 2.6,
    },
    death: {
      clipName: 'death',
      loop: false,
      holdLastFrame: true,
      blendDurationSec: 0.1,
      interruptibleByMove: false,
    },
    spawn: { clipName: 'spawn', loop: false, blendDurationSec: 0.1, interruptibleByMove: true },
    ...overrides,
  };
}

function createMinionUnitClips(moveSpeedRatio: number): Partial<Record<UnitAnimState, UnitClipConfig>> {
  return createStandardUnitClips({
    idle: { clipName: 'idle', loop: true, speedRatio: 1.35, blendDurationSec: 0.12 },
    move: { clipName: 'move', loop: true, speedRatio: moveSpeedRatio, blendDurationSec: 0.08 },
    attack: {
      clipName: 'attack',
      loop: false,
      speedRatio: 1.5,
      blendDurationSec: 0.06,
      interruptibleByMove: true,
      durationMode: 'compress_only',
      minDurationSec: 0.05,
      maxSpeedRatio: 3.0,
    },
    death: {
      clipName: 'death',
      loop: false,
      speedRatio: 1.4,
      holdLastFrame: true,
      blendDurationSec: 0.08,
      interruptibleByMove: false,
    },
  });
}

export const UNIT_MODEL_REGISTRY: Record<string, UnitModelSpec> = {
  'champion:kikicha': {
    id: 'champion:kikicha',
    glbPath: '/models/champions/kikicha.glb',
    targetHeightMeters: 3.15,
    modelYawOffsetRad: 0,
    clips: createStandardUnitClips({
      cast_q: {
        clipName: 'cast_q',
        loop: false,
        releaseFraction: 0.35,
        blendDurationSec: 0.08,
        interruptibleByMove: true,
      },
      cast_w: {
        clipName: 'cast_w',
        loop: false,
        releaseFraction: 0.35,
        blendDurationSec: 0.08,
        interruptibleByMove: true,
      },
      cast_e: {
        clipName: 'cast_e',
        loop: false,
        blendDurationSec: 0.08,
        interruptibleByMove: false,
        preservesRecall: true,
      },
      cast_r: {
        clipName: 'cast_r',
        loop: false,
        blendDurationSec: 0.02,
        interruptibleByMove: false,
        durationMode: 'fit',
        minDurationSec: 0.02,
      },
      recall: { clipName: 'recall', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
      emote_joke: { clipName: 'emote_joke', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
      emote_taunt: { clipName: 'emote_taunt', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
      emote_dance: { clipName: 'emote_dance', loop: true, blendDurationSec: 0.14, interruptibleByMove: true },
      emote_laugh: { clipName: 'emote_laugh', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
    }),
  },

  'champion:ignatius': {
    id: 'champion:ignatius',
    glbPath: '/models/champions/ignatius.glb',
    targetHeightMeters: 3.35,
    modelYawOffsetRad: 0,
    muzzleNodeNames: ['projectile_origin', 'grasp_origin'],
    socketNodeNames: ['projectile_origin', 'grasp_origin', 'right_claw_origin'],
    clips: createStandardUnitClips({
      attack: {
        clipName: 'attack',
        loop: false,
        releaseFraction: 24 / 68,
        blendDurationSec: 0.08,
        interruptibleByMove: true,
        durationMode: 'compress_only',
        minDurationSec: 0.05,
        maxSpeedRatio: 2.6,
      },
      cast_q: {
        clipName: 'cast_q',
        loop: false,
        releaseFraction: 5 / 28,
        blendDurationSec: 0.08,
        interruptibleByMove: true,
      },
      cast_w: {
        clipName: 'cast_w',
        loop: false,
        releaseFraction: 14 / 50,
        blendDurationSec: 0.08,
        interruptibleByMove: false,
      },
      cast_e: {
        clipName: 'cast_e',
        loop: false,
        releaseFraction: 15 / 57,
        blendDurationSec: 0.08,
        interruptibleByMove: true,
      },
      cast_r: {
        clipName: 'cast_r',
        loop: false,
        releaseFraction: 22 / 48,
        blendDurationSec: 0.06,
        interruptibleByMove: false,
        durationMode: 'fit',
        minDurationSec: 0.1,
      },
      recall: { clipName: 'recall', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
      emote_joke: { clipName: 'emote_joke', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
      emote_taunt: { clipName: 'emote_taunt', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
      emote_dance: { clipName: 'emote_dance', loop: true, blendDurationSec: 0.14, interruptibleByMove: true },
      emote_laugh: { clipName: 'emote_laugh', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
    }),
  },

  'champion:lily': {
    id: 'champion:lily',
    glbPath: '/models/champions/lily.glb',
    targetHeightMeters: 3.1,
    modelYawOffsetRad: 0,
    muzzleNodeNames: ['projectile_origin'],
    socketNodeNames: ['projectile_origin', 'bow_grip_anchor', 'string_nock_anchor'],
    clips: createStandardUnitClips({
      move_hop: { clipName: 'move_hop', loop: true, blendDurationSec: 0.08 },
      attack: {
        clipName: 'attack',
        loop: false,
        releaseFraction: 3 / 21,
        blendDurationSec: 0.08,
        interruptibleByMove: true,
        durationMode: 'compress_only',
        minDurationSec: 0.05,
        maxSpeedRatio: 2.6,
      },
      cast_q: {
        clipName: 'cast_q',
        loop: false,
        releaseFraction: 39 / 75,
        blendDurationSec: 0.08,
        interruptibleByMove: true,
      },
      cast_w: {
        clipName: 'cast_w',
        loop: false,
        releaseFraction: 45 / 112,
        blendDurationSec: 0.08,
        interruptibleByMove: true,
      },
      cast_e: {
        clipName: 'cast_e',
        loop: false,
        blendDurationSec: 0.08,
        interruptibleByMove: true,
      },
      cast_r: {
        clipName: 'cast_r',
        loop: false,
        releaseFraction: 54 / 103,
        blendDurationSec: 0.08,
        interruptibleByMove: true,
      },
      recall: { clipName: 'recall', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
      emote_joke: { clipName: 'emote_joke', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
      emote_taunt: { clipName: 'emote_taunt', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
      emote_dance: { clipName: 'emote_dance', loop: true, blendDurationSec: 0.14, interruptibleByMove: true },
      emote_laugh: { clipName: 'emote_laugh', loop: false, blendDurationSec: 0.12, interruptibleByMove: true },
    }),
  },

  // -------------------------------------------------------------
  // LANE MINIONS (Moonlit Blue authored; Dusk Red via team_trim / team_accent)
  // -------------------------------------------------------------
  'minion:melee': {
    id: 'minion:melee',
    glbPath: '/models/minions/minion_melee.glb',
    targetHeightMeters: getEntityWorldMetrics('minion', 'melee').visualHeight,
    useTeamMaterialTinting: true,
    clips: createMinionUnitClips(1.95),
  },
  'minion:melee:primal_harvest': {
    id: 'minion:melee:primal_harvest',
    glbPath: '/models/minions/minion_melee_primal_harvest.glb',
    targetHeightMeters: getEntityWorldMetrics('minion', 'melee').visualHeight,
    useTeamMaterialTinting: true,
    clips: createMinionUnitClips(1.95),
  },
  'minion:ranged': {
    id: 'minion:ranged',
    glbPath: '/models/minions/minion_ranged.glb',
    targetHeightMeters: getEntityWorldMetrics('minion', 'ranged').visualHeight,
    useTeamMaterialTinting: true,
    muzzleNodeNames: ['release_anchor', 'projectile_origin'],
    secondaryAttackClips: ['slingshot_draw_release'],
    clips: createMinionUnitClips(1.95),
  },
  'minion:ranged:primal_harvest': {
    id: 'minion:ranged:primal_harvest',
    glbPath: '/models/minions/minion_ranged_primal_harvest.glb',
    targetHeightMeters: getEntityWorldMetrics('minion', 'ranged').visualHeight,
    useTeamMaterialTinting: true,
    muzzleNodeNames: ['release_anchor', 'projectile_origin'],
    secondaryAttackClips: ['slingshot_draw_release'],
    clips: createMinionUnitClips(1.95),
  },
  'minion:siege': {
    id: 'minion:siege',
    glbPath: '/models/minions/minion_siege.glb',
    targetHeightMeters: getEntityWorldMetrics('minion', 'siege').visualHeight,
    useTeamMaterialTinting: true,
    muzzleNodeNames: ['muzzle', 'projectile_origin'],
    wheelNodes: [
      { name: 'front_wheel', radiusMeters: 0.237 },
      { name: 'rear_wheel_left', radiusMeters: 0.16 },
      { name: 'rear_wheel_right', radiusMeters: 0.16 },
    ],
    secondaryAttackClips: ['cannon_recoil'],
    clips: createMinionUnitClips(1.7),
  },
  'minion:siege:primal_harvest': {
    id: 'minion:siege:primal_harvest',
    glbPath: '/models/minions/minion_siege_primal_harvest.glb',
    targetHeightMeters: getEntityWorldMetrics('minion', 'siege').visualHeight,
    useTeamMaterialTinting: true,
    muzzleNodeNames: ['muzzle', 'projectile_origin'],
    wheelNodes: [
      { name: 'front_wheel', radiusMeters: 0.237 },
      { name: 'rear_wheel_left', radiusMeters: 0.16 },
      { name: 'rear_wheel_right', radiusMeters: 0.16 },
    ],
    secondaryAttackClips: ['cannon_recoil'],
    clips: createMinionUnitClips(1.7),
  },

  // -------------------------------------------------------------
  // JUNGLE MONSTERS & EPIC BOSS BRAMBLEHORN
  // -------------------------------------------------------------
  'monster:big_golem': {
    id: 'monster:big_golem',
    glbPath: '/models/monsters/monster_big_golem.glb',
    targetHeightMeters: getEntityWorldMetrics('monster', 'big_golem').visualHeight,
    clips: createStandardUnitClips(),
  },
  'monster:small_golem': {
    id: 'monster:small_golem',
    glbPath: '/models/monsters/monster_small_golem.glb',
    targetHeightMeters: getEntityWorldMetrics('monster', 'small_golem').visualHeight,
    clips: createStandardUnitClips(),
  },
  'monster:giant_wolf': {
    id: 'monster:giant_wolf',
    glbPath: '/models/monsters/monster_giant_wolf.glb',
    targetHeightMeters: getEntityWorldMetrics('monster', 'giant_wolf').visualHeight,
    clips: createStandardUnitClips(),
  },
  'monster:lesser_wolf': {
    id: 'monster:lesser_wolf',
    glbPath: '/models/monsters/monster_lesser_wolf.glb',
    targetHeightMeters: getEntityWorldMetrics('monster', 'lesser_wolf').visualHeight,
    clips: createStandardUnitClips(),
  },
  'monster:big_wraith': {
    id: 'monster:big_wraith',
    glbPath: '/models/monsters/monster_big_wraith.glb',
    targetHeightMeters: getEntityWorldMetrics('monster', 'big_wraith').visualHeight,
    muzzleNodeNames: ['projectile_origin'],
    clips: createStandardUnitClips(),
  },
  'monster:lesser_wraith': {
    id: 'monster:lesser_wraith',
    glbPath: '/models/monsters/monster_lesser_wraith.glb',
    targetHeightMeters: getEntityWorldMetrics('monster', 'lesser_wraith').visualHeight,
    muzzleNodeNames: ['projectile_origin'],
    clips: createStandardUnitClips(),
  },
  'monster:vilemaw': {
    id: 'monster:vilemaw',
    glbPath: '/models/monsters/monster_vilemaw.glb',
    targetHeightMeters: getEntityWorldMetrics('monster', 'vilemaw').visualHeight,
    muzzleNodeNames: ['projectile_origin'],
    clips: createStandardUnitClips({
      turn_in_place: {
        clipName: 'turn_in_place',
        loop: false,
        blendDurationSec: 0.1,
        interruptibleByMove: true,
      },
      aggro: {
        clipName: 'aggro',
        loop: false,
        blendDurationSec: 0.08,
        interruptibleByMove: false,
      },
      attack_shockwave: {
        clipName: 'attack_shockwave',
        loop: false,
        blendDurationSec: 0.08,
        interruptibleByMove: false,
        durationMode: 'compress_only',
        minDurationSec: 0.1,
      },
    }),
  },
};

export function resolveUnitModelKey(
  entityType: string | undefined,
  options: ResolveUnitModelOptions
): string | null {
  if (options.isPracticeDummy || options.championId === 'dummy') return null;

  const category = entityType ?? 'champion';
  if (category === 'champion' && options.championId) {
    return `champion:${options.championId}`;
  }
  if (category === 'minion' && options.minionType) {
    return options.isEmpowered
      ? `minion:${options.minionType}:primal_harvest`
      : `minion:${options.minionType}`;
  }
  if (category === 'monster' && options.monsterType) {
    return `monster:${options.monsterType}`;
  }
  return null;
}

export function resolveUnitModelSpec(
  entityType: string | undefined,
  options: ResolveUnitModelOptions,
  registry: Readonly<Record<string, UnitModelSpec>> = UNIT_MODEL_REGISTRY
): UnitModelSpec | null {
  const key = resolveUnitModelKey(entityType, options);
  if (!key) return null;
  return registry[key] ?? null;
}

export function listPreloadableUnitModelSpecs(
  registry: Readonly<Record<string, UnitModelSpec>> = UNIT_MODEL_REGISTRY
): UnitModelSpec[] {
  return Object.values(registry);
}
