import { Color3 } from '@babylonjs/core';

export type VfxTextureId =
  | 'vfx_ring_arcane_outer'
  | 'vfx_rune_circle_swirl'
  | 'vfx_shockwave_ring_soft'
  | 'vfx_crack_impact_radial'
  | 'vfx_frost_crystal_ring'
  | 'vfx_noise_turbulence_tile'
  | 'vfx_noise_streaks_vertical'
  | 'vfx_particle_soft_glow'
  | 'vfx_particle_spark_shard'
  | 'vfx_particle_wisp_curl'
  | 'vfx_particle_flame_ember'
  | 'vfx_particle_frost_shard'
  | 'vfx_trail_ribbon_alpha';

export interface VfxTextureEntry {
  id: VfxTextureId;
  path: string;
  tileable: boolean;
}

export const VFX_TEXTURE_MANIFEST: readonly VfxTextureEntry[] = [
  { id: 'vfx_ring_arcane_outer', path: '/textures/vfx/vfx_ring_arcane_outer.png', tileable: false },
  { id: 'vfx_rune_circle_swirl', path: '/textures/vfx/vfx_rune_circle_swirl.png', tileable: false },
  { id: 'vfx_shockwave_ring_soft', path: '/textures/vfx/vfx_shockwave_ring_soft.png', tileable: false },
  { id: 'vfx_crack_impact_radial', path: '/textures/vfx/vfx_crack_impact_radial.png', tileable: false },
  { id: 'vfx_frost_crystal_ring', path: '/textures/vfx/vfx_frost_crystal_ring.png', tileable: false },
  { id: 'vfx_noise_turbulence_tile', path: '/textures/vfx/vfx_noise_turbulence_tile.png', tileable: true },
  { id: 'vfx_noise_streaks_vertical', path: '/textures/vfx/vfx_noise_streaks_vertical.png', tileable: true },
  { id: 'vfx_particle_soft_glow', path: '/textures/vfx/vfx_particle_soft_glow.png', tileable: false },
  { id: 'vfx_particle_spark_shard', path: '/textures/vfx/vfx_particle_spark_shard.png', tileable: false },
  { id: 'vfx_particle_wisp_curl', path: '/textures/vfx/vfx_particle_wisp_curl.png', tileable: false },
  { id: 'vfx_particle_flame_ember', path: '/textures/vfx/vfx_particle_flame_ember.png', tileable: false },
  { id: 'vfx_particle_frost_shard', path: '/textures/vfx/vfx_particle_frost_shard.png', tileable: false },
  { id: 'vfx_trail_ribbon_alpha', path: '/textures/vfx/vfx_trail_ribbon_alpha.png', tileable: false },
];

export interface SpellVfxPalette {
  core: Color3;
  mid: Color3;
  edge: Color3;
  glow: Color3;
}

export interface ProjectileTrailPreset {
  id: string;
  colorCore: Color3;
  colorEdge: Color3;
  halfWidthMeters: number;
  maxLengthMeters: number;
  maxSegments: number;
  fadeDurationSec: number;
}

export interface ProjectileImpactPreset {
  id: string;
  colorCore: Color3;
  colorEdge: Color3;
  sparkCount: number;
  sparkMinSize: number;
  sparkMaxSize: number;
  flashScale: number;
  durationSec: number;
}

export interface DelayedAoEVfxPreset {
  palette: SpellVfxPalette;
  outerRingTexture: VfxTextureId;
  swirlRuneTexture: VfxTextureId;
  shockwaveTexture: VfxTextureId;
  pillarHeightMeters: number;
  detonationDurationSec: number;
  wispEmitIntervalSec: number;
  detonateSparkCount: number;
}

export interface DashImpactVfxPreset {
  palette: SpellVfxPalette;
  shockwaveTexture: VfxTextureId;
  craterTexture: VfxTextureId;
  runeTexture: VfxTextureId;
  shockwaveDurationSec: number;
  domeDurationSec: number;
  decalDurationSec: number;
  pillarHeightMeters: number;
  sparkCount: number;
}

export interface BuffAuraVfxPreset {
  color: Color3;
  coreColor: Color3;
  runeTexture: VfxTextureId;
  diameterMeters: number;
  spinSpeedRadPerSec: number;
  moteEmitIntervalSec: number;
  activationBurstCount: number;
}

const KIKICHA_TWILIGHT_PALETTE: SpellVfxPalette = {
  core: new Color3(0.98, 0.85, 1.0),
  mid: new Color3(0.84, 0.28, 0.98),
  edge: new Color3(0.36, 0.08, 0.65),
  glow: new Color3(0.75, 0.22, 0.98),
};

const DEFAULT_ARCANE_PALETTE: SpellVfxPalette = {
  core: new Color3(0.9, 0.95, 1.0),
  mid: new Color3(0.45, 0.72, 1.0),
  edge: new Color3(0.18, 0.35, 0.82),
  glow: new Color3(0.35, 0.75, 1.0),
};

