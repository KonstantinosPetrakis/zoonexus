import { Color3 } from '@babylonjs/core';

export interface ProjectileModelSpec {
  id: string;
  glbPath: string;
  coreMaterialName?: string;
  empoweredCoreColor?: Color3;
  teamMaterialName?: string;
  scaleMultiplier?: number;
  trailPresetId?: string;
  impactPresetId?: string;
}

export interface ResolveProjectileModelOptions {
  spellId?: string;
  sourceChampionId?: string;
  minionType?: 'melee' | 'ranged' | 'siege';
  monsterType?: string;
  isEmpowered?: boolean;
}

export const PROJECTILE_MODEL_REGISTRY: Readonly<Record<string, ProjectileModelSpec>> = {
  kikicha_q: {
    id: 'kikicha_q',
    glbPath: '/models/projectiles/projectile_kikicha_q.glb',
    coreMaterialName: 'core_glow',
    empoweredCoreColor: new Color3(1.0, 0.55, 1.0),
    scaleMultiplier: 1.0,
    trailPresetId: 'kikicha_q',
    impactPresetId: 'kikicha_q',
  },
  'champion:kikicha:auto': {
    id: 'champion:kikicha:auto',
    glbPath: '/models/projectiles/projectile_kikicha_auto.glb',
    coreMaterialName: 'core_glow',
    empoweredCoreColor: new Color3(1.0, 0.55, 1.0),
    scaleMultiplier: 1.0,
    trailPresetId: 'kikicha_auto',
    impactPresetId: 'kikicha_auto',
  },
  ignatius_e: {
    id: 'ignatius_e',
    glbPath: '/models/projectiles/projectile_ignatius_e.glb',
    scaleMultiplier: 1.0,
    trailPresetId: 'ignatius_e',
    impactPresetId: 'ignatius_e',
  },
  'champion:lily:auto': {
    id: 'champion:lily:auto',
    glbPath: '/models/projectiles/projectile_lily_auto.glb',
    scaleMultiplier: 1.0,
    trailPresetId: 'lily_auto',
    impactPresetId: 'lily_auto',
  },
  lily_q: {
    id: 'lily_q',
    glbPath: '/models/projectiles/projectile_lily_q.glb',
    scaleMultiplier: 1.0,
    trailPresetId: 'lily_q',
    impactPresetId: 'lily_q',
  },
  lily_r: {
    id: 'lily_r',
    glbPath: '/models/projectiles/projectile_lily_r.glb',
    scaleMultiplier: 1.25,
    trailPresetId: 'lily_r',
    impactPresetId: 'lily_r',
  },
  'minion:ranged:auto': {
    id: 'minion:ranged:auto',
    glbPath: '/models/projectiles/projectile_minion_ranged_acorn.glb',
    teamMaterialName: 'team_tint',
    scaleMultiplier: 1.0,
    trailPresetId: 'minion_ranged',
    impactPresetId: 'minion_ranged',
  },
  'minion:ranged:primal_harvest': {
    id: 'minion:ranged:primal_harvest',
    glbPath: '/models/projectiles/projectile_minion_primal_harvest_pumpkin.glb',
    teamMaterialName: 'team_tint',
    scaleMultiplier: 0.72,
    trailPresetId: 'minion_primal_pumpkin',
    impactPresetId: 'minion_primal_pumpkin',
  },
  'minion:siege:auto': {
    id: 'minion:siege:auto',
    glbPath: '/models/projectiles/projectile_minion_siege_vegetable_seed.glb',
    teamMaterialName: 'team_tint',
    scaleMultiplier: 1.0,
    trailPresetId: 'minion_siege',
    impactPresetId: 'minion_siege',
  },
  'minion:siege:primal_harvest': {
    id: 'minion:siege:primal_harvest',
    glbPath: '/models/projectiles/projectile_minion_primal_harvest_pumpkin.glb',
    teamMaterialName: 'team_tint',
    scaleMultiplier: 1.15,
    trailPresetId: 'minion_primal_pumpkin',
    impactPresetId: 'minion_primal_pumpkin',
  },
  'monster:lesser_wraith:auto': {
    id: 'monster:lesser_wraith:auto',
    glbPath: '/models/projectiles/projectile_briar_crow_corn_seed.glb',
    scaleMultiplier: 1.0,
    trailPresetId: 'crow_corn',
    impactPresetId: 'crow_corn',
  },
  'monster:big_wraith:auto': {
    id: 'monster:big_wraith:auto',
    glbPath: '/models/projectiles/projectile_elder_briar_crow_corn_seed.glb',
    scaleMultiplier: 1.0,
    trailPresetId: 'elder_crow_corn',
    impactPresetId: 'elder_crow_corn',
  },
  'monster:vilemaw:auto': {
    id: 'monster:vilemaw:auto',
    glbPath: '/models/projectiles/projectile_bramblehorn_boulder_pumpkin.glb',
    scaleMultiplier: 1.0,
    trailPresetId: 'bramblehorn_boulder',
    impactPresetId: 'bramblehorn_boulder',
  },
};

