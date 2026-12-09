import { Color3 } from '@babylonjs/core';
import type { VfxAssetCache } from './vfx_asset_cache';
import {
  BUFF_AURA_VFX_PRESETS,
  DASH_IMPACT_VFX_PRESETS,
  DELAYED_AOE_VFX_PRESETS,
  ITEM_BURST_VFX_PRESETS,
  ITEM_STATUS_AURA_PRESETS,
  PROJECTILE_TRAIL_PRESETS,
  resolveDashImpactPreset,
  resolveDelayedAoEPreset,
  SUMMONER_VFX_PALETTES,
} from './vfx_presets';

/**
 * Seeds all static mask & solid material permutations used by champions, summoner
 * spells, items, and pickups so WebGL shaders compile during loading rather than in combat.
 */
export function seedPrewarmVfxMaterials(cache: VfxAssetCache): void {
  for (const preset of Object.values(PROJECTILE_TRAIL_PRESETS)) {
    cache.getFrozenMaskMaterial('vfx_trail_ribbon_alpha', preset.colorCore, true);
  }

  for (const preset of [...Object.values(DELAYED_AOE_VFX_PRESETS), resolveDelayedAoEPreset()]) {
    cache.getFrozenMaskMaterial(preset.outerRingTexture, preset.palette.mid, true);
    cache.getFrozenMaskMaterial(preset.shockwaveTexture, preset.palette.core, true);
    cache.getFrozenMaskMaterial(preset.swirlRuneTexture, preset.palette.mid, true);
  }

  for (const preset of [...Object.values(DASH_IMPACT_VFX_PRESETS), resolveDashImpactPreset()]) {
    cache.getFrozenMaskMaterial(preset.shockwaveTexture, preset.palette.core, true);
    cache.getFrozenMaskMaterial(preset.craterTexture, preset.palette.mid, true);
  }

  for (const preset of Object.values(BUFF_AURA_VFX_PRESETS)) {
    cache.getFrozenMaskMaterial(preset.runeTexture, preset.color, true);
  }

  for (const preset of Object.values(ITEM_STATUS_AURA_PRESETS)) {
    cache.getFrozenMaskMaterial(preset.textureId, preset.color, true);
  }

  for (const preset of Object.values(ITEM_BURST_VFX_PRESETS)) {
    cache.getFrozenMaskMaterial(preset.ringTexture, preset.palette.mid, true);
    if (preset.secondaryTexture) {
      cache.getFrozenMaskMaterial(preset.secondaryTexture, preset.palette.core, true);
    }
  }

  // Summoner spells & status overlays
  const flash = SUMMONER_VFX_PALETTES.flash;
  cache.getFrozenMaskMaterial('vfx_shockwave_ring_soft', flash.mid, true);
  cache.getFrozenMaskMaterial('vfx_ring_arcane_outer', flash.core, true);

  const smite = SUMMONER_VFX_PALETTES.smite;
  cache.getFrozenMaskMaterial('vfx_crack_impact_radial', smite.mid, true);
  cache.getFrozenMaskMaterial('vfx_shockwave_ring_soft', smite.core, true);
  cache.getFrozenSolidMaterial(smite.core);

  const heal = SUMMONER_VFX_PALETTES.heal;
  cache.getFrozenMaskMaterial('vfx_ring_arcane_outer', heal.mid, true);
  cache.getFrozenMaskMaterial('vfx_shockwave_ring_soft', heal.core, true);

  const cleanse = SUMMONER_VFX_PALETTES.cleanse;
  cache.getFrozenMaskMaterial('vfx_shockwave_ring_soft', cleanse.core, true);
  cache.getFrozenMaskMaterial('vfx_ring_arcane_outer', cleanse.mid, true);

  const ignite = SUMMONER_VFX_PALETTES.ignite;
  cache.getFrozenMaskMaterial('vfx_particle_flame_ember', ignite.mid, true);

  const exhaust = SUMMONER_VFX_PALETTES.exhaust;
  cache.getFrozenMaskMaterial('vfx_ring_arcane_outer', exhaust.mid, true);
  cache.getFrozenMaskMaterial('vfx_rune_circle_swirl', exhaust.core, true);

  const ghost = SUMMONER_VFX_PALETTES.ghost;
  cache.getFrozenMaskMaterial('vfx_rune_circle_swirl', ghost.mid, true);
  cache.getFrozenMaskMaterial('vfx_particle_wisp_curl', ghost.mid, true);

  // Fresnel fallbacks & status rings
  cache.getFrozenSolidMaterial(SUMMONER_VFX_PALETTES.barrier.mid);
  cache.getFrozenSolidMaterial(ITEM_BURST_VFX_PRESETS.stasis!.palette.mid);
  cache.getFrozenMaskMaterial('vfx_ring_arcane_outer', ITEM_BURST_VFX_PRESETS.stasis!.palette.mid, true);
  cache.getFrozenSolidMaterial(new Color3(0.76, 0.34, 1.0));
  cache.getFrozenMaskMaterial('vfx_ring_arcane_outer', new Color3(0.76, 0.34, 1.0), true);

  // Ignatius zones, cone fallback, tether & radial burst edge colors
  cache.getFrozenMaskMaterial('vfx_rune_circle_swirl', new Color3(1.0, 0.1, 0.04), true);
  cache.getFrozenMaskMaterial('vfx_ring_arcane_outer', new Color3(1.0, 0.16, 0.06), true);
  cache.getFrozenSolidMaterial(new Color3(1.0, 0.34, 0.06));
  cache.getFrozenSolidMaterial(new Color3(1.0, 0.24, 0.06));
  cache.getFrozenMaskMaterial('vfx_shockwave_ring_soft', new Color3(0.3, 0.85, 0.22), true);
  cache.getFrozenMaskMaterial('vfx_shockwave_ring_soft', new Color3(0.98, 0.32, 0.08), true);
  cache.getFrozenMaskMaterial('vfx_shockwave_ring_soft', new Color3(0.45, 0.95, 0.28), true);
  cache.getFrozenMaskMaterial('vfx_shockwave_ring_soft', new Color3(0.98, 0.1, 0.05), true);
  cache.getFrozenMaskMaterial('vfx_shockwave_ring_soft', new Color3(0.42, 0.96, 0.45), true);

  // Item chain lightning, volley, fountain laser solid colors + Lily pickup auras
  cache.getFrozenSolidMaterial(new Color3(0.35, 0.86, 1.0));
  cache.getFrozenSolidMaterial(new Color3(0.76, 0.28, 1.0));
  cache.getFrozenSolidMaterial(new Color3(1.0, 0.82, 0.25));
  cache.getFrozenSolidMaterial(new Color3(0.95, 0.98, 1.0));
  cache.getFrozenSolidMaterial(new Color3(0.32, 0.76, 1.0));
  cache.getFrozenSolidMaterial(new Color3(1.0, 0.78, 0.22));
  cache.getFrozenSolidMaterial(new Color3(0.2, 0.78, 1.0));
  cache.getFrozenSolidMaterial(new Color3(1.0, 0.22, 0.32));
  cache.getFrozenSolidMaterial(new Color3(1, 1, 1));
  cache.getFrozenMaskMaterial('vfx_frost_crystal_ring', new Color3(0.08, 0.48, 1.0), true);
  cache.getFrozenMaskMaterial('vfx_shockwave_ring_soft', new Color3(1.0, 0.36, 0.04), true);
  cache.getFrozenMaskMaterial('vfx_ring_arcane_outer', new Color3(1.0, 0.84, 0.2), true);
  cache.getFrozenMaskMaterial('vfx_shockwave_ring_soft', new Color3(0.45, 1.0, 0.32), true);
  cache.getFrozenMaskMaterial('vfx_noise_streaks_vertical', new Color3(1.0, 0.86, 0.28), true);
  cache.getFrozenSolidMaterial(new Color3(1.0, 0.88, 0.25), false);

  // Also ensure an additive solid material permutation exists for Effects ON/OFF parity.
  cache.getFrozenSolidMaterial(new Color3(1, 1, 1), true);
}