export const PROJECTILE_TRAIL_PRESETS: Readonly<Record<string, ProjectileTrailPreset>> = {
  kikicha_auto: {
    id: 'kikicha_auto',
    colorCore: new Color3(0.96, 0.75, 1.0),
    colorEdge: new Color3(0.62, 0.14, 0.92),
    halfWidthMeters: 0.14,
    maxLengthMeters: 2.2,
    maxSegments: 10,
    fadeDurationSec: 0.2,
  },
  kikicha_q: {
    id: 'kikicha_q',
    colorCore: new Color3(1.0, 0.82, 1.0),
    colorEdge: new Color3(0.76, 0.16, 0.98),
    halfWidthMeters: 0.32,
    maxLengthMeters: 3.6,
    maxSegments: 14,
    fadeDurationSec: 0.26,
  },
  kikicha_r_dash: {
    id: 'kikicha_r_dash',
    colorCore: new Color3(1.0, 0.85, 1.0),
    colorEdge: new Color3(0.72, 0.12, 0.95),
    halfWidthMeters: 0.55,
    maxLengthMeters: 7.5,
    maxSegments: 18,
    fadeDurationSec: 0.38,
  },
  summoner_ghost: {
    id: 'summoner_ghost',
    colorCore: new Color3(0.25, 0.92, 1.0),
    colorEdge: new Color3(0.04, 0.55, 1.0),
    halfWidthMeters: 0.38,
    maxLengthMeters: 4.5,
    maxSegments: 14,
    fadeDurationSec: 0.32,
  },
  item_spooky_ghost: {
    id: 'item_spooky_ghost',
    colorCore: new Color3(0.22, 0.72, 1.0),
    colorEdge: new Color3(0.05, 0.38, 0.98),
    halfWidthMeters: 0.26,
    maxLengthMeters: 3.2,
    maxSegments: 12,
    fadeDurationSec: 0.28,
  },
  minion_ranged: {
    id: 'minion_ranged',
    colorCore: new Color3(0.95, 0.78, 0.45),
    colorEdge: new Color3(0.55, 0.34, 0.16),
    halfWidthMeters: 0.08,
    maxLengthMeters: 1.4,
    maxSegments: 7,
    fadeDurationSec: 0.16,
  },
  minion_siege: {
    id: 'minion_siege',
    colorCore: new Color3(1.0, 0.72, 0.35),
    colorEdge: new Color3(0.68, 0.3, 0.1),
    halfWidthMeters: 0.13,
    maxLengthMeters: 2.0,
    maxSegments: 9,
    fadeDurationSec: 0.18,
  },
  minion_primal_pumpkin: {
    id: 'minion_primal_pumpkin',
    colorCore: new Color3(1.0, 0.8, 0.35),
    colorEdge: new Color3(0.88, 0.36, 0.08),
    halfWidthMeters: 0.16,
    maxLengthMeters: 2.3,
    maxSegments: 10,
    fadeDurationSec: 0.2,
  },
  crow_corn: {
    id: 'crow_corn',
    colorCore: new Color3(0.95, 0.76, 0.28),
    colorEdge: new Color3(0.45, 0.2, 0.42),
    halfWidthMeters: 0.1,
    maxLengthMeters: 1.6,
    maxSegments: 8,
    fadeDurationSec: 0.18,
  },
  elder_crow_corn: {
    id: 'elder_crow_corn',
    colorCore: new Color3(0.96, 0.7, 0.24),
    colorEdge: new Color3(0.52, 0.18, 0.36),
    halfWidthMeters: 0.14,
    maxLengthMeters: 2.0,
    maxSegments: 9,
    fadeDurationSec: 0.2,
  },
  bramblehorn_boulder: {
    id: 'bramblehorn_boulder',
    colorCore: new Color3(1.0, 0.74, 0.28),
    colorEdge: new Color3(0.55, 0.65, 0.22),
    halfWidthMeters: 0.28,
    maxLengthMeters: 3.4,
    maxSegments: 12,
    fadeDurationSec: 0.24,
  },
  ignatius_e: {
    id: 'ignatius_e',
    colorCore: new Color3(1.0, 0.56, 0.2),
    colorEdge: new Color3(0.95, 0.1, 0.04),
    halfWidthMeters: 1.05,
    maxLengthMeters: 5.2,
    maxSegments: 16,
    fadeDurationSec: 0.3,
  },
  lily_auto: {
    id: 'lily_auto',
    colorCore: new Color3(1.0, 0.78, 0.35),
    colorEdge: new Color3(0.32, 0.85, 0.25),
    halfWidthMeters: 0.14,
    maxLengthMeters: 2.4,
    maxSegments: 10,
    fadeDurationSec: 0.18,
  },
  lily_q: {
    id: 'lily_q',
    colorCore: new Color3(1.0, 0.86, 0.34),
    colorEdge: new Color3(0.28, 0.94, 0.32),
    halfWidthMeters: 0.34,
    maxLengthMeters: 4.6,
    maxSegments: 16,
    fadeDurationSec: 0.28,
  },
  lily_r: {
    id: 'lily_r',
    colorCore: new Color3(1.0, 0.62, 0.14),
    colorEdge: new Color3(0.35, 0.95, 0.24),
    halfWidthMeters: 0.44,
    maxLengthMeters: 5.5,
    maxSegments: 16,
    fadeDurationSec: 0.32,
  },
};

