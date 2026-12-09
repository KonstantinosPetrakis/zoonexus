import '@client/styles/index.css';
import { flushSync } from 'react-dom';
import { createRoot, Root } from 'react-dom/client';
import { Color4, Engine, HemisphericLight, Material, Scene, Vector3 } from '@babylonjs/core';
import { HARVEST_VALLEY_MAP } from '@zoonexus/shared';
import { AltarRenderer } from '@client/game/altar_renderer';
import { EntityAnimationController } from '@client/game/animation/entity_animation_controller';
import { UnitModelLoader } from '@client/game/animation/unit_model_loader';
import { listPreloadableUnitModelSpecs } from '@client/game/animation/unit_model_registry';
import { EntityMeshFactory } from '@client/game/entity_mesh_factory';
import { FloatingTextRenderer } from '@client/game/floating_text_renderer';
import { FogOfWarRenderer } from '@client/game/fog_of_war_renderer';
import { GraphicsSettings } from '@client/game/graphics_settings';
import { HealthBarRenderer } from '@client/game/health_bar_renderer';
import { renderMap } from '@client/game/map_renderer';
import { ProjectileRenderer } from '@client/game/projectile_renderer';
import { RelicRenderer } from '@client/game/relic_renderer';
import { BushRustleController } from '@client/game/shaders/bush_rustle_shader';
import { CreekWaterController } from '@client/game/shaders/creek_water_shader';
import { createMeteorRadiation } from '@client/game/shaders/meteor_radiation_shader';
import { prewarmSceneShaders } from '@client/game/shaders/shader_prewarm';
import { SlashEffectSystem } from '@client/game/slash_effect';
import { SpellVfxRenderer } from '@client/game/spell_vfx_renderer';
import {
  listPreloadableProjectileModelSpecs,
  listPreloadableVfxPropSpecs,
} from '@client/game/vfx/projectile_model_registry';
import { VfxAssetCache } from '@client/game/vfx/vfx_asset_cache';
import { VfxParticlePool } from '@client/game/vfx/vfx_particle_pool';
import {
  PromoAudioCue,
  PromoBrowserBootConfig,
  PromoDirectorApi,
  PromoSceneController,
  SceneNumber,
} from '../promo_types';
import { PromoCameraDirector } from './camera_director';
import {
  PromoHudState,
  PromoLogoStageState,
  PromoOverlayRoot,
  PromoVictoryState,
} from './hud_mock_bridge';
import { SceneActorRig } from './scene_actor_rig';
import { createScene1TopLaneDrone } from './scenes/scene1_top_lane_drone';
import { createScene2RiverAltars } from './scenes/scene2_river_altars';
import { createScene3HeroDuel } from './scenes/scene3_hero_duel';
import { createScene4BossFight } from './scenes/scene4_boss_fight';
import { createScene5NexusVictory } from './scenes/scene5_nexus_victory';
import { createScene6GlassShatterLogo } from './scenes/scene6_glass_shatter_logo';
import { syncSteppedAnimations } from './virtual_clock';

declare global {
  interface Window {
    __PROMO_DIRECTOR__?: PromoDirectorApi;
  }
}

const HIGH_GRAPHICS: GraphicsSettings = {
  antiAliasing: 'high',
  shadows: 'high',
  surface: 'high',
  effects: 'on',
};

const PROMO_UNIT_MODEL_IDS = new Set([
  'champion:kikicha',
  'champion:ignatius',
  'champion:lily',
  'monster:vilemaw',
  'minion:melee',
  'minion:ranged',
  'minion:siege',
]);

class PromoRuntime {
  private readonly reactRoot: Root;
  private canvas: HTMLCanvasElement | null = null;
  private engine: Engine | null = null;
  private scene: Scene | null = null;
  private cameraDirector: PromoCameraDirector | null = null;
  private creekWaterController: CreekWaterController | null = null;
  private sceneFactories = new Map<SceneNumber, () => PromoSceneController>();
  private activeScene: PromoSceneController | null = null;

  private hudState: PromoHudState | null = null;
  private victoryState: PromoVictoryState | null = null;
  private logoState: PromoLogoStageState | null = null;
  private bootConfig: PromoBrowserBootConfig | null = null;

