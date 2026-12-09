import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { SUMMONER_SPELL_REGISTRY } from '@zoonexus/content';
import { HudSyncEmitter } from '../src/game/hud_sync';
import { SpellVfxRenderer } from '../src/game/spell_vfx_renderer';
import { VfxAssetCache } from '../src/game/vfx/vfx_asset_cache';
import { VfxParticlePool } from '../src/game/vfx/vfx_particle_pool';
import {
  DELAYED_AOE_VFX_PRESETS,
  ITEM_STATUS_AURA_PRESETS,
  PROJECTILE_TRAIL_PRESETS,
  resolveElixirAuraKey,
  resolveItemBurstPreset,
  resolvePotionAuraKey,
  SUMMONER_VFX_PALETTES,
  VFX_TEXTURE_MANIFEST,
} from '../src/game/vfx/vfx_presets';

const CLIENT_PUBLIC_DIR = path.resolve(__dirname, '../public');

describe('Summoner Spell Icons & VFX Presets', () => {
  it('stores valid PNG icons under /hud/summoner_spells for every summoner spell', () => {
    const spells = Object.values(SUMMONER_SPELL_REGISTRY);
    expect(spells.length).toBe(8);

    for (const spell of spells) {
      expect(spell.icon).toBe(`/hud/summoner_spells/${spell.id}.png`);
      const diskPath = path.join(CLIENT_PUBLIC_DIR, spell.icon.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Missing icon file: ${diskPath}`).toBe(true);
      expect(fs.statSync(diskPath).size).toBeGreaterThan(0);
    }
  });

  it('has a valid PNG file on disk for every VFX texture in VFX_TEXTURE_MANIFEST', () => {
    for (const entry of VFX_TEXTURE_MANIFEST) {
      const diskPath = path.join(CLIENT_PUBLIC_DIR, entry.path.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Missing VFX texture: ${diskPath}`).toBe(true);
      expect(fs.statSync(diskPath).size).toBeGreaterThan(0);
    }
  });

  it('resolves distinct item aura and burst presets for potions, elixirs, stasis, tiamat, burn, freeze, and redemption', () => {
    expect(resolvePotionAuraKey('2003')).toBe('potion_health');
    expect(resolvePotionAuraKey('2031')).toBe('potion_health');
    expect(resolvePotionAuraKey('2033')).toBe('potion_corrupting');
    expect(resolveElixirAuraKey('2138')).toBe('elixir_iron');
    expect(resolveElixirAuraKey('2139')).toBe('elixir_sorcery');
    expect(resolveElixirAuraKey('2140')).toBe('elixir_wrath');

    // Distinct concentric diameters so stacked effects stay visually separated
    expect(ITEM_STATUS_AURA_PRESETS.potion_health?.diameterMeters).toBeLessThan(
      ITEM_STATUS_AURA_PRESETS.elixir_wrath!.diameterMeters
    );
    expect(ITEM_STATUS_AURA_PRESETS.elixir_wrath?.diameterMeters).toBeLessThan(
      ITEM_STATUS_AURA_PRESETS.immolate!.diameterMeters
    );

    expect(ITEM_STATUS_AURA_PRESETS.slow_frost?.textureId).toBe('vfx_frost_crystal_ring');
    expect(ITEM_STATUS_AURA_PRESETS.slow_frost?.moteTexture).toBe('vfx_particle_frost_shard');
    expect(ITEM_STATUS_AURA_PRESETS.slow_frost?.color.b).toBeGreaterThan(
      ITEM_STATUS_AURA_PRESETS.slow_frost!.color.g
    );
    expect(ITEM_STATUS_AURA_PRESETS.potion_health?.color.g).toBeGreaterThan(
      ITEM_STATUS_AURA_PRESETS.potion_health!.color.b * 3
    );
    expect(ITEM_STATUS_AURA_PRESETS.burn_bleed?.moteTexture).toBe('vfx_particle_flame_ember');
    expect(ITEM_STATUS_AURA_PRESETS.immolate?.moteTexture).toBe('vfx_particle_flame_ember');

    expect(resolveItemBurstPreset('stasis_stopwatch').domeDurationSec).toBeGreaterThan(0);
    expect(resolveItemBurstPreset('cleave_tiamat').particleCount).toBeGreaterThan(0);
    expect(resolveItemBurstPreset('cleave_titanic').secondaryTexture).toBe('vfx_crack_impact_radial');
    expect(resolveItemBurstPreset('active_randuins').particleTexture).toBe('vfx_particle_frost_shard');

    expect(DELAYED_AOE_VFX_PRESETS.item_redemption).toBeDefined();
    expect(PROJECTILE_TRAIL_PRESETS.summoner_ghost).toBeDefined();
    expect(PROJECTILE_TRAIL_PRESETS.item_spooky_ghost).toBeDefined();
    expect(Object.keys(SUMMONER_VFX_PALETTES).sort()).toEqual([
      'barrier',
      'cleanse',
      'exhaust',
      'flash',
      'ghost',
      'heal',
      'ignite',
      'smite',
    ]);
  });

  it('renders and updates item & summoner VFX cleanly in NullEngine across effects on/off toggles', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const assetCache = new VfxAssetCache(scene);
    assetCache.ensureTexturesLoaded();
    const particlePool = new VfxParticlePool(scene, assetCache);
    const vfx = new SpellVfxRenderer(scene, assetCache, particlePool);

    try {
      const ground = new Vector3(2, 0, 3);
      const center = new Vector3(2, 0.9, 3);
      const head = new Vector3(2, 1.8, 3);

      vfx.updateIgnite(1, head, true);
      vfx.updateBarrier(1, center, true);
      vfx.updateExhaust(1, center, true);
      vfx.updateGhost(1, ground, true);
      vfx.updateStasis(1, ground, center, true);
      vfx.updateItemAndStatusAuras(1, ground, center, {
        activePotionItemId: '2033',
        activeElixirItemId: '2140',
        hasSpellShield: true,
        extraAuraKeys: ['spellblade', 'shojin', 'immolate', 'slow_frost', 'burn_bleed'],
      });
      vfx.update(0.016);
      const auraBatches = scene.meshes.filter(
        (m) => m.name.startsWith('hv_item_aura_batch_') && m.isEnabled() && m.thinInstanceCount > 0
      );
      expect(auraBatches.length).toBeGreaterThan(0);
      const totalAuraInstances = auraBatches.reduce((sum, m) => sum + m.thinInstanceCount, 0);
      expect(totalAuraInstances).toBe(7);

      vfx.updateAttachedPositions(1, head, center, new Vector3(3.2, 0, 3));
      vfx.handleEvent({
        type: 'item_active_vfx',
        casterId: 1,
        behaviorId: 'active_redemption_start',
        position: { x: 5, yVisual: 0, z: 5 },
        radius: 5.5,
        duration: 2.5,
      });
      vfx.handleEvent({
        type: 'item_active_vfx',
        casterId: 1,
        behaviorId: 'active_redemption_detonate',
        position: { x: 5, yVisual: 0, z: 5 },
        radius: 5.5,
      });
      vfx.handleEvent({
        type: 'item_active_vfx',
        casterId: 1,
        behaviorId: 'cleave_tiamat',
        position: { x: 4, yVisual: 0, z: 4 },
        radius: 3.5,
      });
      vfx.handleEvent({
        type: 'flash_blink',
        origin: { x: 0, yVisual: 0, z: 0 },
        destination: { x: 4, yVisual: 0, z: 0 },
      });
      vfx.handleEvent({
        type: 'smite_impact',
        targetId: 2,
        position: { x: 6, yVisual: 0, z: 2 },
      });
      vfx.handleEvent({
        type: 'heal_cast',
        casterId: 1,
        casterPos: { x: 2, yVisual: 0, z: 3 },
      });
      vfx.handleEvent({
        type: 'cleanse_activated',
        entityId: 1,
        position: { x: 2, yVisual: 0, z: 3 },
      });
      vfx.handleEvent({
        type: 'item_chain_lightning',
        points: [
          { x: 0, yVisual: 1, z: 0 },
          { x: 3, yVisual: 1, z: 2 },
        ],
        color: 'blue',
      });
      vfx.handleEvent({
        type: 'item_projectile_volley',
        origin: { x: 0, yVisual: 0, z: 0 },
        targets: [{ x: 4, yVisual: 0, z: 2 }],
        style: 'ice_bolt',
      });

      vfx.update(0.2);

      // Toggle effects off and ensure gameplay-readable shells & indicators remain without throwing
      particlePool.setEffectsEnabled(false);
      vfx.setEffectsEnabled(false);
      vfx.update(0.2);
      expect(scene.meshes.find((m) => m.name === 'stasis_ring_1')).toBeDefined();
      expect(scene.meshes.find((m) => m.name === 'exhaust_ring_1')).toBeDefined();

      // Primal Harvest green ground aura spawns around hero via extraAuraKeys and cleans up when deactivated
      vfx.updateItemAndStatusAuras(1, new Vector3(1, 0, 1), new Vector3(1, 1, 1), {
        extraAuraKeys: ['primal_harvest'],
      });
      vfx.update(0.016);
      const activePrimalBatches = scene.meshes.filter(
        (m) => m.name.startsWith('hv_item_aura_batch_') && m.isEnabled() && m.thinInstanceCount > 0
      );
      expect(activePrimalBatches.reduce((sum, m) => sum + m.thinInstanceCount, 0)).toBe(1);

      vfx.updateItemAndStatusAuras(1, new Vector3(1, 0, 1), new Vector3(1, 1, 1), {});
      vfx.update(0.016);
      const clearedPrimalBatches = scene.meshes.filter(
        (m) => m.name.startsWith('hv_item_aura_batch_') && m.isEnabled() && m.thinInstanceCount > 0
      );
      expect(clearedPrimalBatches).toHaveLength(0);

      vfx.removeEntity(1);
    } finally {
      vfx.dispose();
      particlePool.dispose();
      assetCache.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

  it('emits HUD status effect updates when Primal Harvest or Altar control changes', () => {
    const emitter = new HudSyncEmitter();
    const updates: Array<Array<{ id: string; remainingSec?: number }> | undefined> = [];
    const cb = (s: { activeBadges?: Array<{ id: string; remainingSec?: number }> } | null) =>
      updates.push(s?.activeBadges);

    emitter.emitStatusEffects(
      { activeBadges: [{ id: 'primal_harvest', remainingSec: 180 }] },
      cb
    );
    emitter.emitStatusEffects(
      { activeBadges: [{ id: 'primal_harvest', remainingSec: 180 }] },
      cb
    );
    emitter.emitStatusEffects(
      { activeBadges: [{ id: 'primal_harvest', remainingSec: 179 }, { id: 'west_altar' }] },
      cb
    );
    emitter.emitStatusEffects(
      {
        activeBadges: [
          { id: 'primal_harvest', remainingSec: 179 },
          { id: 'west_altar' },
          { id: 'east_altar' },
        ],
      },
      cb
    );

    expect(updates).toHaveLength(3);
    expect(updates[0]).toEqual([{ id: 'primal_harvest', remainingSec: 180 }]);
    expect(updates[1]).toEqual([{ id: 'primal_harvest', remainingSec: 179 }, { id: 'west_altar' }]);
    expect(updates[2]).toEqual([
      { id: 'primal_harvest', remainingSec: 179 },
      { id: 'west_altar' },
      { id: 'east_altar' },
    ]);
  });

  it('HudSyncEmitter emits updates when activeBadges change', () => {
    const emitter = new HudSyncEmitter();
    const updates: Array<Array<{ id: string; remainingSec?: number; stacks?: number }> | undefined> = [];
    const cb = (s: { activeBadges?: Array<{ id: string; remainingSec?: number; stacks?: number }> } | null) => {
      updates.push(s?.activeBadges);
    };

    emitter.emitStatusEffects({ activeBadges: [{ id: 'awakened_dragon', remainingSec: 5 }] }, cb);
    emitter.emitStatusEffects({ activeBadges: [{ id: 'awakened_dragon', remainingSec: 5 }] }, cb);
    emitter.emitStatusEffects({ activeBadges: [{ id: 'awakened_dragon', remainingSec: 4, stacks: 2 }] }, cb);

    expect(updates).toEqual([
      [{ id: 'awakened_dragon', remainingSec: 5 }],
      [{ id: 'awakened_dragon', remainingSec: 4, stacks: 2 }],
    ]);
  });

  it('SpellVfxRenderer manages dynamic badge aura batches via extraAuraKeys', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const renderer = new SpellVfxRenderer(scene);
      const pos = new Vector3(0, 0, 0);

      renderer.updateItemAndStatusAuras(2, pos, pos, {
        extraAuraKeys: ['shojin'],
      });
      renderer.update(0.016);
      const active = scene.meshes.filter(
        (m) => m.name.startsWith('hv_item_aura_batch_') && m.isEnabled() && m.thinInstanceCount > 0
      );
      expect(active.reduce((sum, m) => sum + m.thinInstanceCount, 0)).toBe(1);

      renderer.updateItemAndStatusAuras(2, pos, pos, {});
      renderer.update(0.016);
      const cleared = scene.meshes.filter(
        (m) => m.name.startsWith('hv_item_aura_batch_') && m.isEnabled() && m.thinInstanceCount > 0
      );
      expect(cleared).toHaveLength(0);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });
});