export const PROJECTILE_IMPACT_PRESETS: Readonly<Record<string, ProjectileImpactPreset>> = {
  kikicha_auto: {
    id: 'kikicha_auto',
    colorCore: new Color3(0.98, 0.78, 1.0),
    colorEdge: new Color3(0.68, 0.18, 0.95),
    sparkCount: 10,
    sparkMinSize: 0.14,
    sparkMaxSize: 0.32,
    flashScale: 0.9,
    durationSec: 0.2,
  },
  kikicha_q: {
    id: 'kikicha_q',
    colorCore: new Color3(1.0, 0.86, 1.0),
    colorEdge: new Color3(0.84, 0.2, 1.0),
    sparkCount: 18,
    sparkMinSize: 0.22,
    sparkMaxSize: 0.48,
    flashScale: 1.45,
    durationSec: 0.26,
  },
  minion_ranged: {
    id: 'minion_ranged',
    colorCore: new Color3(0.95, 0.76, 0.45),
    colorEdge: new Color3(0.6, 0.36, 0.15),
    sparkCount: 5,
    sparkMinSize: 0.08,
    sparkMaxSize: 0.18,
    flashScale: 0.55,
    durationSec: 0.14,
  },
  minion_siege: {
    id: 'minion_siege',
    colorCore: new Color3(1.0, 0.75, 0.35),
    colorEdge: new Color3(0.75, 0.32, 0.1),
    sparkCount: 8,
    sparkMinSize: 0.12,
    sparkMaxSize: 0.26,
    flashScale: 0.8,
    durationSec: 0.18,
  },
  minion_primal_pumpkin: {
    id: 'minion_primal_pumpkin',
    colorCore: new Color3(1.0, 0.82, 0.36),
    colorEdge: new Color3(0.9, 0.38, 0.08),
    sparkCount: 10,
    sparkMinSize: 0.14,
    sparkMaxSize: 0.3,
    flashScale: 0.95,
    durationSec: 0.2,
  },
  crow_corn: {
    id: 'crow_corn',
    colorCore: new Color3(0.95, 0.76, 0.3),
    colorEdge: new Color3(0.5, 0.22, 0.45),
    sparkCount: 6,
    sparkMinSize: 0.1,
    sparkMaxSize: 0.22,
    flashScale: 0.65,
    durationSec: 0.16,
  },
  elder_crow_corn: {
    id: 'elder_crow_corn',
    colorCore: new Color3(0.98, 0.72, 0.25),
    colorEdge: new Color3(0.58, 0.2, 0.38),
    sparkCount: 9,
    sparkMinSize: 0.12,
    sparkMaxSize: 0.28,
    flashScale: 0.85,
    durationSec: 0.18,
  },
  ignatius_e: {
    id: 'ignatius_e',
    colorCore: new Color3(1.0, 0.74, 0.22),
    colorEdge: new Color3(0.96, 0.26, 0.04),
    sparkCount: 16,
    sparkMinSize: 0.2,
    sparkMaxSize: 0.44,
    flashScale: 1.25,
    durationSec: 0.24,
  },
  lily_auto: {
    id: 'lily_auto',
    colorCore: new Color3(1.0, 0.8, 0.38),
    colorEdge: new Color3(0.38, 0.9, 0.28),
    sparkCount: 10,
    sparkMinSize: 0.12,
    sparkMaxSize: 0.28,
    flashScale: 0.85,
    durationSec: 0.18,
  },
  lily_q: {
    id: 'lily_q',
    colorCore: new Color3(1.0, 0.88, 0.35),
    colorEdge: new Color3(0.32, 0.94, 0.32),
    sparkCount: 18,
    sparkMinSize: 0.2,
    sparkMaxSize: 0.44,
    flashScale: 1.35,
    durationSec: 0.24,
  },
  lily_r: {
    id: 'lily_r',
    colorCore: new Color3(1.0, 0.7, 0.18),
    colorEdge: new Color3(0.98, 0.36, 0.08),
    sparkCount: 28,
    sparkMinSize: 0.3,
    sparkMaxSize: 0.65,
    flashScale: 2.1,
    durationSec: 0.34,
  },
  bramblehorn_boulder: {
    id: 'bramblehorn_boulder',
    colorCore: new Color3(1.0, 0.76, 0.28),
    colorEdge: new Color3(0.52, 0.72, 0.24),
    sparkCount: 16,
    sparkMinSize: 0.2,
    sparkMaxSize: 0.44,
    flashScale: 1.35,
    durationSec: 0.26,
  },
};

export const DELAYED_AOE_VFX_PRESETS: Readonly<Record<string, DelayedAoEVfxPreset>> = {
  kikicha_w: {
    palette: KIKICHA_TWILIGHT_PALETTE,
    outerRingTexture: 'vfx_ring_arcane_outer',
    swirlRuneTexture: 'vfx_rune_circle_swirl',
    shockwaveTexture: 'vfx_shockwave_ring_soft',
    pillarHeightMeters: 6.5,
    detonationDurationSec: 0.48,
    wispEmitIntervalSec: 0.08,
    detonateSparkCount: 24,
  },
  bramblehorn_shockwave: {
    palette: {
      core: new Color3(1.0, 0.84, 0.36),
      mid: new Color3(0.45, 0.82, 0.24),
      edge: new Color3(0.18, 0.42, 0.12),
      glow: new Color3(0.75, 0.92, 0.32),
    },
    outerRingTexture: 'vfx_ring_arcane_outer',
    swirlRuneTexture: 'vfx_rune_circle_swirl',
    shockwaveTexture: 'vfx_shockwave_ring_soft',
    pillarHeightMeters: 4.5,
    detonationDurationSec: 0.5,
    wispEmitIntervalSec: 0.1,
    detonateSparkCount: 28,
  },
  item_redemption: {
    palette: {
      core: new Color3(0.45, 1.0, 0.42),
      mid: new Color3(0.08, 0.96, 0.16),
      edge: new Color3(0.02, 0.55, 0.08),
      glow: new Color3(0.2, 1.0, 0.28),
    },
    outerRingTexture: 'vfx_ring_arcane_outer',
    swirlRuneTexture: 'vfx_rune_circle_swirl',
    shockwaveTexture: 'vfx_shockwave_ring_soft',
    pillarHeightMeters: 9.0,
    detonationDurationSec: 0.62,
    wispEmitIntervalSec: 0.12,
    detonateSparkCount: 28,
  },
};

const DEFAULT_DELAYED_AOE_PRESET: DelayedAoEVfxPreset = {
  palette: DEFAULT_ARCANE_PALETTE,
  outerRingTexture: 'vfx_ring_arcane_outer',
  swirlRuneTexture: 'vfx_rune_circle_swirl',
  shockwaveTexture: 'vfx_shockwave_ring_soft',
  pillarHeightMeters: 6.0,
  detonationDurationSec: 0.45,
  wispEmitIntervalSec: 0.1,
  detonateSparkCount: 20,
};