  constructor(rootEl: HTMLElement) {
    this.reactRoot = createRoot(rootEl);
    this.renderTree();
  }

  private renderTree(): void {
    flushSync(() => {
      this.reactRoot.render(
        <div className="game-container">
          <canvas
            id="renderCanvas"
            ref={(el) => {
              this.canvas = el;
            }}
          />
          {this.bootConfig && (
            <PromoOverlayRoot
              aspect={this.bootConfig.aspect}
              hud={this.hudState}
              victory={this.victoryState}
              logoStage={this.logoState}
              babylonScene={this.scene}
            />
          )}
        </div>
      );
    });
  }

  public async boot(config: PromoBrowserBootConfig): Promise<void> {
    this.bootConfig = config;
    this.renderTree();

    if (!this.canvas) {
      throw new Error('Promo canvas element failed to mount.');
    }
    this.canvas.width = config.width;
    this.canvas.height = config.height;

    const engine = new Engine(this.canvas, true, { stencil: true, preserveDrawingBuffer: true });
    engine.setHardwareScalingLevel(1);
    const scene = new Scene(engine);
    scene.skipPointerMovePicking = true;
    scene.clearColor = new Color4(0.03, 0.04, 0.06, 1.0);

    const hemi = new HemisphericLight('promoHemiLight', new Vector3(0.2, 1, 0.4), scene);
    hemi.intensity = 0.9;

    this.engine = engine;
    this.scene = scene;

    const cameraDirector = new PromoCameraDirector(scene, config.aspect);
    this.cameraDirector = cameraDirector;

    const vfxAssetCache = new VfxAssetCache(scene);
    const vfxParticlePool = new VfxParticlePool(scene, vfxAssetCache);
    const projectileRenderer = new ProjectileRenderer(scene, vfxAssetCache, vfxParticlePool);
    const slashEffectSystem = new SlashEffectSystem(scene);
    const spellVfxRenderer = new SpellVfxRenderer(scene, vfxAssetCache, vfxParticlePool);
    const healthBarRenderer = new HealthBarRenderer(scene);
    const floatingTextRenderer = new FloatingTextRenderer(scene);
    const altarRenderer = new AltarRenderer(scene);
    const relicRenderer = new RelicRenderer(scene);
    const unitModelLoader = new UnitModelLoader(scene);
    const animationController = new EntityAnimationController();
    const entityMeshFactory = new EntityMeshFactory(scene, unitModelLoader, vfxAssetCache);
    const bushRustleController = new BushRustleController();
    const creekWaterController = new CreekWaterController();
    this.creekWaterController = creekWaterController;

    const renderRes = await renderMap(scene, HARVEST_VALLEY_MAP, HIGH_GRAPHICS);
    const requiredSpecs = listPreloadableUnitModelSpecs().filter((s) => PROMO_UNIT_MODEL_IDS.has(s.id));

    await Promise.all([
      unitModelLoader.preload(requiredSpecs),
      vfxAssetCache.preloadAll([
        ...listPreloadableProjectileModelSpecs(),
        ...listPreloadableVfxPropSpecs(),
      ]),
    ]);

    bushRustleController.setEnabled(true);
    creekWaterController.setEnabled(true);
    bushRustleController.attachBushMeshes(HARVEST_VALLEY_MAP, renderRes.bushMeshes);
    creekWaterController.attachWaterMaterials(renderRes.waterMaterials, renderRes.waterChannel);

    const fowRenderer = new FogOfWarRenderer(
      scene,
      HARVEST_VALLEY_MAP,
      renderRes.mapMaterials,
      HIGH_GRAPHICS.surface
    );
    fowRenderer.updateVisibility([], [], [{ x: 0, z: 0, radius: 500 }], true);
    createMeteorRadiation(scene, fowRenderer, true);

    await vfxAssetCache.prewarmVfxAssets();
    await vfxParticlePool.prewarm();
    await prewarmSceneShaders(scene, renderRes.bushMeshes);

    const mutableMapMats = new Set<Material>(renderRes.waterMaterials);
    for (const meshes of renderRes.bushMeshes.values()) {
      for (const m of meshes) {
        if (m.material) mutableMapMats.add(m.material);
      }
    }
    for (const mat of renderRes.mapMaterials) {
      if (!mutableMapMats.has(mat) && !mat.isFrozen) {
        mat.freeze();
      }
    }

    vfxAssetCache.freezeSharedMaterials();
    projectileRenderer.freezeMaterials();
    floatingTextRenderer.freezeMaterials();
    slashEffectSystem.freezeMaterials();
    spellVfxRenderer.freezeSharedMaterials();

    const rig = new SceneActorRig({
      scene,
      unitModelLoader,
      entityMeshFactory,
      animationController,
      projectileRenderer,
      slashEffectSystem,
      spellVfxRenderer,
      healthBarRenderer,
      floatingTextRenderer,
      objectiveMeshes: renderRes.objectiveMeshes,
      updateActorShadows: renderRes.updateActorShadows,
    });

    this.sceneFactories.set(1, () => createScene1TopLaneDrone(rig, cameraDirector));
    this.sceneFactories.set(2, () =>
      createScene2RiverAltars(
        rig,
        cameraDirector,
        altarRenderer,
        relicRenderer,
        bushRustleController
      )
    );
    this.sceneFactories.set(3, () =>
      createScene3HeroDuel(rig, cameraDirector, (hud) => {
        this.hudState = hud;
      })
    );
    this.sceneFactories.set(4, () => createScene4BossFight(rig, cameraDirector));
    this.sceneFactories.set(5, () =>
      createScene5NexusVictory(
        scene,
        rig,
        cameraDirector,
        renderRes.objectiveMeshes,
        (victory) => {
          this.victoryState = victory;
        }
      )
    );
    this.sceneFactories.set(6, () =>
      createScene6GlassShatterLogo(
        scene,
        cameraDirector,
        spellVfxRenderer,
        { width: config.width, height: config.height },
        config.logoUrl,
        config.shatterBgUrl,
        (logo) => {
          this.logoState = logo;
        }
      )
    );

    window.__PROMO_CLOCK__?.enterSteppedMode();
    this.renderTree();
  }

