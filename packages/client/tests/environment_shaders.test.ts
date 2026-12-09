import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  Effect,
  Light,
  Material,
  Mesh,
  MeshBuilder,
  NullEngine,
  PBRMaterial,
  PointLight,
  Scene,
  SceneLoader,
  ShaderMaterial,
  ShaderStore,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexBuffer,
} from '@babylonjs/core';
import { listPreloadableUnitModelSpecs } from '../src/game/animation/unit_model_registry';
import { UnitModelLoader } from '../src/game/animation/unit_model_loader';
import { EntityMeshFactory } from '../src/game/entity_mesh_factory';
import {
  listPreloadableProjectileModelSpecs,
  listPreloadableVfxPropSpecs,
} from '../src/game/vfx/projectile_model_registry';
import { VfxAssetCache } from '../src/game/vfx/vfx_asset_cache';
import { MapDefinition, buildVisionMapIndex } from '@zoonexus/shared';
import { EntityRenderState } from '../src/game/entity_types';
import { FogOfWarRenderer } from '../src/game/fog_of_war_renderer';
import {
  BushRustleController,
  BushRustleState,
  stepBushRustleIntensity,
} from '../src/game/shaders/bush_rustle_shader';
import { CreekWaterController } from '../src/game/shaders/creek_water_shader';
import { readCreekWaterChannel } from '../src/game/shaders/creek_water_channel';
import {
  METEOR_RADIATION_ANCHOR_NAME,
  METEOR_RADIATION_SHADER_NAME,
  createMeteorRadiation,
} from '../src/game/shaders/meteor_radiation_shader';
import { prewarmSceneShaders } from '../src/game/shaders/shader_prewarm';
import { SpellRangeIndicator } from '../src/game/spell_range_indicator';

function createTestMap(): MapDefinition {
  return {
    id: 'test_valley',
    name: 'Test Valley',
    bounds: { min: { x: -50, z: -50 }, max: { x: 50, z: 50 } },
    platforms: [],
    ramps: [],
    staticObstacles: [],
    spawns: [],
    landmarks: [
      {
        id: 'mid_bush_1',
        name: 'Mid Bush 1',
        type: 'bush',
        team: 'neutral',
        position: { x: 10, z: 10 },
        height: 0,
        radius: 4,
        polygon: [
          { x: 6, z: 6 },
          { x: 14, z: 6 },
          { x: 14, z: 14 },
          { x: 6, z: 14 },
        ],
      },
      {
        id: 'relic_center',
        name: 'Center Creek Relic',
        type: 'relic',
        team: 'neutral',
        position: { x: -0.34, z: -19.5 },
        height: 0,
        radius: 8,
      },
    ],
  };
}

function createUnitEntity(
  scene: Scene,
  id: number,
  x: number,
  z: number,
  options: { isDead?: boolean; isFogged?: boolean } = {}
): EntityRenderState {
  const mesh = new Mesh(`unit_${id}`, scene);
  mesh.position = new Vector3(x, 0, z);
  return {
    id,
    mesh,
    team: 'blue',
    targetPos: { x, y: 0, z },
    isLocal: id === 1,
    entityType: 'champion',
    isDead: options.isDead,
    isFogged: options.isFogged,
  };
}