export const DASH_IMPACT_VFX_PRESETS: Readonly<Record<string, DashImpactVfxPreset>> = {
  kikicha_r: {
    palette: KIKICHA_TWILIGHT_PALETTE,
    shockwaveTexture: 'vfx_shockwave_ring_soft',
    craterTexture: 'vfx_crack_impact_radial',
    runeTexture: 'vfx_rune_circle_swirl',
    shockwaveDurationSec: 0.42,
    domeDurationSec: 0.52,
    decalDurationSec: 1.05,
    pillarHeightMeters: 5.5,
    sparkCount: 34,
  },
  bramblehorn_shockwave: {
    palette: {
      core: new Color3(1.0, 0.84, 0.36),
      mid: new Color3(0.45, 0.82, 0.24),
      edge: new Color3(0.18, 0.42, 0.12),
      glow: new Color3(0.75, 0.92, 0.32),
    },
    shockwaveTexture: 'vfx_shockwave_ring_soft',
    craterTexture: 'vfx_crack_impact_radial',
    runeTexture: 'vfx_rune_circle_swirl',
    shockwaveDurationSec: 0.45,
    domeDurationSec: 0.5,
    decalDurationSec: 1.15,
    pillarHeightMeters: 4.5,
    sparkCount: 32,
  },
};

const DEFAULT_DASH_IMPACT_PRESET: DashImpactVfxPreset = {
  palette: DEFAULT_ARCANE_PALETTE,
  shockwaveTexture: 'vfx_shockwave_ring_soft',
  craterTexture: 'vfx_crack_impact_radial',
  runeTexture: 'vfx_rune_circle_swirl',
  shockwaveDurationSec: 0.42,
  domeDurationSec: 0.5,
  decalDurationSec: 0.95,
  pillarHeightMeters: 5.0,
  sparkCount: 26,
};

export const BUFF_AURA_VFX_PRESETS: Readonly<Record<string, BuffAuraVfxPreset>> = {
  curseclaw: {
    color: new Color3(0.84, 0.25, 0.98),
    coreColor: new Color3(1.0, 0.8, 1.0),
    runeTexture: 'vfx_rune_circle_swirl',
    diameterMeters: 2.3,
    spinSpeedRadPerSec: 1.65,
    moteEmitIntervalSec: 0.14,
    activationBurstCount: 16,
  },
};

export function resolveDelayedAoEPreset(spellId?: string): DelayedAoEVfxPreset {
  if (spellId && spellId in DELAYED_AOE_VFX_PRESETS) {
    return DELAYED_AOE_VFX_PRESETS[spellId]!;
  }
  return DEFAULT_DELAYED_AOE_PRESET;
}

export function resolveDashImpactPreset(spellId?: string): DashImpactVfxPreset {
  if (spellId && spellId in DASH_IMPACT_VFX_PRESETS) {
    return DASH_IMPACT_VFX_PRESETS[spellId]!;
  }
  return DEFAULT_DASH_IMPACT_PRESET;
}

export function resolveBuffAuraPreset(buffId: string): BuffAuraVfxPreset | null {
  return BUFF_AURA_VFX_PRESETS[buffId] ?? null;
}

export interface ItemStatusAuraPreset {
  textureId: VfxTextureId;
  color: Color3;
  coreColor: Color3;
  diameterMeters: number;
  anchor: 'ground' | 'center';
  yOffset: number;
  baseAlpha: number;
  spinSpeed: number;
  pulseAmp: number;
  moteTexture: VfxTextureId;
  moteIntervalSec: number;
  moteMinSize: number;
  moteMaxSize: number;
  moteEmitRadius: number;
  moteSpeed: number;
  moteGravityY: number;
  moteUpBias: number;
}

