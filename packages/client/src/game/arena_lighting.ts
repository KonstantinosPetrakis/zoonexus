import {
  AbstractMesh,
  BaseTexture,
  BoundingBox,
  Color3,
  DirectionalLight,
  HemisphericLight,
  InstancedMesh,
  Light,
  Material,
  Mesh,
  PBRMaterial,
  PointLight,
  RenderTargetTexture,
  Scene,
  ShadowGenerator,
  SpotLight,
  StandardMaterial,
  TargetCamera,
  Vector3,
} from '@babylonjs/core';
import type { MapDefinition } from '@zoonexus/shared';
import { GraphicsSettings, SurfaceSetting } from './graphics_settings';

export interface LightingControls {
  updateActorShadows: (meshes: readonly AbstractMesh[], extraSigA?: number, extraSigB?: number) => void;
  applyGraphics: (settings: GraphicsSettings) => void;
}

export interface ArenaLightingOptions {
  map?: MapDefinition;
  objectiveMeshes?: ReadonlyMap<string, Mesh[]>;
}

const OBJECTIVE_LIGHT_SLOTS = 2;

const TEAM_OBJECTIVE_COLORS = {
  blue: new Color3(0.24, 0.78, 1.0),
  red: new Color3(1.0, 0.3, 0.56),
} as const;

const OBJECTIVE_LIGHT_PROFILE = {
  nexus: { heightOffset: 6.4, intensity: 115, range: 22 },
  turret: { heightOffset: 6.2, intensity: 85, range: 17 },
  inhibitor: { heightOffset: 3.8, intensity: 52, range: 14 },
} as const;

interface PbrSurfaceDefaults {
  bumpTexture: BaseTexture | null;
  metallicTexture: BaseTexture | null;
  ambientTexture: BaseTexture | null;
  metallic: number | null;
  enableSpecularAntiAliasing: boolean;
  useRadianceOcclusion: boolean;
  useHorizonOcclusion: boolean;
  useEnergyConservation: boolean;
  useSmithVisibilityHeightCorrelated: boolean;
}

interface ExtractedFixture {
  name: string;
  origin: Vector3;
  direction: Vector3;
  color: Color3;
  intensity: number;
  range: number;
  angle: number;
  innerAngle: number;
}

interface ObjectiveFixture {
  id: string;
  origin: Vector3;
  color: Color3;
  intensity: number;
  range: number;
  meshes: readonly AbstractMesh[];
}

function isObjectiveLandmark(type: string): type is keyof typeof OBJECTIVE_LIGHT_PROFILE {
  return type === 'nexus' || type === 'turret' || type === 'inhibitor';
}

function buildObjectiveFixtures(
  map: MapDefinition | undefined,
  objectiveMeshes: ReadonlyMap<string, Mesh[]> | undefined
): ObjectiveFixture[] {
  if (!map) return [];
  const fixtures: ObjectiveFixture[] = [];
  for (const lm of map.landmarks) {
    if (lm.destroyed) continue;
    if (lm.team !== 'blue' && lm.team !== 'red') continue;
    if (!isObjectiveLandmark(lm.type)) continue;

    const meshes = objectiveMeshes?.get(lm.id) ?? [];
    let baseY = 0;
    if (meshes.length > 0) {
      baseY = Math.min(
        ...meshes.map((mesh) => {
          mesh.computeWorldMatrix(true);
          return mesh.getBoundingInfo().boundingBox.minimumWorld.y;
        })
      );
    }

    const profile = OBJECTIVE_LIGHT_PROFILE[lm.type];
    fixtures.push({
      id: lm.id,
      origin: new Vector3(lm.position.x, baseY + profile.heightOffset, lm.position.z),
      color: TEAM_OBJECTIVE_COLORS[lm.team],
      intensity: profile.intensity,
      range: profile.range,
      meshes,
    });
  }
  return fixtures;
}

function isObjectiveFixtureAlive(fixture: ObjectiveFixture): boolean {
  return fixture.meshes.length === 0 || fixture.meshes.some((mesh) => mesh.isEnabled());
}

export function isObjectiveMeshName(name: string): boolean {
  return (
    !name.startsWith('decor_') &&
    ['turret', 'tower', 'inhibitor', 'nexus'].some((part) => name.includes(part))
  );
}