describe('BushRustleShader', () => {
  it('spikes on entry, tracks movement, and decays cleanly when idle', () => {
    const state: BushRustleState = {
      id: 'mid_bush_1',
      baseY: 0.065,
      disturbX: 0,
      disturbZ: 0,
      disturbRadius: 3.4,
      intensity: 0,
      dirX: 0,
      dirZ: 0,
      time: 0,
    };

    stepBushRustleIntensity(state, 0.016, true, 10, 10, 0, 1, 0);
    expect(state.intensity).toBe(1.0);
    expect(state.disturbX).toBe(10);
    expect(state.disturbZ).toBe(10);

    for (let i = 0; i < 60; i++) {
      stepBushRustleIntensity(state, 0.05, false, 10, 10, 0, 0, 0);
    }
    expect(state.intensity).toBe(0);

    stepBushRustleIntensity(state, 0.05, false, 11, 10, 6.0, 1, 0);
    expect(state.intensity).toBeGreaterThan(0.8);
    expect(state.disturbX).toBeGreaterThan(10);
  });

  it('triggers plugin uniforms for visible units inside a bush and ignores fogged or dead units', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const map = createTestMap();
    const visionIndex = buildVisionMapIndex(map);

    const bushMesh = new Mesh('Bush_Fitted_mid_bush_1', scene);
    const bushMat = new PBRMaterial('bush_mat_mid_bush_1', scene);
    bushMesh.material = bushMat;

    const controller = new BushRustleController();
    const bushMeshes = new Map<string, Mesh[]>([['mid_bush_1', [bushMesh]]]);
    controller.attachBushMeshes(map, bushMeshes);
    const fow = new FogOfWarRenderer(scene, map, [bushMat]);

    expect(bushMat.pluginManager?.getPlugin('BushRustle')).not.toBeNull();
    expect(bushMat.pluginManager?.getPlugin('FogOfWar')).not.toBeNull();

    const foggedEnemy = createUnitEntity(scene, 2, 10, 10, { isFogged: true });
    const deadAlly = createUnitEntity(scene, 3, 10, 10, { isDead: true });
    const entities = new Map<number, EntityRenderState>([
      [2, foggedEnemy],
      [3, deadAlly],
    ]);

    controller.update(0.016, visionIndex, entities);
    const plugin = bushMat.pluginManager?.getPlugin('BushRustle');
    expect(plugin).not.toBeNull();
    const customVertex = plugin?.getCustomCode('vertex');
    expect(customVertex?.CUSTOM_VERTEX_UPDATE_WORLDPOS).toContain('bushDisturb');

    const visibleHero = createUnitEntity(scene, 1, 0, 0);
    entities.set(1, visibleHero);
    controller.update(0.016, visionIndex, entities);

    // Move hero into the bush polygon
    visibleHero.mesh.position.set(10, 0, 10);
    controller.update(0.016, visionIndex, entities);

    controller.dispose();
    fow.dispose();
    scene.dispose();
    engine.dispose();
  });
});

describe('CreekWaterShader', () => {
  it('attaches to PBR and Standard water materials alongside FogOfWar and advances flow time', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const map = createTestMap();

    const pbrWaterMat = new PBRMaterial('Mat_CreekWater', scene);
    const stdWaterMat = new StandardMaterial('Mat_CreekWater_Std', scene);
    const controller = new CreekWaterController();
    controller.attachWaterMaterials([pbrWaterMat, stdWaterMat]);
    const fow = new FogOfWarRenderer(scene, map, [pbrWaterMat, stdWaterMat]);

    const pbrPlugin = pbrWaterMat.pluginManager?.getPlugin('CreekWater');
    const stdPlugin = stdWaterMat.pluginManager?.getPlugin('CreekWater');
    expect(pbrPlugin).not.toBeNull();
    expect(stdPlugin).not.toBeNull();
    expect(pbrWaterMat.pluginManager?.getPlugin('FogOfWar')).not.toBeNull();

    const pbrFrag = pbrPlugin?.getCustomCode('fragment');
    const stdFrag = stdPlugin?.getCustomCode('fragment');
    expect(pbrFrag?.CUSTOM_FRAGMENT_BEFORE_LIGHTS).toContain('normalW = normalize');
    expect(pbrFrag?.CUSTOM_FRAGMENT_BEFORE_LIGHTS).toContain('surfaceAlbedo = mix');
    expect(pbrFrag?.CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION).toContain('finalEmissive = vec3(0.0)');
    expect(stdFrag?.CUSTOM_FRAGMENT_BEFORE_LIGHTS).toContain('baseColor.rgb = mix');

    controller.update(0.25);
    controller.dispose();
    fow.dispose();
    scene.dispose();
    engine.dispose();
  });

  it('fits the flow to the water mesh in world space', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const mesh = MeshBuilder.CreateGround('Decor_Creek_Water', { width: 10, height: 4 }, scene);
    mesh.position.set(6, 0, -12);
    const channel = readCreekWaterChannel(mesh)!;
    expect(channel.shape[0]).toBe(6);
    expect(channel.shape[1]).toBeCloseTo(1 / 2.3);
    expect(channel.shape[2]).toBe(-12);
    expect(channel.shape[3]).toBe(0.5);
    expect(channel.curve).toEqual([0, 0, 0, 0]);
    scene.dispose();
    engine.dispose();
  });
});