export const ITEM_STATUS_AURA_PRESETS: Readonly<Record<string, ItemStatusAuraPreset>> = {
  potion_health: {
    textureId: 'vfx_rune_circle_swirl',
    color: new Color3(0.06, 0.98, 0.14),
    coreColor: new Color3(0.35, 1.0, 0.32),
    diameterMeters: 1.4,
    anchor: 'ground',
    yOffset: 0.05,
    baseAlpha: 0.72,
    spinSpeed: 1.7,
    pulseAmp: 0.05,
    moteTexture: 'vfx_particle_soft_glow',
    moteIntervalSec: 0.2,
    moteMinSize: 0.15,
    moteMaxSize: 0.28,
    moteEmitRadius: 0.48,
    moteSpeed: 1.15,
    moteGravityY: 0.8,
    moteUpBias: 0.95,
  },
  potion_corrupting: {
    textureId: 'vfx_rune_circle_swirl',
    color: new Color3(0.78, 0.08, 1.0),
    coreColor: new Color3(0.95, 0.38, 1.0),
    diameterMeters: 1.45,
    anchor: 'ground',
    yOffset: 0.052,
    baseAlpha: 0.76,
    spinSpeed: 2.0,
    pulseAmp: 0.06,
    moteTexture: 'vfx_particle_wisp_curl',
    moteIntervalSec: 0.18,
    moteMinSize: 0.18,
    moteMaxSize: 0.34,
    moteEmitRadius: 0.5,
    moteSpeed: 1.25,
    moteGravityY: 0.75,
    moteUpBias: 0.9,
  },
  burn_bleed: {
    textureId: 'vfx_shockwave_ring_soft',
    color: new Color3(1.0, 0.08, 0.05),
    coreColor: new Color3(1.0, 0.42, 0.08),
    diameterMeters: 1.58,
    anchor: 'ground',
    yOffset: 0.08,
    baseAlpha: 0.78,
    spinSpeed: 2.6,
    pulseAmp: 0.07,
    moteTexture: 'vfx_particle_flame_ember',
    moteIntervalSec: 0.13,
    moteMinSize: 0.24,
    moteMaxSize: 0.44,
    moteEmitRadius: 0.5,
    moteSpeed: 1.55,
    moteGravityY: 0.95,
    moteUpBias: 1.15,
  },
  slow_frost: {
    textureId: 'vfx_frost_crystal_ring',
    color: new Color3(0.06, 0.46, 1.0),
    coreColor: new Color3(0.24, 0.72, 1.0),
    diameterMeters: 1.82,
    anchor: 'ground',
    yOffset: 0.06,
    baseAlpha: 0.88,
    spinSpeed: -1.45,
    pulseAmp: 0.04,
    moteTexture: 'vfx_particle_frost_shard',
    moteIntervalSec: 0.16,
    moteMinSize: 0.18,
    moteMaxSize: 0.34,
    moteEmitRadius: 0.68,
    moteSpeed: 0.95,
    moteGravityY: -0.65,
    moteUpBias: 0.25,
  },
  spellblade: {
    textureId: 'vfx_ring_arcane_outer',
    color: new Color3(1.0, 0.58, 0.04),
    coreColor: new Color3(1.0, 0.82, 0.22),
    diameterMeters: 2.02,
    anchor: 'ground',
    yOffset: 0.07,
    baseAlpha: 0.86,
    spinSpeed: 3.0,
    pulseAmp: 0.06,
    moteTexture: 'vfx_particle_spark_shard',
    moteIntervalSec: 0.18,
    moteMinSize: 0.16,
    moteMaxSize: 0.32,
    moteEmitRadius: 0.68,
    moteSpeed: 1.5,
    moteGravityY: 0.65,
    moteUpBias: 0.85,
  },
  elixir_iron: {
    textureId: 'vfx_ring_arcane_outer',
    color: new Color3(1.0, 0.84, 0.28),
    coreColor: new Color3(1.0, 0.92, 0.55),
    diameterMeters: 2.24,
    anchor: 'ground',
    yOffset: 0.055,
    baseAlpha: 0.76,
    spinSpeed: -1.15,
    pulseAmp: 0.05,
    moteTexture: 'vfx_particle_spark_shard',
    moteIntervalSec: 0.22,
    moteMinSize: 0.15,
    moteMaxSize: 0.28,
    moteEmitRadius: 0.8,
    moteSpeed: 1.05,
    moteGravityY: 0.5,
    moteUpBias: 0.85,
  },
  elixir_sorcery: {
    textureId: 'vfx_ring_arcane_outer',
    color: new Color3(0.24, 0.42, 1.0),
    coreColor: new Color3(0.45, 0.72, 1.0),
    diameterMeters: 2.24,
    anchor: 'ground',
    yOffset: 0.055,
    baseAlpha: 0.78,
    spinSpeed: -1.8,
    pulseAmp: 0.05,
    moteTexture: 'vfx_particle_soft_glow',
    moteIntervalSec: 0.18,
    moteMinSize: 0.16,
    moteMaxSize: 0.3,
    moteEmitRadius: 0.8,
    moteSpeed: 1.25,
    moteGravityY: 0.7,
    moteUpBias: 0.9,
  },
  elixir_wrath: {
    textureId: 'vfx_ring_arcane_outer',
    color: new Color3(1.0, 0.08, 0.16),
    coreColor: new Color3(1.0, 0.45, 0.22),
    diameterMeters: 2.24,
    anchor: 'ground',
    yOffset: 0.055,
    baseAlpha: 0.78,
    spinSpeed: -2.1,
    pulseAmp: 0.06,
    moteTexture: 'vfx_particle_flame_ember',
    moteIntervalSec: 0.17,
    moteMinSize: 0.2,
    moteMaxSize: 0.36,
    moteEmitRadius: 0.8,
    moteSpeed: 1.35,
    moteGravityY: 0.85,
    moteUpBias: 1.0,
  },
  shojin: {
    textureId: 'vfx_rune_circle_swirl',
    color: new Color3(0.18, 1.0, 0.1),
    coreColor: new Color3(0.55, 1.0, 0.32),
    diameterMeters: 2.52,
    anchor: 'ground',
    yOffset: 0.075,
    baseAlpha: 0.84,
    spinSpeed: 2.5,
    pulseAmp: 0.07,
    moteTexture: 'vfx_particle_wisp_curl',
    moteIntervalSec: 0.15,
    moteMinSize: 0.2,
    moteMaxSize: 0.36,
    moteEmitRadius: 0.9,
    moteSpeed: 1.65,
    moteGravityY: 0.85,
    moteUpBias: 0.95,
  },
  immolate: {
    textureId: 'vfx_shockwave_ring_soft',
    color: new Color3(1.0, 0.36, 0.02),
    coreColor: new Color3(1.0, 0.74, 0.18),
    diameterMeters: 2.86,
    anchor: 'ground',
    yOffset: 0.045,
    baseAlpha: 0.68,
    spinSpeed: 1.85,
    pulseAmp: 0.07,
    moteTexture: 'vfx_particle_flame_ember',
    moteIntervalSec: 0.15,
    moteMinSize: 0.24,
    moteMaxSize: 0.44,
    moteEmitRadius: 1.15,
    moteSpeed: 1.35,
    moteGravityY: 0.9,
    moteUpBias: 1.05,
  },
  primal_harvest: {
    textureId: 'vfx_ring_arcane_outer',
    color: new Color3(0.08, 0.92, 0.36),
    coreColor: new Color3(0.42, 1.0, 0.56),
    diameterMeters: 2.38,
    anchor: 'ground',
    yOffset: 0.068,
    baseAlpha: 0.85,
    spinSpeed: 1.45,
    pulseAmp: 0.06,
    moteTexture: 'vfx_particle_soft_glow',
    moteIntervalSec: 0.16,
    moteMinSize: 0.18,
    moteMaxSize: 0.34,
    moteEmitRadius: 0.88,
    moteSpeed: 1.25,
    moteGravityY: 0.85,
    moteUpBias: 0.95,
  },
  rooted: {
    textureId: 'vfx_crack_impact_radial',
    color: new Color3(0.28, 0.86, 0.32),
    coreColor: new Color3(0.75, 1.0, 0.45),
    diameterMeters: 1.85,
    anchor: 'ground',
    yOffset: 0.06,
    baseAlpha: 0.88,
    spinSpeed: 0.6,
    pulseAmp: 0.05,
    moteTexture: 'vfx_particle_spark_shard',
    moteIntervalSec: 0.18,
    moteMinSize: 0.14,
    moteMaxSize: 0.28,
    moteEmitRadius: 0.65,
    moteSpeed: 0.8,
    moteGravityY: 0.4,
    moteUpBias: 0.7,
  },
  smothering_ash: {
    textureId: 'vfx_rune_circle_swirl',
    color: new Color3(0.42, 0.24, 0.2),
    coreColor: new Color3(0.95, 0.38, 0.12),
    diameterMeters: 1.65,
    anchor: 'ground',
    yOffset: 0.055,
    baseAlpha: 0.72,
    spinSpeed: -1.1,
    pulseAmp: 0.04,
    moteTexture: 'vfx_particle_flame_ember',
    moteIntervalSec: 0.22,
    moteMinSize: 0.16,
    moteMaxSize: 0.3,
    moteEmitRadius: 0.55,
    moteSpeed: 0.9,
    moteGravityY: 0.6,
    moteUpBias: 0.9,
  },
  lava_veil_shield: {
    textureId: 'vfx_ring_arcane_outer',
    color: new Color3(0.98, 0.14, 0.06),
    coreColor: new Color3(1.0, 0.46, 0.14),
    diameterMeters: 2.15,
    anchor: 'ground',
    yOffset: 0.065,
    baseAlpha: 0.86,
    spinSpeed: 1.4,
    pulseAmp: 0.06,
    moteTexture: 'vfx_particle_flame_ember',
    moteIntervalSec: 0.18,
    moteMinSize: 0.18,
    moteMaxSize: 0.34,
    moteEmitRadius: 0.72,
    moteSpeed: 1.2,
    moteGravityY: 0.9,
    moteUpBias: 1.0,
  },
  infernal_quagmire_buff: {
    textureId: 'vfx_rune_circle_swirl',
    color: new Color3(0.96, 0.12, 0.06),
    coreColor: new Color3(1.0, 0.44, 0.12),
    diameterMeters: 2.3,
    anchor: 'ground',
    yOffset: 0.07,
    baseAlpha: 0.88,
    spinSpeed: 1.9,
    pulseAmp: 0.06,
    moteTexture: 'vfx_particle_flame_ember',
    moteIntervalSec: 0.15,
    moteMinSize: 0.18,
    moteMaxSize: 0.36,
    moteEmitRadius: 0.8,
    moteSpeed: 1.35,
    moteGravityY: 0.95,
    moteUpBias: 1.05,
  },
  infernal_quagmire_debuff: {
    textureId: 'vfx_shockwave_ring_soft',
    color: new Color3(0.9, 0.12, 0.06),
    coreColor: new Color3(1.0, 0.34, 0.08),
    diameterMeters: 1.95,
    anchor: 'ground',
    yOffset: 0.065,
    baseAlpha: 0.82,
    spinSpeed: -2.2,
    pulseAmp: 0.06,
    moteTexture: 'vfx_particle_flame_ember',
    moteIntervalSec: 0.15,
    moteMinSize: 0.18,
    moteMaxSize: 0.34,
    moteEmitRadius: 0.68,
    moteSpeed: 1.2,
    moteGravityY: 0.75,
    moteUpBias: 0.9,
  },
  fresh_harvest: {
    textureId: 'vfx_ring_arcane_outer',
    color: new Color3(0.45, 0.95, 0.25),
    coreColor: new Color3(1.0, 0.78, 0.25),
    diameterMeters: 1.75,
    anchor: 'ground',
    yOffset: 0.06,
    baseAlpha: 0.82,
    spinSpeed: 2.4,
    pulseAmp: 0.06,
    moteTexture: 'vfx_particle_spark_shard',
    moteIntervalSec: 0.16,
    moteMinSize: 0.14,
    moteMaxSize: 0.26,
    moteEmitRadius: 0.62,
    moteSpeed: 1.35,
    moteGravityY: 0.85,
    moteUpBias: 0.95,
  },
  carrot_feast: {
    textureId: 'vfx_rune_circle_swirl',
    color: new Color3(1.0, 0.62, 0.14),
    coreColor: new Color3(0.55, 1.0, 0.38),
    diameterMeters: 1.9,
    anchor: 'ground',
    yOffset: 0.065,
    baseAlpha: 0.86,
    spinSpeed: 2.8,
    pulseAmp: 0.07,
    moteTexture: 'vfx_particle_soft_glow',
    moteIntervalSec: 0.12,
    moteMinSize: 0.16,
    moteMaxSize: 0.3,
    moteEmitRadius: 0.68,
    moteSpeed: 1.5,
    moteGravityY: 0.9,
    moteUpBias: 1.05,
  },
};

