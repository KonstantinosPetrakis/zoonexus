import { existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MeshBuilder, NullEngine, Scene, StandardMaterial, Vector3 } from '@babylonjs/core';
import { EntityRenderState } from '../src/game/entity_types';
import { ProjectileRenderer } from '../src/game/projectile_renderer';
import { SpellVfxRenderer } from '../src/game/spell_vfx_renderer';
import {
  listPreloadableProjectileModelSpecs,
  listPreloadableVfxPropSpecs,
  PROJECTILE_MODEL_REGISTRY,
  resolveProjectileModelKey,
  resolveProjectileModelSpec,
} from '../src/game/vfx/projectile_model_registry';
import { VfxAssetCache } from '../src/game/vfx/vfx_asset_cache';
import { VfxParticlePool } from '../src/game/vfx/vfx_particle_pool';
import {
  resolveBuffAuraPreset,
  resolveDashImpactPreset,
  resolveDelayedAoEPreset,
  VFX_TEXTURE_MANIFEST,
} from '../src/game/vfx/vfx_presets';
import { ensureVfxShadersRegistered } from '../src/game/vfx/vfx_shaders';

const CLIENT_PUBLIC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../public');

describe('VFX Registries, Public Assets & Parity', () => {
  it('resolves Kikicha auto and Q projectile specs and verifies all GLBs & VFX textures exist on disk', () => {
    const qSpec = resolveProjectileModelSpec({ spellId: 'kikicha_q', sourceChampionId: 'kikicha' });
    expect(qSpec?.id).toBe('kikicha_q');
    expect(qSpec?.glbPath).toBe('/models/projectiles/projectile_kikicha_q.glb');
    expect(qSpec?.coreMaterialName).toBe('core_glow');

    const autoSpec = resolveProjectileModelSpec({ sourceChampionId: 'kikicha' });
    expect(autoSpec?.id).toBe('champion:kikicha:auto');
    expect(autoSpec?.glbPath).toBe('/models/projectiles/projectile_kikicha_auto.glb');

    expect(resolveProjectileModelKey({ minionType: 'ranged' })).toBe('minion:ranged:auto');
    expect(resolveProjectileModelKey({ minionType: 'ranged', isEmpowered: true })).toBe(
      'minion:ranged:primal_harvest'
    );
    expect(resolveProjectileModelKey({ minionType: 'siege' })).toBe('minion:siege:auto');
    expect(resolveProjectileModelKey({ minionType: 'siege', isEmpowered: true })).toBe(
      'minion:siege:primal_harvest'
    );
    expect(resolveProjectileModelKey({ monsterType: 'lesser_wraith' })).toBe('monster:lesser_wraith:auto');
    expect(resolveProjectileModelKey({ monsterType: 'big_wraith' })).toBe('monster:big_wraith:auto');
    expect(resolveProjectileModelKey({ monsterType: 'vilemaw' })).toBe('monster:vilemaw:auto');
    expect(resolveProjectileModelSpec({ minionType: 'siege' })?.teamMaterialName).toBe('team_tint');
    expect(resolveProjectileModelSpec({ minionType: 'ranged', isEmpowered: true })?.glbPath).toBe(
      '/models/projectiles/projectile_minion_primal_harvest_pumpkin.glb'
    );
    expect(listPreloadableProjectileModelSpecs()).toHaveLength(Object.keys(PROJECTILE_MODEL_REGISTRY).length);

    expect(VFX_TEXTURE_MANIFEST).toHaveLength(13);
    for (const entry of VFX_TEXTURE_MANIFEST) {
      const diskPath = resolve(CLIENT_PUBLIC_DIR, `.${entry.path}`);
      expect(existsSync(diskPath), `Missing VFX texture ${diskPath}`).toBe(true);
      expect(statSync(diskPath).size).toBeGreaterThan(100);
    }

    for (const spec of [...listPreloadableProjectileModelSpecs(), ...listPreloadableVfxPropSpecs()]) {
      const diskPath = resolve(CLIENT_PUBLIC_DIR, `.${spec.glbPath}`);
      expect(existsSync(diskPath), `Missing projectile/VFX GLB ${diskPath}`).toBe(true);
      expect(statSync(diskPath).size).toBeGreaterThan(1000);
    }

    expect(resolveDelayedAoEPreset('kikicha_w').outerRingTexture).toBe('vfx_ring_arcane_outer');
    expect(resolveDelayedAoEPreset('bramblehorn_shockwave').outerRingTexture).toBe('vfx_ring_arcane_outer');
    expect(resolveDashImpactPreset('kikicha_r').craterTexture).toBe('vfx_crack_impact_radial');
    expect(resolveDashImpactPreset('bramblehorn_shockwave').craterTexture).toBe('vfx_crack_impact_radial');
    expect(resolveBuffAuraPreset('curseclaw')?.runeTexture).toBe('vfx_rune_circle_swirl');
  });

  it('registers custom VFX shaders and maintains hitbox indicator parity when effects are off', () => {
    ensureVfxShadersRegistered();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const assetCache = new VfxAssetCache(scene);
    assetCache.ensureTexturesLoaded();
    const particlePool = new VfxParticlePool(scene, assetCache);
    const projectileRenderer = new ProjectileRenderer(scene, assetCache, particlePool);
    const spellVfx = new SpellVfxRenderer(scene, assetCache, particlePool);

    try {
      // Effects OFF: decorative swirls/pillars/domes/particles/ribbons stay disabled,
      // while combat-critical W boundary, W fill, R shockwave, E aura, and projectile stay visible.
      projectileRenderer.setEffectsEnabled(false);
      spellVfx.setEffectsEnabled(false);

      const entities = new Map<number, EntityRenderState>();
      const targetMesh = MeshBuilder.CreateBox('target_root', { size: 1 }, scene);
      targetMesh.position.set(10, 0, 0);
      entities.set(2, {
        id: 2,
        mesh: targetMesh,
        team: 'red',
        targetPos: { x: 10, y: 0, z: 0 },
        isLocal: false,
      });

      // Spawn a Kikicha projectile aimed at +X (entity 2) and verify +Z model yaw aligns immediately (+PI/2)
      projectileRenderer.updateProjectile(
        99,
        { x: 0, y: 1, z: 0 },
        'blue',
        { sourceChampionId: 'kikicha', isEmpowered: true, targetEntityId: 2, entities }
      );
      const projNode = scene.getTransformNodeByName('proj_root_99') ?? scene.getMeshByName('proj_mesh_99');
      expect(projNode).toBeDefined();
      expect(projNode?.rotation.y).toBeCloseTo(Math.PI / 2, 3);
      projectileRenderer.syncActiveProjectiles(new Set(), entities);

      spellVfx.handleEvent({
        type: 'ground_aoe_start',
        id: 101,
        position: { x: 4, yVisual: 0, z: 4 },
        radius: 3.5,
        delaySeconds: 0.75,
        team: 'blue',
        spellId: 'kikicha_w',
      });

      const aoeOuter = scene.meshes.find((m) => m.name === 'aoe_indicator_101');
      const aoeFill = scene.meshes.find((m) => m.name === 'aoe_pulse_101');
      const aoeSwirl = scene.meshes.find((m) => m.name === 'aoe_swirl_101');
      const aoeRunes = scene.meshes.find((m) => m.name === 'aoe_rune_101');
      expect(aoeOuter).toBeDefined();
      expect(aoeFill).toBeDefined();
      expect(aoeSwirl).toBeUndefined();
      expect(aoeRunes).toBeUndefined();

      spellVfx.handleEvent({
        type: 'dash_impact',
        position: { x: 8, yVisual: 0, z: 2 },
        radius: 5.0,
        team: 'blue',
        spellId: 'kikicha_r',
      });
      expect(scene.meshes.find((m) => m.name.startsWith('dash_impact_ring_'))).toBeDefined();
      expect(scene.meshes.find((m) => m.name.startsWith('dash_impact_dome_'))).toBeUndefined();
      expect(scene.meshes.find((m) => m.name.startsWith('dash_impact_decal_'))).toBeUndefined();

      spellVfx.updateCurseclawAuraForEntity(1, new Vector3(0, 0, 0), true);
      expect(scene.meshes.find((m) => m.name === 'curseclaw_aura_mesh_1')).toBeDefined();

      spellVfx.handleEvent({
        type: 'cone_blast',
        id: 201,
        casterId: 1,
        spellId: 'ignatius_q',
        origin: { x: 0, yVisual: 0, z: 0 },
        direction: { x: 1, z: 0 },
        range: 5.5,
        angleDeg: 65,
        durationSeconds: 0.4,
      });
      const lowCone = scene.meshes.find((m) => m.name === 'cone_lines_201');
      expect(lowCone).toBeDefined();
      expect(lowCone?.material).toBeInstanceOf(StandardMaterial);

      // Toggling effects back ON creates full ornamental layers for new casts
      spellVfx.setEffectsEnabled(true);
      projectileRenderer.setEffectsEnabled(true);
      spellVfx.handleEvent({
        type: 'ground_aoe_start',
        id: 102,
        position: { x: -4, yVisual: 0, z: -4 },
        radius: 3.5,
        delaySeconds: 0.75,
        team: 'red',
        spellId: 'kikicha_w',
      });
      expect(scene.meshes.filter((m) => m.name === 'aoe_swirl_102')).toHaveLength(1);
      expect(scene.meshes.filter((m) => m.name === 'aoe_rune_102')).toHaveLength(1);

      // Ignatius & Lily kinetic VFX events execute cleanly in NullEngine
      spellVfx.handleEvent({
        type: 'cone_blast',
        casterId: 1,
        spellId: 'ignatius_q',
        origin: { x: 0, yVisual: 0, z: 0 },
        direction: { x: 0, z: 1 },
        range: 10.5,
        angleDeg: 65,
      });
      spellVfx.handleEvent({
        type: 'zone_start',
        id: 200,
        casterId: 1,
        spellId: 'ignatius_r',
        position: { x: 2, yVisual: 0, z: 2 },
        radius: 10.5,
        duration: 2.5,
        followCaster: false,
      });
      expect(scene.meshes.find((m) => m.name === 'zone_ring_200')).toBeDefined();
      spellVfx.handleEvent({ type: 'zone_end', id: 200, spellId: 'ignatius_r' });
      expect(scene.meshes.find((m) => m.name === 'zone_ring_200')).toBeUndefined();

      spellVfx.handleEvent({
        type: 'tether_update',
        id: 201,
        casterId: 1,
        targetPos: { x: 0, yVisual: 0, z: 6 },
        phase: 'pull',
        spellId: 'ignatius_e',
      });
      spellVfx.handleEvent({
        type: 'projectile_explode',
        position: { x: 12, yVisual: 0, z: 0 },
        radius: 7.0,
        spellId: 'lily_r',
      });
      spellVfx.update(0.1);
    } finally {
      spellVfx.dispose();
      projectileRenderer.dispose();
      particlePool.dispose();
      assetCache.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

  it('reuses pooled meshes, shared frozen materials, and persistent particle systems with zero per-cast growth', async () => {
    ensureVfxShadersRegistered();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const assetCache = new VfxAssetCache(scene);
    const particlePool = new VfxParticlePool(scene, assetCache);
    const projectileRenderer = new ProjectileRenderer(scene, assetCache, particlePool);
    const spellVfx = new SpellVfxRenderer(scene, assetCache, particlePool);

    await assetCache.prewarmVfxAssets();
    await particlePool.prewarm();
    assetCache.freezeSharedMaterials();
    projectileRenderer.freezeMaterials();
    spellVfx.freezeSharedMaterials();

    const entities = new Map<number, EntityRenderState>();
    const targetMesh = MeshBuilder.CreateBox('target_root', { size: 1 }, scene);
    targetMesh.position.set(8, 0, 0);
    entities.set(2, {
      id: 2,
      mesh: targetMesh,
      team: 'red',
      targetPos: { x: 8, y: 0, z: 0 },
      isLocal: false,
    });

    const fireFullWave = (baseId: number) => {
      spellVfx.handleEvent({
        type: 'ground_aoe_start',
        id: baseId + 1,
        position: { x: 4, yVisual: 0, z: 4 },
        radius: 3.5,
        delaySeconds: 0.4,
        team: 'blue',
        spellId: 'kikicha_w',
      });
      spellVfx.handleEvent({
        type: 'ground_aoe_detonate',
        position: { x: 4, yVisual: 0, z: 4 },
        radius: 3.5,
        team: 'blue',
        spellId: 'kikicha_w',
      });
      spellVfx.handleEvent({
        type: 'dash_impact',
        position: { x: 6, yVisual: 0, z: 2 },
        radius: 4.5,
        team: 'blue',
        spellId: 'kikicha_r',
      });
      spellVfx.handleEvent({
        type: 'flash_blink',
        origin: { x: 0, yVisual: 0, z: 0 },
        destination: { x: 4, yVisual: 0, z: 0 },
      });
      spellVfx.handleEvent({
        type: 'smite_impact',
        targetId: 2,
        position: { x: 8, yVisual: 0, z: 0 },
      });
      spellVfx.handleEvent({
        type: 'item_chain_lightning',
        points: [
          { x: 0, yVisual: 0, z: 0 },
          { x: 4, yVisual: 0, z: 2 },
          { x: 8, yVisual: 0, z: 0 },
        ],
        color: 'blue',
      });
      spellVfx.handleEvent({
        type: 'item_projectile_volley',
        origin: { x: 0, yVisual: 0, z: 0 },
        targets: [
          { x: 4, yVisual: 0, z: 2 },
          { x: 6, yVisual: 0, z: -2 },
        ],
        style: 'fire_bolt',
      });
      spellVfx.handleEvent({
        type: 'fountain_laser',
        sourceId: 1,
        targetId: 2,
        sourcePos: { x: 0, yVisual: 0, z: 0 },
        targetPos: { x: 8, yVisual: 0, z: 0 },
        team: 'blue',
      });
      spellVfx.handleEvent({
        type: 'cone_blast',
        id: baseId + 2,
        casterId: 1,
        spellId: 'ignatius_q',
        origin: { x: 0, yVisual: 0, z: 0 },
        direction: { x: 1, z: 0 },
        range: 5.5,
        angleDeg: 65,
        durationSeconds: 0.35,
      });
      spellVfx.handleEvent({
        type: 'zone_start',
        id: baseId + 3,
        casterId: 1,
        spellId: 'ignatius_r',
        position: { x: 2, yVisual: 0, z: 2 },
        radius: 6.5,
        duration: 0.4,
        followCaster: false,
      });
      spellVfx.handleEvent({
        type: 'tether_update',
        id: baseId + 4,
        casterId: 1,
        targetPos: { x: 0, yVisual: 0, z: 6 },
        phase: 'pull',
        spellId: 'ignatius_e',
      });
      spellVfx.handleEvent({
        type: 'projectile_explode',
        position: { x: 10, yVisual: 0, z: 0 },
        radius: 5.0,
        spellId: 'lily_r',
      });
      projectileRenderer.updateProjectile(
        baseId + 5,
        { x: 2, y: 1, z: 0 },
        'blue',
        { sourceChampionId: 'kikicha', targetEntityId: 2, entities }
      );
      projectileRenderer.spawnEphemeralFlight(
        {
          type: 'projectile_flight',
          id: baseId + 6,
          startPos: { x: 0, yVisual: 0, z: 0 },
          endPos: { x: 8, yVisual: 0, z: 0 },
          speed: 20,
          team: 'blue',
          spellId: 'kikicha_q',
        },
        entities
      );
    };

    const advanceToRest = () => {
      projectileRenderer.syncActiveProjectiles(new Set(), entities);
      for (let i = 0; i < 15; i++) {
        spellVfx.update(0.1);
        projectileRenderer.update(0.1, entities);
      }
    };

    try {
      // Warm up pools cleanly through wave 1 and verify invariants on an active cast
      fireFullWave(300);
      const activeAoe = scene.meshes.find((m) => m.name === 'aoe_indicator_301');
      expect(activeAoe?.alwaysSelectAsActiveMesh).toBe(true);
      expect(activeAoe?.doNotSyncBoundingInfo).toBe(false);
      advanceToRest();

      const meshesBaseline = scene.meshes.length;
      const materialsBaseline = scene.materials.length;
      const particleSystemsBaseline = scene.particleSystems.length;
      expect(particleSystemsBaseline).toBeLessThanOrEqual(5);

      // Wave 2 must reuse prewarmed/pooled meshes, frozen materials, and shared particle systems
      fireFullWave(400);
      expect(scene.meshes.length).toBe(meshesBaseline);
      expect(scene.materials.length).toBe(materialsBaseline);
      expect(scene.particleSystems.length).toBe(particleSystemsBaseline);

      advanceToRest();
      expect(scene.meshes.length).toBe(meshesBaseline);
      expect(scene.materials.length).toBe(materialsBaseline);
      expect(scene.particleSystems.length).toBe(particleSystemsBaseline);
    } finally {
      spellVfx.dispose();
      projectileRenderer.dispose();
      particlePool.dispose();
      assetCache.dispose();
      scene.dispose();
      engine.dispose();
    }
  });
});
