import {
  AbstractMesh,
  BlackAndWhitePostProcess,
  Color3,
  Color4,
  Engine,
  FxaaPostProcess,
  HemisphericLight,
  Material,
  Mesh,
  Observer,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import {
  createLoadProgressEmitter,
  EngineLoadProgress,
  LOAD_STAGE_BANDS,
} from './load_progress';
import {
  ALTAR_UNLOCK_TIME_SECONDS,
  AStarPathfinder,
  ChampionSpellsSnapshot,
  EntitySnapshot,
  EntityStatusEffects,
  HARVEST_VALLEY_CAMPS,
  JUNGLE_INITIAL_SPAWN_SECONDS,
  MapDefinition,
  NavGrid,
  PlayerLocationInfo,
  RELIC_INITIAL_SPAWN_SECONDS,
  SnapshotPacket,
  HarvestValleyMapProvider,
  VisionRevealZone,
  computeElevation,
  findContainingBushId,
  getEntityWorldMetrics,
  getPlayerLocationInfo,
  hasStatusBadge,
  stepPath,
} from '@zoonexus/shared';
import { CLIENT_SETTINGS } from '../config';
import { GameAudioBridge } from '../audio';
import { gameClient } from '../network/game_client';
import { AltarRenderer } from './altar_renderer';
import { stepDashMotion } from './animation/dash_jump_arc';
import { EntityAnimationController } from './animation/entity_animation_controller';
import { UnitModelLoader } from './animation/unit_model_loader';
import { listPreloadableUnitModelSpecs } from './animation/unit_model_registry';
import { AttackRangeIndicator } from './attack_range_indicator';
import { MobaCameraController } from './camera';
import { EntityMeshFactory } from './entity_mesh_factory';
import {
  bindObjectiveMeshes,
  collectClientVisionObservers,
  createClientVisionObserverScratch,
  processSnapshotAnimationEvents,
  stepEntityInterpolationAndAttachments,
  syncSnapshotEntities,
} from './entity_sync_manager';
import { ENTITY_ANIM_CULL_DIST_SQ, EntityRenderState } from './entity_types';
import { FloatingTextRenderer } from './floating_text_renderer';
import { FogOfWarRenderer } from './fog_of_war_renderer';
import { HealthBarRenderer } from './health_bar_renderer';
import { HoverHighlightSystem } from './hover_highlight';
import {
  CastHudState,
  HarvestWellHudState,
  HudSyncEmitter,
  LocalCombatHudState,
  LocalItemHudState,
  ObjectiveHudState,
  ScoreboardChampionState,
} from './hud_sync';
import { ClientInputController, MutableEngineRuntimeState } from './input_controller';
import { renderMap } from './map_renderer';
import { MinimapCampTracker } from './minimap_camp_tracker';
import { buildMinimapFrame, createMinimapFrameScratch } from './minimap_frame_builder';
import { isMaskPointVisible } from './minimap_renderer';
import { MinimapEntityMarker, MinimapFrameData } from './minimap_types';
import { MoveReticleSystem } from './move_reticle';
import { NexusExplosionEffect } from './nexus_explosion';
import { PredictionReconciler } from './prediction_reconciler';
import { ProjectileRenderer } from './projectile_renderer';
import { RecallRenderer } from './recall_renderer';
import { RelicRenderer } from './relic_renderer';
import { SlashEffectSystem } from './slash_effect';
import { SpellRangeIndicator } from './spell_range_indicator';
import { SpellVfxRenderer } from './spell_vfx_renderer';
import {
  listPreloadableProjectileModelSpecs,
  listPreloadableVfxPropSpecs,
} from './vfx/projectile_model_registry';
import { VfxAssetCache } from './vfx/vfx_asset_cache';
import { VfxParticlePool } from './vfx/vfx_particle_pool';
import { BushRustleController } from './shaders/bush_rustle_shader';
import { CreekWaterController } from './shaders/creek_water_shader';
import { createMeteorRadiation, type MeteorRadiationHandle } from './shaders/meteor_radiation_shader';
import { prewarmSceneShaders } from './shaders/shader_prewarm';
import { GraphicsSettings, getGraphicsSettings } from './graphics_settings';
import { getClientSettings, subscribeClientSettings } from '../settings/client_settings';

export type {
  CastHudState,
  HarvestWellHudState,
  LocalCombatHudState,
  LocalItemHudState,
  ObjectiveHudState,
  ScoreboardChampionState,
} from './hud_sync';

export interface MultiplayerEngineHandle {
  dispose: () => void;
  scene: Scene;
  setGroundClickHandler: (handler: ((point: { x: number; y: number; z: number }) => boolean) | null) => void;
  setLocalEntityId: (id: number) => void;
  triggerRecall?: () => void;
  castSpell?: (slot: 'Q' | 'W' | 'E' | 'R' | 'D' | 'F') => void;
  upgradeSpell?: (slot: 'Q' | 'W' | 'E' | 'R') => void;
  useItem?: (slotIndex: number, fromHudClick?: boolean) => void;
  cancelPendingItemTarget?: () => void;
  cancelPendingCastTarget?: () => void;
  cancelTargetingOrAttackMove?: () => boolean;
  setInputBlocked?: (blocked: boolean) => void;
  previewSpellRange?: (slot: 'Q' | 'W' | 'E' | 'R' | 'D' | 'F') => void;
  clearSpellRange?: () => void;
  previewItemRange?: (itemId: string) => void;
  clearItemRange?: () => void;
  getMapData?: () => MapDefinition | null;
  subscribeMinimapFrame?: (listener: (frame: MinimapFrameData) => void) => () => void;
  panCameraTo?: (worldX: number, worldZ: number) => void;
  setMinimapCameraPeek?: (pos: { x: number; z: number } | null) => void;
  setMinimapDragging?: (active: boolean) => void;
  issueMinimapMove?: (worldX: number, worldZ: number) => void;
  applyGraphicsSettings?: (settings: GraphicsSettings) => Promise<void>;
  triggerNexusExplosion?: (
    position: { x: number; y?: number; yVisual?: number; z: number },
    nexusTeam: 'blue' | 'red'
  ) => void;
  notifyShopOpenChange?: (isOpen: boolean) => void;
  notifyShopIntent?: (action: 'buy' | 'sell' | 'undo') => void;
}

function setBushGroupAlpha(meshes: Mesh[] | undefined, alpha: number): void {
  if (!meshes) return;
  const isTransparent = alpha < 0.99;
  for (const mesh of meshes) {
    const mat = mesh.material;
    if (!mat) continue;
    mat.alpha = alpha;
    mat.transparencyMode = isTransparent ? Material.MATERIAL_ALPHABLEND : Material.MATERIAL_OPAQUE;
  }
}

function setMaterialsFrozen(materials: readonly Material[], frozen: boolean): void {
  for (const material of materials) {
    if (frozen && !material.isFrozen) material.freeze();
    else if (!frozen && material.isFrozen) material.unfreeze();
  }
}

function createDisposedHandle(scene: Scene, dispose: () => void): MultiplayerEngineHandle {
  return {
    dispose,
    scene,
    setGroundClickHandler: () => {},
    setLocalEntityId: () => {},
  };
}

export interface MultiplayerEngineOptions {
  canvas: HTMLCanvasElement;
  localTeam: 'blue' | 'red';
  onVitalsUpdate: (
    health: { current: number; max: number },
    mana: { current: number; max: number },
    shield?: { current: number; max: number }
  ) => void;
  onLocationUpdate?: (location: PlayerLocationInfo & { x: number; z: number }) => void;
  initialLocalEntityId?: number;
  onCameraLockUpdate?: (isLocked: boolean) => void;
  onGameTimeUpdate?: (gameTimeSeconds: number) => void;
  onProgressionUpdate?: (progression: { level: number; currentXP: number; targetXP: number; gold: number }) => void;
  onRecallUpdate?: (recall: { isRecalling: boolean; elapsed: number; duration: number } | null) => void;
  abortSignal?: AbortSignal;
  onSpellsUpdate?: (spells: ChampionSpellsSnapshot) => void;
  onStatusEffectsUpdate?: (status: EntityStatusEffects | null) => void;
  onItemHudUpdate?: (hud: LocalItemHudState) => void;
  onShopToggleRequest?: () => void;
  onInspectedUnitUpdate?: (unit: EntitySnapshot | null) => void;
  onScoreboardUpdate?: (champions: ScoreboardChampionState[]) => void;
  initialGraphics?: GraphicsSettings;
  onCastUpdate?: (cast: CastHudState | null) => void;
  onObjectivesUpdate?: (objectives: ObjectiveHudState) => void;
  onCombatStatsUpdate?: (stats: LocalCombatHudState) => void;
  onLoadProgress?: (progress: EngineLoadProgress) => void;
}

function buildObjectivesHudState(
  snapshotEntities: readonly EntitySnapshot[],
  latestGameTimeSeconds: number,
  fowRenderer: FogOfWarRenderer | null,
  bossCampTracker: MinimapCampTracker
): ObjectiveHudState {
  const fogMask = fowRenderer ? fowRenderer.getMaskSnapshot() : null;
  const bossMarkers: MinimapEntityMarker[] = [];
  let relicState: ObjectiveHudState['relicState'] = 'UNSPAWNED';
  let relicRespawnSec = Math.max(0, RELIC_INITIAL_SPAWN_SECONDS - latestGameTimeSeconds);
  const defaultWell: HarvestWellHudState = {
    team: 'neutral',
    state: 'LOCKED_PRE_MATCH',
    lockoutSec: Math.max(0, ALTAR_UNLOCK_TIME_SECONDS - latestGameTimeSeconds),
  };
  let westWell: HarvestWellHudState = { ...defaultWell };
  let eastWell: HarvestWellHudState = { ...defaultWell };

  for (const s of snapshotEntities) {
    if (s.entityType === 'relic') {
      relicState = s.relicState ?? 'UNSPAWNED';
      relicRespawnSec =
        relicState === 'UNSPAWNED'
          ? Math.max(0, RELIC_INITIAL_SPAWN_SECONDS - latestGameTimeSeconds)
          : (s.relicRespawnSec ?? 0);
    } else if (s.entityType === 'altar') {
      const aState = s.altarState ?? 'LOCKED_PRE_MATCH';
      const well: HarvestWellHudState = {
        team: s.controllingTeam ?? 'neutral',
        state: aState,
        lockoutSec:
          aState === 'LOCKED_PRE_MATCH'
            ? Math.max(0, ALTAR_UNLOCK_TIME_SECONDS - latestGameTimeSeconds)
            : (s.altarLockoutSec ?? 0),
      };
      if (s.altarId === 'altar_west') westWell = well;
      else if (s.altarId === 'altar_east') eastWell = well;
    } else if (s.entityType === 'monster' && !s.isDead) {
      bossMarkers.push({
        id: s.id,
        entityType: 'monster',
        team: s.team ?? 'neutral',
        x: s.position.x,
        z: s.position.z,
        isDead: false,
        isFogged: Boolean(s.isFogged),
        isLocal: false,
        monsterType: s.monsterType,
      });
    }
  }

  const [bossState] = bossCampTracker.update(
    latestGameTimeSeconds,
    bossMarkers,
    (x, z) => isMaskPointVisible(fogMask, x, z)
  );
  return {
    relicState,
    relicRespawnSec,
    westWell,
    eastWell,
    bramblehornStatus: bossState?.status ?? 'unspawned',
    bramblehornRespawnSec:
      bossState?.respawnRemainingSec ??
      Math.max(0, JUNGLE_INITIAL_SPAWN_SECONDS - latestGameTimeSeconds),
  };
}

function stepLocalPrediction(params: {
  state: MutableEngineRuntimeState;
  entities: Map<number, EntityRenderState>;
  heroYOffset: number;
  dt: number;
  nowMs: number;
  mapData: MapDefinition;
  pathfinder: AStarPathfinder;
  predictionReconciler: PredictionReconciler;
  animationController: EntityAnimationController;
}): void {
  const {
    state,
    entities,
    heroYOffset,
    dt,
    nowMs,
    mapData,
    pathfinder,
    predictionReconciler,
    animationController,
  } = params;

  if (state.localEntityId === null) return;
  const localState = entities.get(state.localEntityId);
  if (!localState) return;

  if (state.localDash) {
    if (localState.isDead) {
      state.localDash = null;
      state.recentLocalDash = null;
      return;
    }
    const dash = state.localDash;
    const stepRes = stepDashMotion(
      dash,
      localState.mesh.position.x,
      localState.mesh.position.z,
      heroYOffset,
      state.gameSpeedMultiplier,
      dt
    );
    localState.mesh.position.set(stepRes.x, stepRes.y, stepRes.z);
    if (stepRes.yawRad !== undefined) {
      localState.mesh.rotation.y = stepRes.yawRad;
    }
    if (stepRes.arrived) {
      state.recentLocalDash = { targetPos: dash.targetPos, completedAtMs: nowMs };
      state.localDash = null;
      animationController.endState(localState.id, dash.animTrigger ?? 'cast_r');
    }
    predictionReconciler.recordPosition(localState.mesh.position.x, localState.mesh.position.z, nowMs);
    return;
  }

  if (
    CLIENT_SETTINGS.enableClientPrediction &&
    !state.localCast &&
    (state.localPath || state.localTargetMove)
  ) {
    if (
      localState.isDead ||
      hasStatusBadge(localState.statusEffects, 'charmed') ||
      hasStatusBadge(localState.statusEffects, 'stasis') ||
      hasStatusBadge(localState.statusEffects, 'rooted') ||
      hasStatusBadge(localState.statusEffects, 'stunned')
    ) {
      state.localTargetMove = null;
      state.localPath = null;
      predictionReconciler.recordPosition(localState.mesh.position.x, localState.mesh.position.z, nowMs);
      return;
    }
    const currentPos = { x: localState.mesh.position.x, z: localState.mesh.position.z };
    if (!state.localPath && state.localTargetMove) {
      state.localPath = pathfinder.findPath(currentPos, state.localTargetMove);
    }

    const path =
      state.localPath && state.localPath.length > 0
        ? state.localPath
        : state.localTargetMove
          ? [state.localTargetMove]
          : [];
    const effectiveSpeed = state.localSpeed * state.gameSpeedMultiplier;
    const step = stepPath(currentPos, path, effectiveSpeed, dt, 0.55, mapData);

    localState.mesh.position.x = step.nextPos.x;
    localState.mesh.position.z = step.nextPos.z;
    localState.mesh.position.y = computeElevation(step.nextPos.x, step.nextPos.z, mapData) + heroYOffset;
    state.localPath = step.remainingPath.length > 0 ? step.remainingPath : null;

    if (step.arrived) {
      if (state.localTargetMove) {
        predictionReconciler.markTargetArrived(state.localTargetMove, nowMs);
      }
      state.localTargetMove = null;
      state.localPath = null;
    } else {
      localState.mesh.rotation.y = step.facingAngleRad;
    }
    predictionReconciler.recordPosition(localState.mesh.position.x, localState.mesh.position.z, nowMs);
    return;
  }

  predictionReconciler.recordPosition(localState.mesh.position.x, localState.mesh.position.z, nowMs);
}

function collectShadowActors(
  outActors: AbstractMesh[],
  entities: Map<number, EntityRenderState>,
  focusX: number,
  focusZ: number,
  unitModelLoader: UnitModelLoader
): void {
  outActors.length = 0;
  for (const actor of entities.values()) {
    if (
      actor.isDead ||
      actor.isFogged ||
      (actor.entityType !== 'champion' && actor.entityType !== 'minion' && actor.entityType !== 'monster')
    ) {
      continue;
    }
    const ax = actor.mesh.position.x - focusX;
    const az = actor.mesh.position.z - focusZ;
    if (ax * ax + az * az >= ENTITY_ANIM_CULL_DIST_SQ) continue;
    if (actor.meshes?.length) {
      for (const mesh of actor.meshes) outActors.push(mesh);
    } else if (actor.mesh.isVisible) {
      outActors.push(actor.mesh);
    }
  }
  const vatShadowMeshes = unitModelLoader.getActiveVatShadowMeshes();
  for (let i = 0; i < vatShadowMeshes.length; i++) {
    outActors.push(vatShadowMeshes[i]!);
  }
}

export async function startMultiplayerEngine(
  options: MultiplayerEngineOptions
): Promise<MultiplayerEngineHandle> {
  const {
    canvas,
    localTeam,
    onVitalsUpdate,
    onLocationUpdate,
    initialLocalEntityId,
    onCameraLockUpdate,
    onGameTimeUpdate,
    onProgressionUpdate,
    onRecallUpdate,
    abortSignal,
    onSpellsUpdate,
    onStatusEffectsUpdate,
    onItemHudUpdate,
    onShopToggleRequest,
    onInspectedUnitUpdate,
    onScoreboardUpdate,
    initialGraphics,
    onCastUpdate,
    onObjectivesUpdate,
    onCombatStatsUpdate,
    onLoadProgress,
  } = options;
  const emitLoadProgress = createLoadProgressEmitter(onLoadProgress);
  const graphics = initialGraphics ? { ...initialGraphics } : getGraphicsSettings();
  const engineOptions = {
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance' as const,
    doNotHandleContextLost: true,
    audioEngine: false,
  };
  if (abortSignal?.aborted) {
    const engine = new Engine(canvas, graphics.antiAliasing === 'high', engineOptions);
    const scene = new Scene(engine);
    scene.dispose();
    engine.dispose();
    return createDisposedHandle(scene, () => {});
  }

  let isDisposed = false;
  let cleanup = () => {
    isDisposed = true;
    scene.dispose();
    engine.dispose();
  };

  const onAbort = () => cleanup();
  abortSignal?.addEventListener('abort', onAbort, { once: true });

  const engine = new Engine(canvas, graphics.antiAliasing === 'high', engineOptions);
  const scene = new Scene(engine);
  scene.skipPointerMovePicking = true;
  scene.probesEnabled = false;
  scene.lensFlaresEnabled = false;
  scene.spritesEnabled = false;
  scene.proceduralTexturesEnabled = false;
  scene.collisionsEnabled = false;
  scene.fogEnabled = false;
  scene.physicsEnabled = false;
  scene.autoClear = false;
  scene.autoClearDepthAndStencil = true;
  scene.clearColor = new Color4(0.04, 0.05, 0.08, 1.0);

  const light = new HemisphericLight('light', new Vector3(0.2, 1, 0.4), scene);
  light.intensity = 0.9;

  const stasisGoldMat = new StandardMaterial('stasisGoldMat', scene);
  stasisGoldMat.disableLighting = true;
  stasisGoldMat.emissiveColor = new Color3(0.93, 0.68, 0.12);

  const entities = new Map<number, EntityRenderState>();
  const latestSnapshots = new Map<number, EntitySnapshot>();
  const initialClientSettings = getClientSettings();
  let showTeamAndPosition = initialClientSettings.misc.showTeamAndPosition;
  const cameraController = new MobaCameraController(scene, canvas, {
    initialLocked: false,
    onLockToggle: onCameraLockUpdate,
    panSpeed: initialClientSettings.camera.panSpeed,
    cameraLockCode: initialClientSettings.keybinds.bindings.cameraLock,
    centerCameraCode: initialClientSettings.keybinds.bindings.centerCamera,
  });
  const unsubscribeSettings = subscribeClientSettings((next) => {
    showTeamAndPosition = next.misc.showTeamAndPosition;
    cameraController.setPanSpeed(next.camera.panSpeed);
    cameraController.setKeybinds({
      cameraLock: next.keybinds.bindings.cameraLock,
      centerCamera: next.keybinds.bindings.centerCamera,
    });
  });
  cleanup = () => {
    if (isDisposed) return;
    isDisposed = true;
    abortSignal?.removeEventListener('abort', onAbort);
    unsubscribeSettings();
    cameraController.dispose();
    scene.dispose();
    engine.dispose();
  };
  const camera = cameraController.camera;
  const moveReticleSystem = new MoveReticleSystem(scene);
  const hoverHighlightSystem = new HoverHighlightSystem(scene);
  const healthBarRenderer = new HealthBarRenderer(scene);
  const vfxAssetCache = new VfxAssetCache(scene);
  const vfxParticlePool = new VfxParticlePool(scene, vfxAssetCache);
  const initialEffectsOn = graphics.effects === 'on';
  const projectileRenderer = new ProjectileRenderer(scene, vfxAssetCache, vfxParticlePool);
  projectileRenderer.setEffectsEnabled(initialEffectsOn);
  const attackRangeIndicator = new AttackRangeIndicator(scene);
  const spellRangeIndicator = new SpellRangeIndicator(scene);
  const floatingTextRenderer = new FloatingTextRenderer(scene);
  const slashEffectSystem = new SlashEffectSystem(scene);
  const recallRenderer = new RecallRenderer(scene);
  const spellVfxRenderer = new SpellVfxRenderer(scene, vfxAssetCache, vfxParticlePool);
  spellVfxRenderer.setEffectsEnabled(initialEffectsOn);
  const altarRenderer = new AltarRenderer(scene);
  const relicRenderer = new RelicRenderer(scene);
  const unitModelLoader = new UnitModelLoader(scene);
  const animationController = new EntityAnimationController();
  const entityMeshFactory = new EntityMeshFactory(scene, unitModelLoader, vfxAssetCache);
  const bushRustleController = new BushRustleController();
  const creekWaterController = new CreekWaterController();

  const defaultChampionMetrics = getEntityWorldMetrics('champion');
  const heroYOffset = defaultChampionMetrics.visualHeight / 2;
  const VFX_HEAD_OFFSET_Y = defaultChampionMetrics.visualHeight * 0.83;
  const VFX_CENTER_OFFSET_Y = defaultChampionMetrics.visualHeight * 0.42;
  const VFX_GROUND_OFFSET_Y = 0.05;
  const hudSync = new HudSyncEmitter();
  const bossCampTracker = new MinimapCampTracker({
    boss_vilemaw: HARVEST_VALLEY_CAMPS.boss_vilemaw!,
  });
  const scoreboardCache = new Map<number, ScoreboardChampionState>();
  const predictionReconciler = new PredictionReconciler();
  const scratchBarPos = new Vector3();
  const scratchHeadPos = new Vector3();
  const scratchCenterPos = new Vector3();
  const scratchGroundPos = new Vector3();
  const scratchPopupPos = new Vector3();
  const scratchBushPos = { x: 0, z: 0 };
  const visionObserverScratch = createClientVisionObserverScratch();
  const minimapScratch = createMinimapFrameScratch(localTeam);
  const minimapListeners = new Set<(frame: MinimapFrameData) => void>();
  const audioBridge = new GameAudioBridge({
    localTeam,
    localEntityId: initialLocalEntityId,
  });
  const audioListenerPos = { x: 0, z: 0 };

  let fxaaPostProcess: FxaaPostProcess | null = null;
  const syncAntiAliasing = (mode: GraphicsSettings['antiAliasing']) => {
    if (mode === 'fxaa' && !fxaaPostProcess) {
      fxaaPostProcess = new FxaaPostProcess('hvFxaa', 1.0, camera);
    } else if (mode !== 'fxaa' && fxaaPostProcess) {
      camera.detachPostProcess(fxaaPostProcess);
      fxaaPostProcess.dispose(camera);
      fxaaPostProcess = null;
    }
  };
  syncAntiAliasing(graphics.antiAliasing);

  let deathPostProcess: BlackAndWhitePostProcess | null = null;
  let lastMinimapEmitAtMs = 0;
  let objectiveMeshes = new Map<string, Mesh[]>();
  let bushMeshes = new Map<string, Mesh[]>();
  let shopMeshes = new Map<'blue' | 'red', Mesh[]>();
  let fowRenderer: FogOfWarRenderer | null = null;
  let meteorRadiation: MeteorRadiationHandle | undefined;
  let latestRevealZones: VisionRevealZone[] = [];
  let activeBushId: string | null = null;
  let graphicsApplyVersion = 0;
  let pendingRefreezeObserver: Observer<Scene> | null = null;

  const state: MutableEngineRuntimeState = {
    localEntityId: initialLocalEntityId ?? null,
    localTargetMove: null,
    localPath: null,
    localDash: null,
    recentLocalDash: null,
    localCast: null,
    localSpells: null,
    localMana: null,
    localSpeed: defaultChampionMetrics.moveSpeed,
    heroAttackRange: defaultChampionMetrics.attackRange,
    localInventory: [],
    pendingCastTarget: null,
    isAttackMoveMode: false,
    isRfcRangeActive: false,
    localCurseclawActive: false,
    inspectedEntityId: null,
    inputSeq: 1,
    lastSentSeq: 0,
    gameSpeedMultiplier: 1.0,
    latestGameTimeSeconds: 0,
    lastHudSyncSnap: null,
  };

  const getLocalState = (): EntityRenderState | null => {
    if (state.localEntityId !== null) {
      const local = entities.get(state.localEntityId);
      if (local) return local;
    }
    for (const ent of entities.values()) {
      if (ent.isLocal || (ent.team === localTeam && ent.entityType !== 'objective')) {
        state.localEntityId = ent.id;
        return ent;
      }
    }
    return null;
  };

  const emitItemHudUpdate = () => {
    if (!onItemHudUpdate || !state.lastHudSyncSnap) return;
    hudSync.emitItemHud(
      {
        stats: state.lastHudSyncSnap.stats ?? null,
        inventory: state.lastHudSyncSnap.inventory ?? [],
        activeElixir: state.lastHudSyncSnap.activeElixir ?? null,
        canUndoShop: Boolean(state.lastHudSyncSnap.canUndoShop),
        isOnFountain: Boolean(state.lastHudSyncSnap.isOnFountain),
        isDead: Boolean(state.lastHudSyncSnap.isDead),
        respawnRemainingSec: state.lastHudSyncSnap.respawnTimerRemainingMs
          ? Math.ceil(state.lastHudSyncSnap.respawnTimerRemainingMs / 1000)
          : 0,
        pendingItemSlot: state.pendingCastTarget?.kind === 'item' ? state.pendingCastTarget.slotIndex : null,
        pendingSpellSlot: state.pendingCastTarget?.kind === 'spell' ? state.pendingCastTarget.slot : null,
      },
      onItemHudUpdate
    );
  };

  emitLoadProgress(LOAD_STAGE_BANDS.mapData, 0, 'Loading map data…');
  const mapProvider = new HarvestValleyMapProvider();
  const mapData = await mapProvider.loadMap('harvest_valley');
  if (isDisposed || scene.isDisposed || abortSignal?.aborted) {
    cleanup();
    return createDisposedHandle(scene, cleanup);
  }

  cameraController.setBounds(mapData.bounds);
  const spawn = mapData.spawns.find((entry) => entry.team === localTeam);
  if (spawn) {
    cameraController.snapToPlayer({ x: spawn.position.x, y: spawn.height, z: spawn.position.z });
  }
  const navGrid = new NavGrid(mapData);
  const pathfinder = new AStarPathfinder(navGrid);
  emitLoadProgress(LOAD_STAGE_BANDS.mapData, 1, 'Loading Harvest Valley arena…');

  // Reserve 85% of the arenaModel band for GLB network download and 15% for mesh/collider setup.
  const renderRes = await renderMap(scene, mapData, graphics, (downloadRatio) => {
    emitLoadProgress(LOAD_STAGE_BANDS.arenaModel, downloadRatio * 0.85, 'Loading Harvest Valley arena…');
  });
  if (isDisposed || scene.isDisposed || abortSignal?.aborted) {
    cleanup();
    return createDisposedHandle(scene, cleanup);
  }
  emitLoadProgress(LOAD_STAGE_BANDS.arenaModel, 1, 'Loading units & VFX…');

  // Combine unit + VFX preload counters dynamically so new models/projectiles need no config changes.
  let unitCompleted = 0;
  let unitTotal = 0;
  let vfxCompleted = 0;
  let vfxTotal = 0;
  const emitPreloadProgress = () => {
    const total = unitTotal + vfxTotal;
    const ratio = total > 0 ? (unitCompleted + vfxCompleted) / total : 1;
    emitLoadProgress(LOAD_STAGE_BANDS.preloadAssets, ratio, 'Loading units & VFX…');
  };

  await Promise.all([
    unitModelLoader.preload(listPreloadableUnitModelSpecs(), abortSignal, (done, total) => {
      unitCompleted = done;
      unitTotal = total;
      emitPreloadProgress();
    }),
    vfxAssetCache.preloadAll(
      [...listPreloadableProjectileModelSpecs(), ...listPreloadableVfxPropSpecs()],
      abortSignal,
      (done, total) => {
      vfxCompleted = done;
      vfxTotal = total;
      emitPreloadProgress();
    }),
  ]);
  if (isDisposed || scene.isDisposed || abortSignal?.aborted) {
    cleanup();
    return createDisposedHandle(scene, cleanup);
  }

  objectiveMeshes = renderRes.objectiveMeshes;
  const shadowActors: AbstractMesh[] = [];
  bushMeshes = renderRes.bushMeshes;
  shopMeshes = renderRes.shopMeshes;
  bushRustleController.setEnabled(graphics.effects === 'on');
  creekWaterController.setEnabled(graphics.effects === 'on');
  bushRustleController.attachBushMeshes(mapData, bushMeshes);
  creekWaterController.attachWaterMaterials(renderRes.waterMaterials, renderRes.waterChannel);
  fowRenderer = new FogOfWarRenderer(scene, mapData, renderRes.mapMaterials, graphics.surface);
  meteorRadiation = createMeteorRadiation(scene, fowRenderer, graphics.effects === 'on');
  bindObjectiveMeshes(entities, objectiveMeshes);
  emitLoadProgress(LOAD_STAGE_BANDS.prewarmShaders, 0, 'Prewarming VFX & particle pools…');
  await vfxAssetCache.prewarmVfxAssets(abortSignal);
  if (isDisposed || scene.isDisposed || abortSignal?.aborted) {
    cleanup();
    return createDisposedHandle(scene, cleanup);
  }
  await vfxParticlePool.prewarm(abortSignal);
  if (isDisposed || scene.isDisposed || abortSignal?.aborted) {
    cleanup();
    return createDisposedHandle(scene, cleanup);
  }
  await prewarmSceneShaders(
    scene,
    bushMeshes,
    (compiled, total) => {
      const ratio = total > 0 ? compiled / total : 1;
      emitLoadProgress(LOAD_STAGE_BANDS.prewarmShaders, ratio, 'Compiling shaders…');
    },
    unitModelLoader.getPrewarmMeshes()
  );
  if (isDisposed || scene.isDisposed || abortSignal?.aborted) {
    cleanup();
    return createDisposedHandle(scene, cleanup);
  }
  emitLoadProgress(LOAD_STAGE_BANDS.finalize, 0, 'Finalizing scene…');

  // These arena materials keep their shader defines throughout a match.
  // Bush opacity/breeze rustle, animated water uniforms, and actor materials stay mutable.
  const mutableMapMaterials = new Set(renderRes.waterMaterials);
  for (const meshes of bushMeshes.values()) {
    for (const mesh of meshes) if (mesh.material) mutableMapMaterials.add(mesh.material);
  }
  const staticMapMaterials = renderRes.mapMaterials.filter((mat) => !mutableMapMaterials.has(mat));
  setMaterialsFrozen(staticMapMaterials, true);
  unitModelLoader.setMaterialsFrozen(true);
  if (!stasisGoldMat.isFrozen) stasisGoldMat.freeze();
  vfxAssetCache.freezeSharedMaterials();
  projectileRenderer.freezeMaterials();
  moveReticleSystem.freezeMaterials();
  floatingTextRenderer.freezeMaterials();
  healthBarRenderer.freezeMaterials();
  recallRenderer.freezeMaterials();
  slashEffectSystem.freezeMaterials();
  spellVfxRenderer.freezeSharedMaterials();

  const inputController = new ClientInputController({
    canvas,
    scene,
    camera,
    localTeam,
    heroYOffset,
    defaultMoveSpeed: defaultChampionMetrics.moveSpeed,
    entities,
    latestSnapshots,
    shopMeshes,
    mapData,
    navGrid,
    pathfinder,
    state,
    getLocalState,
    moveReticleSystem,
    hoverHighlightSystem,
    attackRangeIndicator,
    spellRangeIndicator,
    predictionReconciler,
    hudSync,
    emitItemHudUpdate,
    animationController,
    resolveHoverMeshes: (target) => {
      if (!target) {
        unitModelLoader.setHoveredVatMesh(null);
        return null;
      }
      const vatHover = unitModelLoader.setHoveredVatMesh(target.mesh);
      if (vatHover) return vatHover;
      return target.meshes && target.meshes.length > 0 ? target.meshes : target.mesh;
    },
    onShopToggleRequest,
    onInspectedUnitUpdate,
    audio: {
      onMoveClick: () => audioBridge.onLocalMoveClick(),
      onAttackClick: () => audioBridge.onLocalAttackClick(),
      onInspect: () => audioBridge.onLocalUnitInspect(),
      onCastBlocked: () => audioBridge.onLocalCastBlocked(),
    },
  });

  audioBridge.startMatchAudio();

  const unsubscribeShopError = gameClient.onShopError(() => {
    audioBridge.onShopError();
  });

  const unsubscribeMatchEnded = gameClient.onMatchEnded((payload) => {
    audioBridge.onMatchEnded(payload);
  });

  const unsubscribeAudioChat = gameClient.onChat((message) => {
    audioBridge.onSystemChat(message);
  });

  const unsubscribeReward = gameClient.onRewardPopup((popup) => {
    scratchPopupPos.set(popup.position.x, popup.position.yVisual ?? 0, popup.position.z);
    floatingTextRenderer.spawn(scratchPopupPos, popup.gold, popup.xp);
    audioBridge.onRewardPopup(popup);
  });

  const unsubscribeDamage = gameClient.onDamagePopup((popup) => {
    scratchPopupPos.set(popup.position.x, popup.position.yVisual ?? 0, popup.position.z);
    floatingTextRenderer.spawnDamage(
      scratchPopupPos,
      popup.amount,
      popup.damageType,
      popup.isCritical
    );
    audioBridge.onDamagePopup(popup);
  });

  const unsubscribeSnapshot = gameClient.onSnapshot((snapshot: SnapshotPacket) => {
    if (snapshot.speedMultiplier !== undefined) {
      state.gameSpeedMultiplier = snapshot.speedMultiplier;
    }
    state.latestGameTimeSeconds = snapshot.gameTimeSeconds ?? 0;
    hudSync.emitGameTime(state.latestGameTimeSeconds, onGameTimeUpdate);
    latestRevealZones = snapshot.revealZones ?? [];

    if (snapshot.meleeHits) {
      for (const hit of snapshot.meleeHits) {
        slashEffectSystem.spawnSlash(hit.attackerPos, hit.targetPos, hit.team, hit.range);
      }
    }

    if (snapshot.spellEvents) {
      for (const evt of snapshot.spellEvents) {
        if (evt.type === 'projectile_flight') {
          projectileRenderer.spawnEphemeralFlight(evt, entities);
          continue;
        }
        if (evt.type === 'mana_restore_popup') {
          scratchPopupPos.set(evt.position.x, evt.position.yVisual, evt.position.z);
          floatingTextRenderer.spawnMana(scratchPopupPos, evt.amount);
          continue;
        }
        let eventPos: Vector3 | undefined;
        if (evt.type === 'curseclaw_activated') {
          const caster = entities.get(evt.entityId);
          if (caster) {
            eventPos = scratchPopupPos.set(
              caster.mesh.position.x,
              caster.mesh.position.y - heroYOffset,
              caster.mesh.position.z
            );
          }
        }
        spellVfxRenderer.handleEvent(evt, eventPos, entities);
        if (evt.type === 'dash_impact' || evt.type === 'projectile_explode') {
          cameraController.triggerShake(0.9, 0.35);
        }
      }
    }

    syncSnapshotEntities({
      snapshotEntities: snapshot.entities,
      scoreboardKda: snapshot.scoreboardKda,
      renderers: {
        entityMeshFactory,
        animationController,
        projectileRenderer,
        recallRenderer,
        altarRenderer,
        relicRenderer,
        healthBarRenderer,
        spellVfxRenderer,
        attackRangeIndicator,
      },
      state: {
        entities,
        latestSnapshots,
        objectiveMeshes,
        scoreboardCache,
        localTeam,
        heroYOffset,
        defaultMoveSpeed: defaultChampionMetrics.moveSpeed,
        vfxHeadOffsetY: VFX_HEAD_OFFSET_Y,
        vfxCenterOffsetY: VFX_CENTER_OFFSET_Y,
        vfxGroundOffsetY: VFX_GROUND_OFFSET_Y,
        runtime: state,
        stasisGoldMat,
        camera,
        mapData,
        predictionReconciler,
        hudSync,
        scratchBarPos,
        scratchHeadPos,
        scratchCenterPos,
        scratchGroundPos,
      },
      callbacks: {
        getDeathPostProcess: () => deathPostProcess,
        setDeathPostProcess: (pp) => {
          deathPostProcess = pp;
        },
        setRightClickHeld: (held) => inputController.setIsRightClickHeld(held),
        emitItemHudUpdate,
        cancelPendingCastTarget: inputController.cancelPendingCastTarget,
        onVitalsUpdate,
        onProgressionUpdate,
        onCombatStatsUpdate,
        onRecallUpdate,
        onCastUpdate,
        onSpellsUpdate,
        onStatusEffectsUpdate,
        onInspectedUnitUpdate,
        onScoreboardUpdate,
      },
    });

    processSnapshotAnimationEvents(snapshot.animationEvents, entities, animationController);
    audioBridge.onSnapshot(snapshot);

    if (fowRenderer && fowRenderer.needsRecompute()) {
      const { staticObservers, mobileObservers } = collectClientVisionObservers(
        entities,
        localTeam,
        visionObserverScratch
      );
      fowRenderer.updateVisibility(staticObservers, mobileObservers, latestRevealZones, false);
    }

    if (onObjectivesUpdate) {
      hudSync.emitObjectives(
        buildObjectivesHudState(
          snapshot.entities,
          state.latestGameTimeSeconds,
          fowRenderer,
          bossCampTracker
        ),
        onObjectivesUpdate
      );
    }
  });

  const onResize = () => engine.resize();
  window.addEventListener('resize', onResize);

  let lastLocX = Number.NaN;
  let lastLocZ = Number.NaN;
  let lastLocationInfo: PlayerLocationInfo | null = null;

  engine.runRenderLoop(() => {
    if (isDisposed || scene.isDisposed) return;
    const nowMs = performance.now();
    gameClient.perfMonitor.recordFrame(nowMs);
    const dt = Math.min(0.05, engine.getDeltaTime() / 1000);

    inputController.stepFrame();

    // 1. Local Player Cast Windup & Prediction Step along Dash or A* Waypoints
    if (state.localCast) {
      const localState = state.localEntityId !== null ? entities.get(state.localEntityId) : null;
      if (localState?.isDead) {
        state.localCast = null;
      } else {
        state.localCast.elapsed = Math.min(
          state.localCast.duration,
          state.localCast.elapsed + dt * state.gameSpeedMultiplier
        );
      }
    }
    hudSync.emitCast(state.localCast, onCastUpdate);

    stepLocalPrediction({
      state,
      entities,
      heroYOffset,
      dt,
      nowMs,
      mapData,
      pathfinder,
      predictionReconciler,
      animationController,
    });

    if (showTeamAndPosition && state.localEntityId !== null && onLocationUpdate) {
      const localState = entities.get(state.localEntityId);
      if (localState) {
        const lx = localState.mesh.position.x;
        const lz = localState.mesh.position.z;
        if (!lastLocationInfo || Math.abs(lx - lastLocX) > 0.01 || Math.abs(lz - lastLocZ) > 0.01) {
          lastLocX = lx;
          lastLocZ = lz;
          lastLocationInfo = getPlayerLocationInfo(lx, lz, mapData);
        }
        hudSync.emitLocation(
          lastLocationInfo,
          lx,
          lz,
          nowMs,
          onLocationUpdate
        );
      }
    }

    const localMesh = state.localEntityId !== null ? entities.get(state.localEntityId)?.mesh : undefined;
    cameraController.update(dt, localMesh ? localMesh.position : undefined);
    audioListenerPos.x = camera.target.x;
    audioListenerPos.z = camera.target.z;
    audioBridge.setListenerPosition(audioListenerPos);

    stepEntityInterpolationAndAttachments({
      entities,
      localEntityId: state.localEntityId,
      localHasMoveIntent: Boolean(
        !state.localCast && (state.localTargetMove || (state.localPath && state.localPath.length > 0))
      ),
      localIsDashing: Boolean(state.localDash),
      localIsCasting: Boolean(state.localCast),
      gameSpeedMultiplier: state.gameSpeedMultiplier,
      dt,
      healthBarRenderer,
      spellVfxRenderer,
      animationController,
      scratchHeadPos,
      scratchCenterPos,
      scratchGroundPos,
      vfxHeadOffsetY: VFX_HEAD_OFFSET_Y,
      vfxCenterOffsetY: VFX_CENTER_OFFSET_Y,
      vfxGroundOffsetY: VFX_GROUND_OFFSET_Y,
      cameraFocusX: camera.target.x,
      cameraFocusZ: camera.target.z,
      frustumPlanes: scene.frustumPlanes,
    });
    animationController.step(dt, state.gameSpeedMultiplier);
    unitModelLoader.stepAndFlushVat(dt, camera.target.x, camera.target.z);

    if (renderRes.updateActorShadows) {
      collectShadowActors(
        shadowActors,
        entities,
        camera.target.x,
        camera.target.z,
        unitModelLoader
      );
      renderRes.updateActorShadows(
        shadowActors,
        unitModelLoader.getVatShadowSigCount(),
        unitModelLoader.getVatShadowSigPosHash()
      );
    }

    if (state.localEntityId !== null) {
      const localState = entities.get(state.localEntityId);
      if (localState) {
        const groundY = localState.mesh.position.y - heroYOffset;
        attackRangeIndicator.updatePosition(
          localState.mesh.position.x,
          groundY,
          localState.mesh.position.z
        );
      }
    }

    projectileRenderer.update(dt);
    moveReticleSystem.update();
    floatingTextRenderer.update(dt);
    slashEffectSystem.update();
    recallRenderer.update(dt);
    spellVfxRenderer.update(dt);
    altarRenderer.update(dt);
    relicRenderer.update(dt);

    if (fowRenderer) {
      if (fowRenderer.needsRecompute()) {
        const { staticObservers, mobileObservers } = collectClientVisionObservers(
          entities,
          localTeam,
          visionObserverScratch
        );
        fowRenderer.updateVisibility(staticObservers, mobileObservers, latestRevealZones, false);
      }
      fowRenderer.step(dt);

      const localHero = getLocalState();
      let nextBushId: string | null = null;
      if (localHero && !localHero.isDead) {
        scratchBushPos.x = localHero.mesh.position.x;
        scratchBushPos.z = localHero.mesh.position.z;
        nextBushId = findContainingBushId(fowRenderer.getVisionIndex(), scratchBushPos);
      }
      if (nextBushId !== activeBushId) {
        if (activeBushId) {
          setBushGroupAlpha(bushMeshes.get(activeBushId), 1.0);
        }
        if (nextBushId) {
          setBushGroupAlpha(bushMeshes.get(nextBushId), 0.42);
        }
        audioBridge.onLocalBushChange(nextBushId !== null);
        activeBushId = nextBushId;
      }
    }

    bushRustleController.update(dt, fowRenderer?.getVisionIndex() ?? null, entities);
    creekWaterController.update(dt);

    // Throttle tactical minimap Canvas2D redraws to 20Hz (50ms) instead of 144Hz
    if (minimapListeners.size > 0 && nowMs - lastMinimapEmitAtMs >= 50) {
      lastMinimapEmitAtMs = nowMs;
      const frame = buildMinimapFrame({
        entities,
        localEntityId: state.localEntityId,
        localTeam,
        gameTimeSeconds: state.latestGameTimeSeconds,
        localDash: state.localDash,
        localPath: state.localPath,
        localTargetMove: state.localTargetMove,
        cameraController,
        scene,
        fowRenderer,
        scratch: minimapScratch,
      });
      for (const listener of minimapListeners) {
        listener(frame);
      }
    }

    healthBarRenderer.flush(camera);
    scene.render();
  });

  cleanup = () => {
    if (isDisposed) return;
    isDisposed = true;
    minimapListeners.clear();
    abortSignal?.removeEventListener('abort', onAbort);
    inputController.dispose();
    if (pendingRefreezeObserver) {
      scene.onAfterRenderObservable.remove(pendingRefreezeObserver);
      pendingRefreezeObserver = null;
    }
    if (fxaaPostProcess) {
      camera.detachPostProcess(fxaaPostProcess);
      fxaaPostProcess.dispose(camera);
      fxaaPostProcess = null;
    }
    if (deathPostProcess) {
      camera.detachPostProcess(deathPostProcess);
      deathPostProcess.dispose(camera);
      deathPostProcess = null;
    }
    attackRangeIndicator.dispose();
    spellRangeIndicator.dispose();
    hoverHighlightSystem.dispose();
    bushRustleController.dispose();
    creekWaterController.dispose();
    meteorRadiation?.dispose();
    fowRenderer?.dispose();
    healthBarRenderer.dispose();
    floatingTextRenderer.dispose();
    slashEffectSystem.dispose();
    recallRenderer.dispose();
    spellVfxRenderer.dispose();
    altarRenderer.dispose();
    relicRenderer.dispose();
    projectileRenderer.dispose();
    vfxParticlePool.dispose();
    vfxAssetCache.dispose();
    moveReticleSystem.dispose();
    animationController.clear();
    entityMeshFactory.dispose();
    unitModelLoader.dispose();
    stasisGoldMat.dispose();
    cameraController.dispose();
    unsubscribeSettings();
    unsubscribeSnapshot();
    unsubscribeReward();
    unsubscribeDamage();
    unsubscribeShopError();
    unsubscribeMatchEnded();
    unsubscribeAudioChat();
    audioBridge.dispose();
    window.removeEventListener('resize', onResize);
    scene.dispose();
    engine.dispose();
  };

  return {
    dispose: cleanup,
    scene,
    setGroundClickHandler: (handler) => inputController.setGroundClickHandler(handler),
    setLocalEntityId: (id: number) => {
      state.localEntityId = id;
      audioBridge.setLocalEntityId(id);
      for (const [entId, entState] of entities.entries()) {
        entState.isLocal = entId === id;
      }
    },
    notifyShopOpenChange: (isOpen: boolean) => audioBridge.onShopOpenChange(isOpen),
    notifyShopIntent: (action: 'buy' | 'sell' | 'undo') => audioBridge.onShopIntent(action),
    triggerRecall: inputController.triggerRecall,
    castSpell: inputController.castSpell,
    upgradeSpell: inputController.upgradeSpell,
    useItem: inputController.useItem,
    cancelPendingItemTarget: inputController.cancelPendingCastTarget,
    cancelPendingCastTarget: inputController.cancelPendingCastTarget,
    cancelTargetingOrAttackMove: inputController.cancelTargetingOrAttackMove,
    setInputBlocked: (blocked: boolean) => {
      inputController.setInputBlocked(blocked);
      cameraController.setInputBlocked(blocked);
    },
    previewSpellRange: inputController.previewSpellRange,
    clearSpellRange: inputController.clearSpellRange,
    previewItemRange: inputController.previewItemRange,
    clearItemRange: inputController.clearItemRange,
    getMapData: () => mapData,
    subscribeMinimapFrame: (listener) => {
      minimapListeners.add(listener);
      return () => {
        minimapListeners.delete(listener);
      };
    },
    panCameraTo: (worldX, worldZ) => cameraController.panToXZ(worldX, worldZ),
    setMinimapCameraPeek: (pos) => cameraController.setMinimapPeek(pos),
    setMinimapDragging: (active) => cameraController.setMinimapDragging(active),
    issueMinimapMove: inputController.issueMinimapMove,
    applyGraphicsSettings: async (next: GraphicsSettings) => {
      if (isDisposed || scene.isDisposed) return;
      const applyVersion = ++graphicsApplyVersion;
      if (pendingRefreezeObserver) {
        scene.onAfterRenderObservable.remove(pendingRefreezeObserver);
        pendingRefreezeObserver = null;
      }
      setMaterialsFrozen(staticMapMaterials, false);
      unitModelLoader.setMaterialsFrozen(false);
      const effectsOn = next.effects === 'on';
      bushRustleController.setEnabled(effectsOn);
      creekWaterController.setEnabled(effectsOn);
      meteorRadiation?.setEnabled(effectsOn);
      vfxParticlePool.setEffectsEnabled(effectsOn);
      projectileRenderer.setEffectsEnabled(effectsOn);
      spellVfxRenderer.setEffectsEnabled(effectsOn);
      renderRes.applyGraphicsSettings?.(next);
      fowRenderer?.setSurfaceQuality(next.surface);
      syncAntiAliasing(next.antiAliasing);
      for (const mat of renderRes.mapMaterials) {
        mat.markDirty(true);
      }
      scene.resetCachedMaterial();
      await prewarmSceneShaders(scene, bushMeshes, undefined, unitModelLoader.getPrewarmMeshes());
      if (isDisposed || scene.isDisposed || applyVersion !== graphicsApplyVersion) return;
      pendingRefreezeObserver = scene.onAfterRenderObservable.addOnce(() => {
        pendingRefreezeObserver = null;
        if (isDisposed || scene.isDisposed || applyVersion !== graphicsApplyVersion) return;
        setMaterialsFrozen(staticMapMaterials, true);
        unitModelLoader.setMaterialsFrozen(true);
      });
    },
    triggerNexusExplosion: (
      position: { x: number; y?: number; yVisual?: number; z: number },
      nexusTeam: 'blue' | 'red'
    ) => {
      const posX = position.x;
      const posY = position.y ?? position.yVisual ?? 0;
      const posZ = position.z;

      cameraController.focusTarget({ x: posX, y: posY, z: posZ }, true);
      cameraController.triggerShake(1.6, 1.2);

      const nexusObjId = nexusTeam === 'blue' ? 'blue_nexus' : 'red_nexus';
      const meshes = objectiveMeshes.get(nexusObjId);
      if (meshes) {
        for (const m of meshes) {
          m.setEnabled(false);
        }
      }

      new NexusExplosionEffect(scene, new Vector3(posX, posY, posZ), nexusTeam);
    },
  };
}