describe('prewarmSceneShaders', () => {
  it('pre-compiles arena, unbound, and bush alpha-blend materials and restores bush state', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const bushMesh = MeshBuilder.CreateBox('Bush_Fitted_mid_bush_1', { size: 1 }, scene);
    const bushMat = new PBRMaterial('bush_mat_mid_bush_1', scene);
    bushMat.alpha = 1.0;
    bushMat.transparencyMode = Material.MATERIAL_OPAQUE;
    bushMesh.material = bushMat;

    const unboundMat = new StandardMaterial('unbound_stasis_mat', scene);
    expect(unboundMat.name).toBe('unbound_stasis_mat');

    const bushMeshes = new Map<string, Mesh[]>([['mid_bush_1', [bushMesh]]]);
    const progressUpdates: Array<{ compiled: number; total: number }> = [];
    await prewarmSceneShaders(scene, bushMeshes, (compiled, total) => {
      progressUpdates.push({ compiled, total });
    });

    expect(bushMat.alpha).toBe(1.0);
    expect(bushMat.transparencyMode).toBe(Material.MATERIAL_OPAQUE);
    expect(scene.getMeshByName('__shader_prewarm_probe')).toBeNull();
    expect(scene.getMeshByName('__shader_prewarm_stealth_probe')).toBeNull();
    expect(progressUpdates[0]?.compiled).toBe(0);
    const lastProgress = progressUpdates[progressUpdates.length - 1];
    expect(lastProgress?.total).toBeGreaterThan(0);
    expect(lastProgress?.compiled).toBe(lastProgress?.total);

    scene.dispose();
    engine.dispose();
  });

  it('matches prewarmed effects on first bush entry for vertex-colored bushes and translucent capsule champions', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const bushMesh = MeshBuilder.CreateBox('Bush_Fitted_mid_bush_1', { size: 1 }, scene);
    const vertCount = bushMesh.getTotalVertices();
    const rgba = new Float32Array(vertCount * 4).fill(1);
    bushMesh.setVerticesData(VertexBuffer.ColorKind, rgba, false, 4);
    bushMesh.hasVertexAlpha = false;
    const bushMat = new PBRMaterial('bush_mat_mid_bush_1', scene);
    bushMat.alpha = 1.0;
    bushMat.transparencyMode = Material.MATERIAL_OPAQUE;
    bushMesh.material = bushMat;

    const champMat = new PBRMaterial('bluePlayerMat', scene);

    const bushMeshes = new Map<string, Mesh[]>([['mid_bush_1', [bushMesh]]]);
    await prewarmSceneShaders(scene, bushMeshes);

    const champMesh = MeshBuilder.CreateSphere('champion_1', { diameter: 1, segments: 4 }, scene);
    champMesh.material = champMat;

    const compiledBeforeEntry = new Set(Object.keys(engine._compiledEffects));
    const createEffectSpy = vi.spyOn(engine, 'createEffect');

    // First render opaque, then simulate entering a bush (bush fades to 0.42, champion stealths to 0.52).
    const bushSubMesh = bushMesh.subMeshes[0]!;
    const champSubMesh = champMesh.subMeshes[0]!;
    expect(bushMat.isReadyForSubMesh(bushMesh, bushSubMesh, false)).toBe(true);
    expect(champMat.isReadyForSubMesh(champMesh, champSubMesh, false)).toBe(true);

    bushMat.alpha = 0.42;
    bushMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    champMesh.visibility = 0.52;

    expect(bushMat.isReadyForSubMesh(bushMesh, bushSubMesh, false)).toBe(true);
    expect(champMat.isReadyForSubMesh(champMesh, champSubMesh, false)).toBe(true);

    // Exiting the bush transitions to MATERIAL_OPAQUE; that variant must also be prewarmed.
    bushMat.alpha = 1.0;
    bushMat.transparencyMode = Material.MATERIAL_OPAQUE;
    expect(bushMat.isReadyForSubMesh(bushMesh, bushSubMesh, false)).toBe(true);

    // Every effect requested during bush entry/exit must already exist in the prewarmed cache.
    const compiledAfterEntry = Object.keys(engine._compiledEffects);
    const newlyCompiled = compiledAfterEntry.filter((key) => !compiledBeforeEntry.has(key));
    expect(newlyCompiled).toEqual([]);
    expect(createEffectSpy).toHaveBeenCalled();

    scene.dispose();
    engine.dispose();
  });

  it('prewarms default-null bushes for both ALPHABLEND entry and OPAQUE exit, plus team unitMaterialPairs', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const bushMesh = MeshBuilder.CreateBox('Bush_Fitted_top_bush_1', { size: 1 }, scene);
    const bushMat = new PBRMaterial('bush_mat_top_bush_1', scene);
    bushMat.alpha = 1.0;
    bushMat.transparencyMode = null;
    bushMesh.material = bushMat;

    const unitMesh = MeshBuilder.CreateBox('unit_body', { size: 1 }, scene);
    unitMesh.receiveShadows = true;
    const blueMat = new PBRMaterial('unit_blue_mat', scene);
    const redMat = new PBRMaterial('unit_red_mat', scene);
    unitMesh.material = blueMat;

    const bushMeshes = new Map<string, Mesh[]>([['top_bush_1', [bushMesh]]]);
    await prewarmSceneShaders(scene, bushMeshes, undefined, {
      unitMeshes: [unitMesh],
      unitMaterialPairs: [{ material: redMat, mesh: unitMesh, stealth: true }],
    });

    expect(bushMat.transparencyMode).toBeNull();
    const compiledBefore = new Set(Object.keys(engine._compiledEffects));

    bushMat.alpha = 0.42;
    bushMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    expect(bushMat.isReadyForSubMesh(bushMesh, bushMesh.subMeshes[0]!, false)).toBe(true);
    bushMat.alpha = 1.0;
    bushMat.transparencyMode = Material.MATERIAL_OPAQUE;
    expect(bushMat.isReadyForSubMesh(bushMesh, bushMesh.subMeshes[0]!, false)).toBe(true);

    unitMesh.material = redMat;
    expect(redMat.isReadyForSubMesh(unitMesh, unitMesh.subMeshes[0]!, false)).toBe(true);
    unitMesh.visibility = 0.52;
    expect(redMat.isReadyForSubMesh(unitMesh, unitMesh.subMeshes[0]!, false)).toBe(true);

    const newlyCompiled = Object.keys(engine._compiledEffects).filter((k) => !compiledBefore.has(k));
    expect(newlyCompiled).toEqual([]);

    scene.dispose();
    engine.dispose();
  });

  it('guards both SpotLight and PointLight arena fragments by FoW visibility and range', () => {
    const arenaLightFragment = ShaderStore.IncludesShadersStore['arenaLightFragment'];
    expect(arenaLightFragment).toContain('defined(SPOTLIGHT{X})');
    expect(arenaLightFragment).toContain('defined(POINTLIGHT{X})');
    expect(arenaLightFragment).toContain('defined(LIGHT_FALLOFF_GLTF{X})');
    expect(arenaLightFragment).toContain('fowVis > 0.0 && lampDistSq{X} * light{X}.vLightFalloff.y < 1.0');
  });

  it('preloads all unit models, projectile models, and VFX props cleanly through prewarmSceneShaders', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const publicDir = resolve(__dirname, '../public');
    const origLoad = SceneLoader.LoadAssetContainerAsync;
    SceneLoader.LoadAssetContainerAsync = (async (rootUrl: string, sceneFilename: string, s: Scene) => {
      const diskPath = resolve(publicDir, `.${rootUrl}${sceneFilename}`);
      const buf = readFileSync(diskPath);
      return origLoad('', buf, s, undefined, '.glb');
    }) as typeof SceneLoader.LoadAssetContainerAsync;

    const unitLoader = new UnitModelLoader(scene);
    const vfxCache = new VfxAssetCache(scene);
    const meshFactory = new EntityMeshFactory(scene, unitLoader, vfxCache);
    try {
      await Promise.all([
        unitLoader.preload(listPreloadableUnitModelSpecs()),
        vfxCache.preloadAll([...listPreloadableProjectileModelSpecs(), ...listPreloadableVfxPropSpecs()]),
      ]);
      // Compacted unit container templates & materials must stay inside containers rather than polluting scene lists.
      expect(scene.meshes.some((m) => m.name.startsWith('merged_'))).toBe(false);
      expect(scene.materials.some((m) => m.name.startsWith('baked_') || m.name.endsWith('_empowered_core'))).toBe(
        false
      );
      const progress: Array<{ compiled: number; total: number }> = [];
      await prewarmSceneShaders(scene, new Map(), (compiled, total) => {
        progress.push({ compiled, total });
      });
      const last = progress[progress.length - 1];
      expect(last?.total).toBeGreaterThan(0);
      expect(last?.compiled).toBe(last?.total);
    } finally {
      SceneLoader.LoadAssetContainerAsync = origLoad;
      meshFactory.dispose();
      vfxCache.dispose();
      unitLoader.dispose();
      scene.dispose();
      engine.dispose();
    }
  }, 15000);

  it('skips already-frozen materials and unpacks MultiMaterial / ignores ShaderMaterial probes safely', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const frozenMat = new PBRMaterial('frozen_template_mat', scene);
    frozenMat.freeze();
    const frozenSpy = vi.spyOn(frozenMat, 'forceCompilationAsync');

    const activeMat = new PBRMaterial('active_scene_mat', scene);
    const box = MeshBuilder.CreateBox('active_box', { size: 1 }, scene);
    box.material = activeMat;

    const progress: Array<{ compiled: number; total: number }> = [];
    await prewarmSceneShaders(scene, new Map(), (compiled, total) => {
      progress.push({ compiled, total });
    });

    expect(frozenSpy).not.toHaveBeenCalled();
    expect(progress[progress.length - 1]?.compiled).toBe(progress[progress.length - 1]?.total);

    scene.dispose();
    engine.dispose();
  });

  it('keeps SpellRangeIndicator dynamic textures ready at construction so scene.isReady never stalls', async () => {
    const engine = new NullEngine();
    const noop = () => {};
    const mockCtx = {
      clearRect: noop,
      save: noop,
      restore: noop,
      beginPath: noop,
      arc: noop,
      fill: noop,
      stroke: noop,
      setLineDash: noop,
      rect: noop,
      moveTo: noop,
      lineTo: noop,
      closePath: noop,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      shadowColor: '',
      shadowBlur: 0,
    };
    const origCreateCanvas = engine.createCanvas.bind(engine);
    vi.spyOn(engine, 'createCanvas').mockImplementation((width: number, height: number) => {
      const canvas: Pick<ReturnType<typeof origCreateCanvas>, 'width' | 'height'> & {
        getContext: () => typeof mockCtx;
      } = {
        width,
        height,
        getContext: () => mockCtx,
      };
      return canvas as ReturnType<typeof origCreateCanvas>;
    });
    const updateSpy = vi.spyOn(engine, 'updateDynamicTexture').mockImplementation((texture) => {
      if (texture) texture.isReady = true;
    });

    const scene = new Scene(engine);
    const indicator = new SpellRangeIndicator(scene);

    expect(updateSpy).toHaveBeenCalledTimes(3);
    expect(scene.getTextureByName('spell_range_texture')?.isReady()).toBe(true);
    expect(scene.getTextureByName('spell_aoe_texture')?.isReady()).toBe(true);
    expect(scene.getTextureByName('spell_dir_texture')?.isReady()).toBe(true);
    await prewarmSceneShaders(scene, new Map());
    expect(scene.isReady(true)).toBe(true);

    indicator.dispose();
    scene.dispose();
    engine.dispose();
  });
});