export function resolveProjectileModelKey(options: ResolveProjectileModelOptions): string | null {
  if (options.spellId) {
    return options.spellId;
  }
  if (options.sourceChampionId) {
    return `champion:${options.sourceChampionId}:auto`;
  }
  if (options.minionType) {
    return options.isEmpowered
      ? `minion:${options.minionType}:primal_harvest`
      : `minion:${options.minionType}:auto`;
  }
  if (options.monsterType) {
    return `monster:${options.monsterType}:auto`;
  }
  return null;
}

export function resolveProjectileModelSpec(
  options: ResolveProjectileModelOptions,
  registry: Readonly<Record<string, ProjectileModelSpec>> = PROJECTILE_MODEL_REGISTRY
): ProjectileModelSpec | null {
  const key = resolveProjectileModelKey(options);
  if (!key) return null;
  return registry[key] ?? null;
}

export const VFX_PROP_MODEL_REGISTRY: Readonly<Record<string, ProjectileModelSpec>> = {
  fx_ignatius_smothering_ash: {
    id: 'fx_ignatius_smothering_ash',
    glbPath: '/models/vfx/fx_ignatius_smothering_ash.glb',
    scaleMultiplier: 1.0,
  },
  fx_ignatius_flame_spout: {
    id: 'fx_ignatius_flame_spout',
    glbPath: '/models/vfx/fx_ignatius_flame_spout.glb',
    scaleMultiplier: 1.0,
  },
  fx_ignatius_lava_veil: {
    id: 'fx_ignatius_lava_veil',
    glbPath: '/models/vfx/fx_ignatius_lava_veil.glb',
    scaleMultiplier: 1.0,
  },
  fx_ignatius_infernal_quagmire: {
    id: 'fx_ignatius_infernal_quagmire',
    glbPath: '/models/vfx/fx_ignatius_infernal_quagmire.glb',
    scaleMultiplier: 1.0,
  },
  gear_lily_burrow_trap: {
    id: 'gear_lily_burrow_trap',
    glbPath: '/models/vfx/gear_lily_burrow_trap.glb',
    scaleMultiplier: 1.0,
  },
  gear_lily_harvest_carrot: {
    id: 'gear_lily_harvest_carrot',
    glbPath: '/models/vfx/gear_lily_harvest_carrot.glb',
    scaleMultiplier: 1.0,
  },
};

export function listPreloadableProjectileModelSpecs(
  registry: Readonly<Record<string, ProjectileModelSpec>> = PROJECTILE_MODEL_REGISTRY
): ProjectileModelSpec[] {
  return Object.values(registry);
}

export function listPreloadableVfxPropSpecs(
  registry: Readonly<Record<string, ProjectileModelSpec>> = VFX_PROP_MODEL_REGISTRY
): ProjectileModelSpec[] {
  return Object.values(registry);
}