  public async prepareScene(
    sceneId: SceneNumber
  ): Promise<{ durationSec: number; audioCues: PromoAudioCue[] }> {
    this.activeScene?.dispose();
    this.hudState = null;
    this.victoryState = null;
    this.logoState = null;
    this.renderTree();

    const factory = this.sceneFactories.get(sceneId);
    if (!factory) {
      throw new Error(`Unknown promo scene: ${sceneId}`);
    }

    const controller = factory();
    this.activeScene = controller;
    await controller.setup();
    this.renderTree();

    // Prime Babylon deltaTime & GPU buffers once before recording Frame 0
    if (this.engine && this.scene && this.cameraDirector) {
      const primeDt = 1 / (this.bootConfig?.renderFps ?? 60);
      window.__PROMO_CLOCK__?.advanceMs(primeDt * 1000);
      this.engine.beginFrame();
      this.scene.render();
      this.engine.endFrame();
      syncSteppedAnimations();
    }

    return {
      durationSec: controller.durationSec,
      audioCues: [...controller.getAudioCues()],
    };
  }

  public async stepFrame(elapsedSec: number, dtSec: number): Promise<void> {
    if (!this.activeScene || !this.engine || !this.scene) return;
    window.__PROMO_CLOCK__?.advanceMs(dtSec * 1000);
    this.creekWaterController?.update(dtSec);
    this.activeScene.step(elapsedSec, dtSec);
    this.renderTree();
    syncSteppedAnimations();

    this.engine.beginFrame();
    this.scene.render();
    this.engine.endFrame();
  }
}

const rootEl = document.getElementById('promo-root');
if (!rootEl) {
  throw new Error('Missing #promo-root container.');
}
const runtime = new PromoRuntime(rootEl);

window.__PROMO_DIRECTOR__ = {
  boot: (config) => runtime.boot(config),
  prepareScene: (sceneId) => runtime.prepareScene(sceneId),
  stepFrame: (elapsedSec, dtSec) => runtime.stepFrame(elapsedSec, dtSec),
};