function createShadowMap(light: DirectionalLight | SpotLight, size: number, normalBias: number): RenderTargetTexture {
  const generator = new ShadowGenerator(size, light);
  generator.usePercentageCloserFiltering = true;
  generator.filteringQuality = ShadowGenerator.QUALITY_LOW;
  generator.bias = 0.00035;
  generator.normalBias = normalBias;
  const map = generator.getShadowMap()!;
  map.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
  return map;
}

function snapshotPbrDefaults(scene: Scene) {
  const originalEnvTexture = scene.environmentTexture;
  const originalTexAniso = new Map<BaseTexture, number>();
  for (const tex of scene.textures) {
    originalTexAniso.set(tex, tex.anisotropicFilteringLevel);
  }

  const maxLights = 8;
  scene.onNewMaterialAddedObservable.add((material) => {
    if (material instanceof PBRMaterial || material instanceof StandardMaterial) {
      material.maxSimultaneousLights = maxLights;
    }
  });

  const originalPbrDefaults = new Map<PBRMaterial, PbrSurfaceDefaults>();
  for (const material of scene.materials) {
    if (material instanceof PBRMaterial || material instanceof StandardMaterial) {
      material.maxSimultaneousLights = maxLights;
    }
    if (!(material instanceof PBRMaterial)) continue;

    const n = material.name;
    if (n.startsWith('Mat_') && n !== 'Mat_PropAtlas_DS' && n !== 'Mat_CropCircle') {
      material.backFaceCulling = true;
    }
    if (material.backFaceCulling) material.twoSidedLighting = false;
    material.clearCoat.isEnabled = false;
    material.sheen.isEnabled = false;
    material.anisotropy.isEnabled = false;
    material.subSurface.isRefractionEnabled = false;
    material.subSurface.isTranslucencyEnabled = false;

    originalPbrDefaults.set(material, {
      bumpTexture: material.bumpTexture,
      metallicTexture: material.metallicTexture,
      ambientTexture: material.ambientTexture,
      metallic: material.metallic,
      enableSpecularAntiAliasing: material.enableSpecularAntiAliasing,
      useRadianceOcclusion: material.useRadianceOcclusion,
      useHorizonOcclusion: material.useHorizonOcclusion,
      useEnergyConservation: material.brdf.useEnergyConservation,
      useSmithVisibilityHeightCorrelated: material.brdf.useSmithVisibilityHeightCorrelated,
    });
  }

  return { originalEnvTexture, originalTexAniso, originalPbrDefaults };
}

function applySurfaceSetting(
  scene: Scene,
  surface: SurfaceSetting,
  originalEnvTexture: BaseTexture | null,
  originalTexAniso: ReadonlyMap<BaseTexture, number>,
  originalPbrDefaults: ReadonlyMap<PBRMaterial, PbrSurfaceDefaults>
): void {
  const isHigh = surface === 'high';
  const keepBump = surface !== 'low';
  scene.environmentTexture = isHigh ? originalEnvTexture : null;
  for (const tex of scene.textures) {
    const origAniso = originalTexAniso.get(tex) ?? tex.anisotropicFilteringLevel;
    tex.anisotropicFilteringLevel = isHigh ? Math.min(4, origAniso) : 1;
  }

  for (const [material, defaults] of originalPbrDefaults.entries()) {
    material.bumpTexture = keepBump ? defaults.bumpTexture : null;
    material.metallicTexture = isHigh ? defaults.metallicTexture : null;
    material.ambientTexture = isHigh ? defaults.ambientTexture : null;
    material.metallic = !isHigh && defaults.metallicTexture ? 0 : defaults.metallic;
    material.enableSpecularAntiAliasing = isHigh ? defaults.enableSpecularAntiAliasing : false;
    material.useRadianceOcclusion = isHigh ? defaults.useRadianceOcclusion : false;
    material.useHorizonOcclusion = isHigh ? defaults.useHorizonOcclusion : false;
    material.brdf.useEnergyConservation = isHigh ? defaults.useEnergyConservation : false;
    material.brdf.useSmithVisibilityHeightCorrelated = isHigh ? defaults.useSmithVisibilityHeightCorrelated : false;
    material.markAsDirty(Material.TextureDirtyFlag | Material.MiscDirtyFlag | Material.LightDirtyFlag);
  }
  scene.markAllMaterialsAsDirty(Material.TextureDirtyFlag | Material.MiscDirtyFlag);
}