export function resolvePotionAuraKey(activePotionItemId?: string): string | null {
  if (!activePotionItemId) return null;
  return activePotionItemId === '2033' ? 'potion_corrupting' : 'potion_health';
}

export function resolveElixirAuraKey(activeElixirItemId?: string): string | null {
  if (activeElixirItemId === '2138') return 'elixir_iron';
  if (activeElixirItemId === '2139') return 'elixir_sorcery';
  if (activeElixirItemId === '2140') return 'elixir_wrath';
  return null;
}

export interface ItemBurstVfxPreset {
  palette: SpellVfxPalette;
  ringTexture: VfxTextureId;
  secondaryTexture?: VfxTextureId;
  particleTexture: VfxTextureId;
  particleCount: number;
  particleSizeMin: number;
  particleSizeMax: number;
  particleSpeedMin: number;
  particleSpeedMax: number;
  domeDurationSec?: number;
  pillarHeightMeters?: number;
}

const DEFAULT_ITEM_BURST_PRESET: ItemBurstVfxPreset = {
  palette: DEFAULT_ARCANE_PALETTE,
  ringTexture: 'vfx_shockwave_ring_soft',
  particleTexture: 'vfx_particle_spark_shard',
  particleCount: 14,
  particleSizeMin: 0.18,
  particleSizeMax: 0.38,
  particleSpeedMin: 3.0,
  particleSpeedMax: 6.5,
};