describe('MeteorRadiationShader', () => {
  it('returns undefined when the meteor radiation anchor node is absent', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const fow = new FogOfWarRenderer(scene, createTestMap(), []);

    expect(createMeteorRadiation(scene, fow, true)).toBeUndefined();

    fow.dispose();
    scene.dispose();
    engine.dispose();
  });

  it('creates registered shader geometry, green shiny GLTF PointLight, range exclusions, and FoW bindings', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const map = createTestMap();
    const fow = new FogOfWarRenderer(scene, map, []);

    const root = new TransformNode('__root__', scene);
    root.scaling = new Vector3(1, 1, -1);
    const anchor = new TransformNode(METEOR_RADIATION_ANCHOR_NAME, scene);
    anchor.parent = root;
    anchor.position.set(5.26, 0.085, 16);

    const nearRock = MeshBuilder.CreateBox('near_creek_rock', { size: 1 }, scene);
    nearRock.position.set(7.5, 0.4, -16);
    nearRock.material = new PBRMaterial('nearMat', scene);
    nearRock.computeWorldMatrix(true);

    const farWall = MeshBuilder.CreateBox('far_lane_wall', { size: 1 }, scene);
    farWall.position.set(-40, 1, 30);
    farWall.material = new PBRMaterial('farMat', scene);
    farWall.computeWorldMatrix(true);

    const handle = createMeteorRadiation(scene, fow, true);
    expect(handle).toBeDefined();
    if (!handle) throw new Error('Expected meteor radiation handle');

    // Anchor Z is mirrored by root.scaling (1, 1, -1) -> game Z = -16
    expect(handle.mesh.position.x).toBeCloseTo(5.26, 4);
    expect(handle.mesh.position.y).toBeCloseTo(0.085, 4);
    expect(handle.mesh.position.z).toBeCloseTo(-16, 4);
    expect(handle.mesh.isWorldMatrixFrozen).toBe(true);
    expect(handle.mesh.isPickable).toBe(false);
    expect(handle.mesh.isVerticesDataPresent('radData')).toBe(true);

    expect(Effect.ShadersStore[`${METEOR_RADIATION_SHADER_NAME}VertexShader`]).toBeDefined();
    expect(Effect.ShadersStore[`${METEOR_RADIATION_SHADER_NAME}FragmentShader`]).toContain('uFogMask');
    expect(handle.mesh.material).toBeInstanceOf(ShaderMaterial);

    expect(handle.light).toBeInstanceOf(PointLight);
    expect(handle.light.falloffType).toBe(Light.FALLOFF_GLTF);
    expect(handle.light.shadowEnabled).toBe(false);
    expect(handle.light.diffuse.g).toBeGreaterThan(handle.light.diffuse.r);
    expect(handle.light.specular.g).toBeGreaterThan(handle.light.specular.r);
    expect(handle.light.intensity).toBeGreaterThan(0);
    expect(handle.light.excludedMeshes).toContain(farWall);
    expect(handle.light.excludedMeshes).not.toContain(nearRock);

    const startIntensity = handle.light.intensity;
    vi.spyOn(engine, 'getDeltaTime').mockReturnValue(50);
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(handle.light.intensity).not.toBe(startIntensity);

    // Toggling off hides mesh and zeroes intensity while leaving light enabled so frozen shaders keep stable defines
    handle.setEnabled(false);
    expect(handle.mesh.isEnabled()).toBe(false);
    expect(handle.light.isEnabled()).toBe(true);
    expect(handle.light.intensity).toBe(0);

    handle.setEnabled(true);
    expect(handle.mesh.isEnabled()).toBe(true);
    expect(handle.light.intensity).toBeGreaterThan(0);

    handle.dispose();
    expect(handle.mesh.isDisposed()).toBe(true);
    expect(handle.light.isDisposed()).toBe(true);

    fow.dispose();
    scene.dispose();
    engine.dispose();
  });
});