/**
 * Configures moon + cached lantern shadow maps, actor moving-shadow fusion,
 * static mesh world-matrix freezing, and live Shadows/Surface graphics updates.
 */
export function configureArenaLighting(
  scene: Scene,
  lights: Light[],
  mapMeshes: AbstractMesh[],
  animatedMeshes: ReadonlySet<AbstractMesh>,
  initialSettings: GraphicsSettings,
  options: ArenaLightingOptions = {}
): LightingControls | undefined {
  const moon = lights.find(
    (light): light is DirectionalLight => light instanceof DirectionalLight && light.name === 'HV_Moon'
  );
  if (!moon) return;

  const fill = scene.getLightByName('light');
  if (fill instanceof HemisphericLight) {
    fill.intensity = 0.35;
    fill.diffuse.set(0.72, 0.82, 1.0);
    fill.groundColor.set(0.18, 0.22, 0.31);
  }

  const receivers = mapMeshes.filter((mesh) => mesh.isVisible && mesh.getTotalVertices() > 0 && mesh.material);
  for (const mesh of receivers) {
    mesh.receiveShadows = true;
    mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_STANDARD;
    mesh.computeWorldMatrix(true);
    if (!animatedMeshes.has(mesh) && !mesh.skeleton && !isObjectiveMeshName(mesh.name.toLowerCase())) {
      mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
      mesh.freezeWorldMatrix();
      mesh.doNotSyncBoundingInfo = true;
    }
  }

  const casters = receivers.filter((mesh) => {
    const name = mesh.name.toLowerCase();
    const box = mesh.getBoundingInfo().boundingBox;
    return (
      !animatedMeshes.has(mesh) &&
      !mesh.skeleton &&
      !name.startsWith('bush_') &&
      !name.startsWith('floor1_') &&
      !name.startsWith('ground_') &&
      !name.startsWith('border_orchardbackdrop') &&
      box.maximumWorld.y - box.minimumWorld.y > 0.24 &&
      !mesh.material?.needAlphaBlendingForMesh(mesh)
    );
  });

  interface CasterEntry {
    mesh: AbstractMesh;
    name: string;
    minX: number;
    minY: number;
    minZ: number;
    maxX: number;
    maxY: number;
    maxZ: number;
    stamp: number;
  }

  const CASTER_CELL_SIZE = 16;
  const casterGrid = new Map<number, CasterEntry[]>();
  const cellKey = (cx: number, cz: number) => (cx + 512) * 1024 + (cz + 512);
  for (let i = 0; i < casters.length; i++) {
    const mesh = casters[i]!;
    const { minimumWorld: min, maximumWorld: max } = mesh.getBoundingInfo().boundingBox;
    const entry: CasterEntry = {
      mesh,
      name: mesh.name,
      minX: min.x,
      minY: min.y,
      minZ: min.z,
      maxX: max.x,
      maxY: max.y,
      maxZ: max.z,
      stamp: 0,
    };
    const minCx = Math.floor(min.x / CASTER_CELL_SIZE);
    const maxCx = Math.floor(max.x / CASTER_CELL_SIZE);
    const minCz = Math.floor(min.z / CASTER_CELL_SIZE);
    const maxCz = Math.floor(max.z / CASTER_CELL_SIZE);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = cellKey(cx, cz);
        let bucket = casterGrid.get(key);
        if (!bucket) {
          bucket = [];
          casterGrid.set(key, bucket);
        }
        bucket.push(entry);
      }
    }
  }

  let casterQueryStamp = 0;
  const fillNearbyCasters = (
    out: AbstractMesh[],
    center: Vector3,
    radius: number,
    omitPrefix = ''
  ): AbstractMesh[] => {
    out.length = 0;
    const radiusSquared = radius * radius;
    const cx = center.x;
    const cy = center.y;
    const cz = center.z;
    const minCx = Math.floor((cx - radius) / CASTER_CELL_SIZE);
    const maxCx = Math.floor((cx + radius) / CASTER_CELL_SIZE);
    const minCz = Math.floor((cz - radius) / CASTER_CELL_SIZE);
    const maxCz = Math.floor((cz + radius) / CASTER_CELL_SIZE);
    casterQueryStamp += 1;
    for (let gx = minCx; gx <= maxCx; gx++) {
      for (let gz = minCz; gz <= maxCz; gz++) {
        const bucket = casterGrid.get(cellKey(gx, gz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const entry = bucket[i]!;
          if (entry.stamp === casterQueryStamp) continue;
          entry.stamp = casterQueryStamp;
          if (omitPrefix && entry.name.startsWith(omitPrefix)) continue;
          const dx = entry.minX > cx ? entry.minX - cx : cx > entry.maxX ? cx - entry.maxX : 0;
          const dy = entry.minY > cy ? entry.minY - cy : cy > entry.maxY ? cy - entry.maxY : 0;
          const dz = entry.minZ > cz ? entry.minZ - cz : cz > entry.maxZ ? cz - entry.maxZ : 0;
          if (dx * dx + dy * dy + dz * dz <= radiusSquared) {
            out.push(entry.mesh);
          }
        }
      }
    }
    return out;
  };

  const fixtures: ExtractedFixture[] = lights
    .filter((light) => light instanceof SpotLight || light instanceof PointLight)
    .map((light) => {
      light.computeTransformedInformation();
      const spot = light instanceof SpotLight;
      const fixture: ExtractedFixture = {
        name: light.name,
        origin: light.getAbsolutePosition().clone(),
        direction: spot ? light.getShadowDirection().normalizeToNew() : Vector3.Down(),
        color: light.diffuse.clone(),
        intensity: light.intensity,
        range: light.range,
        angle: spot ? light.angle : Math.PI * 0.85,
        innerAngle: spot ? light.innerAngle : Math.PI * 0.35,
      };
      light.dispose();
      return fixture;
    });

  // Keep the number and type of active lantern slots fixed while panning so moving
  // slots updates uniforms without recompiling shaders. Moon + actorMoon provide crisp
  // static and dynamic PCF shadows; lanterns stay shadowless warm pools to avoid 3x
  // per-pixel PCF shadow evaluations and register pressure on integrated GPUs.
  const slots = fixtures.slice(0, 2).map((_, index) => {
    const light = new SpotLight(
      `Harvest Valley lantern slot ${index + 1}`,
      Vector3.Zero(),
      Vector3.Down(),
      1.7,
      1,
      scene
    );
    light.falloffType = Light.FALLOFF_GLTF;
    light.shadowEnabled = false;
    return {
      light,
      fixture: undefined as ExtractedFixture | undefined,
    };
  });

  const objectiveFixtures = buildObjectiveFixtures(options.map, options.objectiveMeshes);
  const objectiveSlots =
    objectiveFixtures.length > 0
      ? Array.from({ length: Math.min(OBJECTIVE_LIGHT_SLOTS, objectiveFixtures.length) }, (_, index) => {
          const light = new PointLight(`Harvest Valley objective slot ${index + 1}`, Vector3.Zero(), scene);
          light.falloffType = Light.FALLOFF_GLTF;
          light.shadowEnabled = false;
          light.intensity = 0;
          return light;
        })
      : [];

  // Light assignment is per draw. A source and its hardware instances share a
  // draw, so keep lights on any mesh placement that can enter a fixture's range.
  const sourceOf = (mesh: AbstractMesh) => (mesh instanceof InstancedMesh ? mesh.sourceMesh : mesh);
  const excludeOutsideRanges = (
    targetLights: readonly Light[],
    ranges: ReadonlyArray<{ origin: Vector3; range: number }>,
    extraPredicate?: (mesh: AbstractMesh) => boolean
  ) => {
    if (targetLights.length === 0) return;
    const included = new Set<AbstractMesh>();
    for (const mesh of receivers) {
      if (mesh.name === 'Border_OrchardBackdrop') continue;
      const bounds = mesh.getBoundingInfo().boundingBox;
      if (
        extraPredicate?.(mesh) ||
        ranges.some(({ origin, range }) =>
          BoundingBox.IntersectsSphere(bounds.minimumWorld, bounds.maximumWorld, origin, range)
        )
      ) {
        included.add(sourceOf(mesh));
      }
    }
    const excluded = receivers.filter((mesh) => !included.has(sourceOf(mesh)));
    for (const light of targetLights) {
      light.excludedMeshes = excluded;
    }
  };
  excludeOutsideRanges(
    slots.map((slot) => slot.light),
    fixtures,
    (mesh) => animatedMeshes.has(mesh) || Boolean(mesh.skeleton) || mesh.name.startsWith('Bush_')
  );
  excludeOutsideRanges(objectiveSlots, objectiveFixtures);

  moon.computeTransformedInformation();
  const moonDirection = moon.getShadowDirection().normalizeToNew();
  const intoMoonParent = moon.parent?.getWorldMatrix().clone().invert();
  moon.shadowFrustumSize = 96;
  moon.shadowMinZ = 5;
  moon.shadowMaxZ = 165;
  const moonMap = createShadowMap(moon, 1536, 0.065);
  const moonRenderList: AbstractMesh[] = [];
  // Keep moonMap.renderList stable (matching actorMap) so panning 18m never triggers
  // Babylon's _renderListHasChanged -> _markSubMeshesAsLightDirty across the scene.
  moonMap.renderList = casters.length ? casters.slice(0, 1) : mapMeshes.slice(0, 1);
  moonMap.getCustomRenderList = () => moonRenderList;

  // Moving units and prop joints get a small live pass. Keep the larger
  // scenery pass cached so unit movement does not redraw the entire arena.
  const baseMoonIntensity = moon.intensity;
  const actorMoon = new DirectionalLight('Harvest Valley moving shadows', moonDirection, scene);
  actorMoon.diffuse.copyFrom(moon.diffuse);
  actorMoon.intensity = baseMoonIntensity * 0.43;
  moon.intensity = baseMoonIntensity * 0.57;
  actorMoon.shadowFrustumSize = 70;
  actorMoon.shadowMinZ = moon.shadowMinZ;
  actorMoon.shadowMaxZ = moon.shadowMaxZ;
  actorMoon.excludedMeshes = receivers.filter((mesh) => {
    const n = mesh.name;
    return (
      n === 'Border_OrchardBackdrop' ||
      n.startsWith('Decor_Chunk_') ||
      n.startsWith('Bush_Fitted_') ||
      n.startsWith('Wall_')
    );
  });
  const actorMap = createShadowMap(actorMoon, 512, 0.025);

  const movingProps = receivers.filter((mesh) => {
    if (!(animatedMeshes.has(mesh) || mesh.skeleton) || mesh.material?.needAlphaBlendingForMesh(mesh)) return false;
    const box = mesh.getBoundingInfo().boundingBox;
    return box.maximumWorld.y - box.minimumWorld.y > 0.85;
  });
  const actorCasters: AbstractMesh[] = [];
  // Babylon enables receiver shaders only for nonempty render lists. Keep
  // that list stable and supply the actual, culled casters separately.
  actorMap.renderList = movingProps.length ? movingProps : mapMeshes.slice(0, 1);
  actorMap.getCustomRenderList = () => actorCasters;

  const moonCenter = new Vector3();
  let hasMoonCenter = false;
  const previousFocus = new Vector3();
  let hasPreviousFocus = false;
  let objectiveDirty = objectiveSlots.length > 0;
  let moonDirty = false;
  let staticShadowRefreshedThisFrame = false;

  const scratchMoonPos = new Vector3();
  const scratchMoonLocalPos = new Vector3();
  const closestFixtures: ExtractedFixture[] = [];
  const closestFixtureDists: number[] = [];
  const incomingFixtures: ExtractedFixture[] = [];
  const closestObjectives: ObjectiveFixture[] = [];
  const closestObjDists: number[] = [];

  const applyLanternSlot = (slot: (typeof slots)[number], fixture: ExtractedFixture) => {
    const { light } = slot;
    slot.fixture = fixture;
    light.position.copyFrom(fixture.origin);
    light.direction.copyFrom(fixture.direction);
    light.diffuse.copyFrom(fixture.color);
    light.specular.copyFrom(fixture.color).scaleInPlace(0.35);
    light.intensity = fixture.intensity * 0.7;
    light.range = fixture.range;
    light.angle = fixture.angle;
    light.innerAngle = fixture.innerAngle;
  };

  const selectClosestFixtures = (focus: Vector3, count: number) => {
    closestFixtures.length = 0;
    closestFixtureDists.length = 0;
    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i]!;
      const dSq = Vector3.DistanceSquared(f.origin, focus);
      let insertAt = closestFixtures.length;
      if (insertAt === count && dSq >= closestFixtureDists[count - 1]!) continue;
      if (insertAt === count) insertAt = count - 1;
      while (insertAt > 0 && dSq < closestFixtureDists[insertAt - 1]!) {
        closestFixtures[insertAt] = closestFixtures[insertAt - 1]!;
        closestFixtureDists[insertAt] = closestFixtureDists[insertAt - 1]!;
        insertAt--;
      }
      closestFixtures[insertAt] = f;
      closestFixtureDists[insertAt] = dSq;
    }
  };

  const selectClosestAliveObjectives = (focus: Vector3, count: number) => {
    closestObjectives.length = 0;
    closestObjDists.length = 0;
    for (let i = 0; i < objectiveFixtures.length; i++) {
      const f = objectiveFixtures[i]!;
      if (!isObjectiveFixtureAlive(f)) continue;
      const dSq = Vector3.DistanceSquared(f.origin, focus);
      let insertAt = closestObjectives.length;
      if (insertAt === count && dSq >= closestObjDists[count - 1]!) continue;
      if (insertAt === count) insertAt = count - 1;
      while (insertAt > 0 && dSq < closestObjDists[insertAt - 1]!) {
        closestObjectives[insertAt] = closestObjectives[insertAt - 1]!;
        closestObjDists[insertAt] = closestObjDists[insertAt - 1]!;
        insertAt--;
      }
      closestObjectives[insertAt] = f;
      closestObjDists[insertAt] = dSq;
    }
  };

  const updateShadows = () => {
    staticShadowRefreshedThisFrame = false;
    const camera = scene.activeCamera;
    const focus = camera instanceof TargetCamera ? camera.getTarget() : camera?.position ?? Vector3.ZeroReadOnly;
    if (!hasMoonCenter || Vector3.DistanceSquared(moonCenter, focus) > 324) {
      hasMoonCenter = true;
      moonCenter.copyFrom(focus);
      scratchMoonPos.set(
        moonCenter.x - moonDirection.x * 90,
        moonCenter.y - moonDirection.y * 90,
        moonCenter.z - moonDirection.z * 90
      );
      if (intoMoonParent) {
        Vector3.TransformCoordinatesToRef(scratchMoonPos, intoMoonParent, scratchMoonLocalPos);
        moon.position.copyFrom(scratchMoonLocalPos);
      } else {
        moon.position.copyFrom(scratchMoonPos);
      }
      actorMoon.position.copyFrom(scratchMoonPos);
      fillNearbyCasters(moonRenderList, moonCenter, 78);
      if (moon.shadowEnabled) {
        moonDirty = true;
      }
    }

    if (moonDirty && moon.shadowEnabled) {
      moonDirty = false;
      moonMap.resetRefreshCounter();
      staticShadowRefreshedThisFrame = true;
    }

    const movedFocus = !hasPreviousFocus || Vector3.DistanceSquared(previousFocus, focus) >= 64;
    if (movedFocus) {
      hasPreviousFocus = true;
      previousFocus.copyFrom(focus);
      if (slots.length > 0) {
        selectClosestFixtures(focus, slots.length);
        incomingFixtures.length = 0;
        for (let i = 0; i < closestFixtures.length; i++) {
          const candidate = closestFixtures[i]!;
          let assigned = false;
          for (let s = 0; s < slots.length; s++) {
            if (slots[s]!.fixture === candidate) {
              assigned = true;
              break;
            }
          }
          if (!assigned) incomingFixtures.push(candidate);
        }
        let incomingIdx = 0;
        for (let s = 0; s < slots.length && incomingIdx < incomingFixtures.length; s++) {
          const slot = slots[s]!;
          const activeTarget = slot.fixture;
          let stillClosest = false;
          if (activeTarget) {
            for (let i = 0; i < closestFixtures.length; i++) {
              if (closestFixtures[i] === activeTarget) {
                stillClosest = true;
                break;
              }
            }
          }
          if (stillClosest) continue;
          applyLanternSlot(slot, incomingFixtures[incomingIdx++]!);
        }
      }
    }

    if ((movedFocus || objectiveDirty) && objectiveSlots.length > 0) {
      objectiveDirty = false;
      selectClosestAliveObjectives(focus, objectiveSlots.length);
      for (let i = 0; i < objectiveSlots.length; i++) {
        const light = objectiveSlots[i]!;
        const fixture = closestObjectives[i];
        if (!fixture) {
          light.intensity = 0;
          continue;
        }
        light.position.copyFrom(fixture.origin);
        light.diffuse.copyFrom(fixture.color);
        light.specular.copyFrom(fixture.color).scaleInPlace(0.35);
        light.intensity = fixture.intensity;
        light.range = fixture.range;
      }
    }
  };
  updateShadows();
  scene.onBeforeRenderObservable.add(updateShadows);

  for (const fixture of objectiveFixtures) {
    for (const mesh of fixture.meshes) {
      mesh.onEnabledStateChangedObservable.add(() => {
        objectiveDirty = true;
      });
    }
  }

  for (const mesh of casters) {
    if (!isObjectiveMeshName(mesh.name.toLowerCase())) continue;
    mesh.onEnabledStateChangedObservable.add(() => {
      if (moon.shadowEnabled) moonDirty = true;
    });
  }

  const { originalEnvTexture, originalTexAniso, originalPbrDefaults } = snapshotPbrDefaults(scene);
  let activeShadowMode = initialSettings.shadows;
  let lastActorRefreshMs = 0;
  let lastPropRefreshMs = 0;
  let hasActorSignature = false;
  let lastActorCount = -1;
  let lastMovedSum = 0;
  let lastExtraSigA = 0;
  let lastExtraSigB = 0;

  const applyGraphics = (settings: GraphicsSettings) => {
    const shadowsEnabled = settings.shadows !== 'off';
    const actorShadowsEnabled = settings.shadows === 'high';
    const shadowModeChanged = settings.shadows !== activeShadowMode;
    scene.shadowsEnabled = shadowsEnabled;
    moon.shadowEnabled = shadowsEnabled;
    moon.intensity = actorShadowsEnabled ? baseMoonIntensity * 0.57 : baseMoonIntensity;
    actorMoon.setEnabled(actorShadowsEnabled);
    if (shadowsEnabled && activeShadowMode === 'off') {
      moonDirty = true;
    }
    if (actorShadowsEnabled) {
      hasActorSignature = false;
      lastActorRefreshMs = 0;
      lastPropRefreshMs = 0;
      actorMap.resetRefreshCounter();
    } else {
      actorCasters.length = 0;
      hasActorSignature = false;
    }
    activeShadowMode = settings.shadows;

    applySurfaceSetting(scene, settings.surface, originalEnvTexture, originalTexAniso, originalPbrDefaults);
    if (shadowModeChanged) {
      scene.markAllMaterialsAsDirty(Material.LightDirtyFlag);
    }
  };

  applyGraphics(initialSettings);

  const updateActorShadows = (actors: readonly AbstractMesh[], extraSigA = 0, extraSigB = 0) => {
    if (activeShadowMode !== 'high') return;
    const focus = moonCenter;
    actorCasters.length = 0;
    let movedSum = 0;
    for (let i = 0; i < actors.length; i++) {
      const mesh = actors[i]!;
      if (!mesh.isEnabled() || !mesh.isVisible || mesh.visibility <= 0.1) continue;
      actorCasters.push(mesh);
      const wm = mesh.getWorldMatrix().m;
      movedSum = (movedSum + Math.round((wm[12]! + wm[14]!) * 16)) | 0;
    }
    for (let i = 0; i < movingProps.length; i++) {
      const mesh = movingProps[i]!;
      if (
        mesh.isEnabled() &&
        mesh.isVisible &&
        mesh.visibility > 0.1 &&
        Vector3.DistanceSquared(mesh.getAbsolutePosition(), focus) < 48 * 48
      ) {
        actorCasters.push(mesh);
      }
    }
    if (actorCasters.length === 0) return;
    // Defer actor shadow redraw by 1 frame when a static shadow map already rendered this frame.
    if (staticShadowRefreshedThisFrame && hasActorSignature) return;
    const nowMs = performance.now();
    // Cap live shadow map redraws to ~30Hz (matching server tick rate) regardless of render FPS
    if (hasActorSignature && nowMs - lastActorRefreshMs < 33) return;
    const sigChanged =
      !hasActorSignature ||
      actorCasters.length !== lastActorCount ||
      movedSum !== lastMovedSum ||
      extraSigA !== lastExtraSigA ||
      extraSigB !== lastExtraSigB;
    const propDue = movingProps.length > 0 && nowMs - lastPropRefreshMs >= 100;
    if (sigChanged || propDue) {
      hasActorSignature = true;
      lastActorCount = actorCasters.length;
      lastMovedSum = movedSum;
      lastExtraSigA = extraSigA;
      lastExtraSigB = extraSigB;
      lastActorRefreshMs = nowMs;
      if (propDue) lastPropRefreshMs = nowMs;
      actorMap.resetRefreshCounter();
    }
  };

  return { updateActorShadows, applyGraphics };
}