export const ITEM_BURST_VFX_PRESETS: Readonly<Record<string, ItemBurstVfxPreset>> = {
  cleave_tiamat: {
    palette: {
      core: new Color3(1.0, 0.92, 0.65),
      mid: new Color3(1.0, 0.56, 0.14),
      edge: new Color3(0.75, 0.22, 0.04),
      glow: new Color3(1.0, 0.68, 0.24),
    },
    ringTexture: 'vfx_shockwave_ring_soft',
    secondaryTexture: 'vfx_ring_arcane_outer',
    particleTexture: 'vfx_particle_spark_shard',
    particleCount: 22,
    particleSizeMin: 0.22,
    particleSizeMax: 0.48,
    particleSpeedMin: 4.5,
    particleSpeedMax: 9.5,
  },
  cleave_titanic: {
    palette: {
      core: new Color3(1.0, 0.85, 0.72),
      mid: new Color3(0.92, 0.26, 0.2),
      edge: new Color3(0.45, 0.08, 0.08),
      glow: new Color3(1.0, 0.38, 0.24),
    },
    ringTexture: 'vfx_shockwave_ring_soft',
    secondaryTexture: 'vfx_crack_impact_radial',
    particleTexture: 'vfx_particle_spark_shard',
    particleCount: 28,
    particleSizeMin: 0.24,
    particleSizeMax: 0.54,
    particleSpeedMin: 5.0,
    particleSpeedMax: 11.0,
  },
  echo_proc: {
    palette: KIKICHA_TWILIGHT_PALETTE,
    ringTexture: 'vfx_shockwave_ring_soft',
    secondaryTexture: 'vfx_rune_circle_swirl',
    particleTexture: 'vfx_particle_spark_shard',
    particleCount: 22,
    particleSizeMin: 0.2,
    particleSizeMax: 0.45,
    particleSpeedMin: 4.0,
    particleSpeedMax: 8.5,
    domeDurationSec: 0.34,
  },
  spell_shield_block: {
    palette: KIKICHA_TWILIGHT_PALETTE,
    ringTexture: 'vfx_ring_arcane_outer',
    secondaryTexture: 'vfx_shockwave_ring_soft',
    particleTexture: 'vfx_particle_wisp_curl',
    particleCount: 20,
    particleSizeMin: 0.22,
    particleSizeMax: 0.48,
    particleSpeedMin: 3.2,
    particleSpeedMax: 7.0,
    domeDurationSec: 0.38,
  },
  spellblade_proc: {
    palette: {
      core: new Color3(1.0, 0.94, 0.72),
      mid: new Color3(1.0, 0.58, 0.1),
      edge: new Color3(0.75, 0.28, 0.04),
      glow: new Color3(1.0, 0.7, 0.2),
    },
    ringTexture: 'vfx_shockwave_ring_soft',
    particleTexture: 'vfx_particle_spark_shard',
    particleCount: 16,
    particleSizeMin: 0.18,
    particleSizeMax: 0.38,
    particleSpeedMin: 3.5,
    particleSpeedMax: 7.2,
  },
  spellblade_iceborn: {
    palette: {
      core: new Color3(0.32, 0.74, 1.0),
      mid: new Color3(0.06, 0.44, 1.0),
      edge: new Color3(0.02, 0.2, 0.78),
      glow: new Color3(0.14, 0.56, 1.0),
    },
    ringTexture: 'vfx_frost_crystal_ring',
    secondaryTexture: 'vfx_shockwave_ring_soft',
    particleTexture: 'vfx_particle_frost_shard',
    particleCount: 24,
    particleSizeMin: 0.22,
    particleSizeMax: 0.46,
    particleSpeedMin: 4.0,
    particleSpeedMax: 8.5,
  },
  frost_zone: {
    palette: {
      core: new Color3(0.32, 0.74, 1.0),
      mid: new Color3(0.06, 0.46, 1.0),
      edge: new Color3(0.03, 0.22, 0.8),
      glow: new Color3(0.16, 0.58, 1.0),
    },
    ringTexture: 'vfx_frost_crystal_ring',
    secondaryTexture: 'vfx_shockwave_ring_soft',
    particleTexture: 'vfx_particle_frost_shard',
    particleCount: 26,
    particleSizeMin: 0.22,
    particleSizeMax: 0.48,
    particleSpeedMin: 4.2,
    particleSpeedMax: 9.2,
  },
  stasis: {
    palette: {
      core: new Color3(1.0, 0.94, 0.42),
      mid: new Color3(1.0, 0.78, 0.08),
      edge: new Color3(0.75, 0.45, 0.02),
      glow: new Color3(1.0, 0.84, 0.22),
    },
    ringTexture: 'vfx_ring_arcane_outer',
    secondaryTexture: 'vfx_rune_circle_swirl',
    particleTexture: 'vfx_particle_spark_shard',
    particleCount: 22,
    particleSizeMin: 0.2,
    particleSizeMax: 0.42,
    particleSpeedMin: 2.8,
    particleSpeedMax: 6.4,
    domeDurationSec: 0.45,
  },
  golden_shield: {
    palette: {
      core: new Color3(1.0, 0.92, 0.48),
      mid: new Color3(1.0, 0.76, 0.12),
      edge: new Color3(0.72, 0.42, 0.04),
      glow: new Color3(1.0, 0.82, 0.24),
    },
    ringTexture: 'vfx_ring_arcane_outer',
    secondaryTexture: 'vfx_shockwave_ring_soft',
    particleTexture: 'vfx_particle_soft_glow',
    particleCount: 20,
    particleSizeMin: 0.22,
    particleSizeMax: 0.46,
    particleSpeedMin: 3.5,
    particleSpeedMax: 7.5,
    domeDurationSec: 0.42,
  },
  vitality_emerald: {
    palette: {
      core: new Color3(0.4, 1.0, 0.36),
      mid: new Color3(0.06, 0.96, 0.14),
      edge: new Color3(0.02, 0.52, 0.06),
      glow: new Color3(0.18, 1.0, 0.24),
    },
    ringTexture: 'vfx_ring_arcane_outer',
    secondaryTexture: 'vfx_shockwave_ring_soft',
    particleTexture: 'vfx_particle_wisp_curl',
    particleCount: 22,
    particleSizeMin: 0.2,
    particleSizeMax: 0.44,
    particleSpeedMin: 3.2,
    particleSpeedMax: 7.0,
  },
  crimson_hunter: {
    palette: {
      core: new Color3(1.0, 0.48, 0.22),
      mid: new Color3(1.0, 0.1, 0.12),
      edge: new Color3(0.55, 0.02, 0.05),
      glow: new Color3(1.0, 0.2, 0.16),
    },
    ringTexture: 'vfx_shockwave_ring_soft',
    particleTexture: 'vfx_particle_flame_ember',
    particleCount: 18,
    particleSizeMin: 0.2,
    particleSizeMax: 0.42,
    particleSpeedMin: 3.5,
    particleSpeedMax: 7.5,
  },
  arcane_cyan: {
    palette: {
      core: new Color3(0.42, 0.78, 1.0),
      mid: new Color3(0.12, 0.52, 1.0),
      edge: new Color3(0.04, 0.22, 0.78),
      glow: new Color3(0.24, 0.65, 1.0),
    },
    ringTexture: 'vfx_shockwave_ring_soft',
    secondaryTexture: 'vfx_ring_arcane_outer',
    particleTexture: 'vfx_particle_spark_shard',
    particleCount: 18,
    particleSizeMin: 0.18,
    particleSizeMax: 0.38,
    particleSpeedMin: 3.5,
    particleSpeedMax: 7.5,
  },
};

const ITEM_BURST_EXACT_MAP: Record<string, string> = {
  active_randuins: 'frost_zone',
  lifeline_proc: 'golden_shield',
  consume_health_potion: 'vitality_emerald',
  consume_refillable_potion: 'vitality_emerald',
  consume_corrupting_potion: 'echo_proc',
  consume_elixir_wrath: 'crimson_hunter',
  thorns_reflect: 'crimson_hunter',
  consume_elixir_iron: 'arcane_cyan',
  consume_elixir_sorcery: 'arcane_cyan',
  active_quicksilver: 'arcane_cyan',
  active_scimitar: 'arcane_cyan',
  energized_shiv: 'arcane_cyan',
  energized_proc: 'arcane_cyan',
  hextech_revolver_bolt: 'arcane_cyan',
  mana_shield_seraphs: 'arcane_cyan',
};

const ITEM_BURST_KEYWORD_RULES: ReadonlyArray<{ keywords: readonly string[]; presetKey: string }> = [
  { keywords: ['frost', 'glp'], presetKey: 'frost_zone' },
  { keywords: ['stasis'], presetKey: 'stasis' },
  { keywords: ['locket', 'gargoyle', 'talisman', 'righteous_glory'], presetKey: 'golden_shield' },
  { keywords: ['redemption', 'mikaels', 'face_of_mountain', 'shojin'], presetKey: 'vitality_emerald' },
  { keywords: ['spellbinder'], presetKey: 'echo_proc' },
  { keywords: ['botrk', 'cutlass', 'youmuus'], presetKey: 'crimson_hunter' },
];

export function resolveItemBurstPreset(behaviorId: string): ItemBurstVfxPreset {
  if (behaviorId in ITEM_BURST_VFX_PRESETS) {
    return ITEM_BURST_VFX_PRESETS[behaviorId]!;
  }
  const exactKey = ITEM_BURST_EXACT_MAP[behaviorId];
  if (exactKey) {
    return ITEM_BURST_VFX_PRESETS[exactKey]!;
  }
  for (const rule of ITEM_BURST_KEYWORD_RULES) {
    if (rule.keywords.some((kw) => behaviorId.includes(kw))) {
      return ITEM_BURST_VFX_PRESETS[rule.presetKey]!;
    }
  }
  return DEFAULT_ITEM_BURST_PRESET;
}

export const SUMMONER_VFX_PALETTES = {
  flash: {
    core: new Color3(1.0, 0.98, 0.8),
    mid: new Color3(1.0, 0.86, 0.24),
    edge: new Color3(0.82, 0.56, 0.08),
    glow: new Color3(1.0, 0.92, 0.42),
  },
  ignite: {
    core: new Color3(1.0, 0.92, 0.45),
    mid: new Color3(1.0, 0.42, 0.08),
    edge: new Color3(0.76, 0.14, 0.04),
    glow: new Color3(1.0, 0.56, 0.12),
  },
  smite: {
    core: new Color3(1.0, 1.0, 0.85),
    mid: new Color3(1.0, 0.88, 0.22),
    edge: new Color3(0.85, 0.52, 0.06),
    glow: new Color3(1.0, 0.92, 0.45),
  },
  heal: {
    core: new Color3(0.45, 1.0, 0.36),
    mid: new Color3(0.06, 0.96, 0.14),
    edge: new Color3(0.02, 0.52, 0.06),
    glow: new Color3(0.22, 1.0, 0.25),
  },
  barrier: {
    core: new Color3(1.0, 0.98, 0.88),
    mid: new Color3(0.98, 0.86, 0.52),
    edge: new Color3(0.74, 0.56, 0.22),
    glow: new Color3(1.0, 0.92, 0.68),
  },
  exhaust: {
    core: new Color3(1.0, 0.9, 0.62),
    mid: new Color3(0.92, 0.64, 0.2),
    edge: new Color3(0.48, 0.26, 0.06),
    glow: new Color3(0.96, 0.72, 0.3),
  },
  ghost: {
    core: new Color3(0.82, 0.99, 1.0),
    mid: new Color3(0.16, 0.88, 1.0),
    edge: new Color3(0.06, 0.45, 0.82),
    glow: new Color3(0.32, 0.94, 1.0),
  },
  cleanse: {
    core: new Color3(0.96, 1.0, 1.0),
    mid: new Color3(0.48, 0.92, 1.0),
    edge: new Color3(0.2, 0.6, 0.92),
    glow: new Color3(0.7, 0.96, 1.0),
  },
} as const satisfies Record<string, SpellVfxPalette>;
