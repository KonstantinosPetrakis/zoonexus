import '@babylonjs/loaders/glTF';
import {
  AssetContainer,
  Color3,
  Constants,
  InstancedMesh,
  Material,
  Mesh,
  MeshBuilder,
  MultiMaterial,
  PBRMaterial,
  Scene,
  SceneLoader,
  StandardMaterial,
  Texture,
  TransformNode,
} from '@babylonjs/core';
import {
  bakeAlbedoAndOrmLutIntoMesh,
  configureUnitLighting,
  createOrmLutPbrMaterial,
  ensureMeshIndexed,
  hasMaterialEmissive,
  isUntexturedOpaquePbr,
  weldAndIndexMesh,
} from '../animation/orm_lut';
import { splitAssetPath } from '../animation/team_material_utils';
import { ProjectileModelSpec } from './projectile_model_registry';
import { VfxMeshPool } from './vfx_mesh_pool';
import { VFX_TEXTURE_MANIFEST, VfxTextureId } from './vfx_presets';
import { seedPrewarmVfxMaterials } from './vfx_prewarm_materials';
import { VfxRibbonTrail } from './vfx_ribbon_trail';
import { ensureVfxShadersRegistered, VfxShaderMaterialPool } from './vfx_shaders';

export interface InstantiatedProjectileModel {
  rootNode: TransformNode;
  setEmpowered: (empowered: boolean) => void;
  dispose: () => void;
}

interface CachedProjectileContainer {
  container: AssetContainer | null;
  /** Compacted single-mesh hardware-instanced templates keyed by team ('blue'|'red'|'neutral'). */
  instancedTemplates?: Map<string, Mesh>;
  instancedMaterials?: Material[];
  instancedPool?: Map<string, InstancedMesh[]>;
  coreMaterialName?: string;
  baseCoreMat: Material | null;
  empoweredCoreMat: Material | null;
  teamMaterialName?: string;
  blueTeamMats: Map<number, Material>;
  redTeamMats: Map<number, Material>;
  pool: Map<string, PooledProjectileEntry[]>;
}

interface PooledProjectileEntry {
  rootNode: TransformNode;
  defaultScale: number;
  setEmpowered: (empowered: boolean) => void;
}

const PROJ_BLUE_TINT_HEX = '#38bdf8';
const PROJ_RED_TINT_HEX = '#f472b6';
const TEXTURE_READY_TIMEOUT_MS = 2000;
const MAT_COMPILE_TIMEOUT_MS = 2000;

function createTeamTintedProjectileMaterial(
  baseMat: Material,
  team: 'blue' | 'red',
  name: string
): Material {
  const srgb = Color3.FromHexString(team === 'red' ? PROJ_RED_TINT_HEX : PROJ_BLUE_TINT_HEX);
  const linear = srgb.toLinearSpace();
  const cloned = baseMat.clone(name) ?? baseMat;
  if (cloned instanceof PBRMaterial) {
    cloned.albedoColor = linear.clone();
    const peak = Math.max(cloned.emissiveColor.r, cloned.emissiveColor.g, cloned.emissiveColor.b);
    const targetPeak = Math.max(linear.r, linear.g, linear.b, 0.001);
    const intensity = peak > 0.001 ? peak : 0.35;
    const scale = intensity / targetPeak;
    cloned.emissiveColor = new Color3(linear.r * scale, linear.g * scale, linear.b * scale);
  } else if (cloned instanceof StandardMaterial) {
    cloned.diffuseColor = srgb.clone();
    cloned.emissiveColor = srgb.scale(0.45);
  }
  return cloned;
}

function createEmpoweredMaterialClone(
  baseMat: Material,
  empoweredColor: Color3,
  name: string
): Material {
  const cloned = baseMat.clone(name) ?? baseMat;
  if (cloned instanceof PBRMaterial) {
    cloned.emissiveColor = empoweredColor.clone();
    cloned.emissiveIntensity = Math.max(1.8, (cloned.emissiveIntensity || 1.0) * 2.4);
  } else if (cloned instanceof StandardMaterial) {
    cloned.emissiveColor = empoweredColor.clone();
  }
  return cloned;
}

/**
 * Preloads and caches shared VFX mask textures, projectile GLB AssetContainers,
 * and reusable unlit additive materials so gameplay spell casts avoid shader hitches.
 */
export class VfxAssetCache {
  public readonly meshPool: VfxMeshPool;
  public readonly shaderPool: VfxShaderMaterialPool;
  private readonly textures = new Map<VfxTextureId, Texture>();
  private readonly projectileContainers = new Map<string, CachedProjectileContainer>();
  private readonly loadingProjectiles = new Map<string, Promise<void>>();
  private readonly maskMaterialCache = new Map<string, StandardMaterial>();
  private sharedMaterialsFrozen = false;
  private prewarmedVfx = false;
  private isDisposed = false;

  constructor(private readonly scene: Scene) {
    ensureVfxShadersRegistered();
    this.meshPool = new VfxMeshPool(scene);
    this.shaderPool = new VfxShaderMaterialPool(scene);
  }

  public async preloadAll(
    projectileSpecs: readonly ProjectileModelSpec[],
    abortSignal?: AbortSignal,
    onProgress?: (completed: number, total: number) => void
  ): Promise<void> {
    if (this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) return;
    this.ensureTexturesLoaded();
    const total = projectileSpecs.length;
    let completed = 0;
    onProgress?.(0, total);
    await Promise.all(
      projectileSpecs.map((spec) =>
        this.loadProjectileSpec(spec, abortSignal).finally(() => {
          completed += 1;
          onProgress?.(completed, total);
        })
      )
    );
  }

  public ensureTexturesLoaded(): void {
    if (this.isDisposed || this.scene.isDisposed) return;
    for (const entry of VFX_TEXTURE_MANIFEST) {
      if (this.textures.has(entry.id)) continue;
      const tex = new Texture(entry.path, this.scene, false, true);
      tex.name = entry.id;
      tex.wrapU = entry.tileable ? Texture.WRAP_ADDRESSMODE : Texture.CLAMP_ADDRESSMODE;
      tex.wrapV = entry.tileable ? Texture.WRAP_ADDRESSMODE : Texture.CLAMP_ADDRESSMODE;
      tex.getAlphaFromRGB = true;
      this.textures.set(entry.id, tex);
    }
  }

  public getTexture(id: VfxTextureId): Texture | null {
    if (!this.textures.has(id)) {
      this.ensureTexturesLoaded();
    }
    return this.textures.get(id) ?? null;
  }

  /**
   * Creates an unlit translucent mask material bound to a shared preloaded monochrome VFX texture.
   */
  public createMaskMaterial(
    name: string,
    textureId: VfxTextureId,
    tint: Color3,
    alpha: number,
    additive = true
  ): StandardMaterial {
    const tex = this.getTexture(textureId);
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.needDepthPrePass = false;
    mat.diffuseColor = Color3.Black();
    mat.emissiveColor = tint.clone();
    mat.alpha = alpha;
    mat.alphaMode = additive ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;
    if (tex) {
      mat.emissiveTexture = tex;
      mat.opacityTexture = tex;
    }
    return mat;
  }

  /**
   * Returns a cached static mask material for repeated stationary/tint-shared decals.
   */
  public getSharedMaskMaterial(
    cacheKey: string,
    textureId: VfxTextureId,
    tint: Color3,
    alpha: number,
    additive = true
  ): StandardMaterial {
    const existing = this.maskMaterialCache.get(cacheKey);
    if (existing) return existing;
    const mat = this.createMaskMaterial(`shared_vfx_${cacheKey}`, textureId, tint, alpha, additive);
    this.maskMaterialCache.set(cacheKey, mat);
    return mat;
  }

  /**
   * Returns a shared mask material configured for `mesh.visibility` fading (mat.alpha = 1.0).
   * Remains unfrozen until `freezeSharedMaterials()` so startup shader prewarm can inspect it.
   */
  public getFrozenMaskMaterial(
    textureId: VfxTextureId,
    tint: Color3,
    additive = true
  ): StandardMaterial {
    const r = Math.round(tint.r * 255);
    const g = Math.round(tint.g * 255);
    const b = Math.round(tint.b * 255);
    const key = `fmask:${textureId}:${r}_${g}_${b}:${additive ? 1 : 0}`;
    const existing = this.maskMaterialCache.get(key);
    if (existing) return existing;
    const mat = this.createMaskMaterial(`shared_vfx_${key}`, textureId, tint, 1.0, additive);
    if (this.sharedMaterialsFrozen) {
      mat.freeze();
    }
    this.maskMaterialCache.set(key, mat);
    return mat;
  }

  /**
   * Returns a shared untextured emissive material configured for `mesh.visibility` fading.
   * Remains unfrozen until `freezeSharedMaterials()` so startup shader prewarm can inspect it.
   */
  public getFrozenSolidMaterial(tint: Color3, additive = false): StandardMaterial {
    const r = Math.round(tint.r * 255);
    const g = Math.round(tint.g * 255);
    const b = Math.round(tint.b * 255);
    const key = `fsolid:${r}_${g}_${b}:${additive ? 1 : 0}`;
    const existing = this.maskMaterialCache.get(key);
    if (existing) return existing;

    const mat = new StandardMaterial(`shared_vfx_${key}`, this.scene);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.needDepthPrePass = false;
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = tint.clone();
    mat.alpha = 0.99;
    mat.alphaMode = additive ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;
    if (this.sharedMaterialsFrozen) {
      mat.freeze();
    }
    this.maskMaterialCache.set(key, mat);
    return mat;
  }

  public freezeSharedMaterials(): void {
    if (this.isDisposed || this.scene.isDisposed) return;
    this.sharedMaterialsFrozen = true;
    for (const mat of this.maskMaterialCache.values()) {
      if (!mat.isFrozen) {
        mat.freeze();
      }
    }
    VfxRibbonTrail.freezeBatchMaterial(this.scene);
  }

  public async prewarmVfxAssets(abortSignal?: AbortSignal): Promise<void> {
    if (this.prewarmedVfx || this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) {
      return;
    }
    this.prewarmedVfx = true;
    this.ensureTexturesLoaded();

    const isNullEngine = this.scene.getEngine().name === 'NullEngine';
    if (!isNullEngine) {
      await Promise.all(Array.from(this.textures.values(), (tex) => waitForTextureReady(tex)));
    }
    if (this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) return;

    this.meshPool.prewarm();
    seedPrewarmVfxMaterials(this);

    if (!isNullEngine) {
      const representatives = [
        this.getFrozenMaskMaterial('vfx_shockwave_ring_soft', new Color3(1, 1, 1), true),
        this.getFrozenMaskMaterial('vfx_shockwave_ring_soft', new Color3(1, 1, 1), false),
        this.getFrozenSolidMaterial(new Color3(1, 1, 1), false),
        this.getFrozenSolidMaterial(new Color3(1, 1, 1), true),
      ];
      const probe = MeshBuilder.CreatePlane('__vfx_mat_prewarm_probe', { size: 0.1 }, this.scene);
      probe.isVisible = false;
      probe.isPickable = false;
      try {
        await Promise.all(
          representatives.map((mat) => compileMaterialWithTimeout(mat, probe, MAT_COMPILE_TIMEOUT_MS))
        );
      } finally {
        probe.dispose();
      }
    }
    if (this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) return;

    await this.shaderPool.prewarm(
      this.getTexture('vfx_noise_turbulence_tile'),
      this.getTexture('vfx_noise_streaks_vertical')
    );
    if (this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) return;

    VfxRibbonTrail.prewarmPool(this.scene, this);
  }

  public hasProjectileLoaded(glbPath: string): boolean {
    return this.projectileContainers.has(glbPath);
  }

  public instantiateProjectile(
    spec: ProjectileModelSpec,
    instancePrefix: string,
    isEmpowered: boolean,
    team?: 'blue' | 'red' | 'neutral'
  ): InstantiatedProjectileModel | null {
    const entry = this.projectileContainers.get(spec.glbPath);
    if (!entry || this.isDisposed || this.scene.isDisposed) return null;

    const poolKey = entry.teamMaterialName ? (team ?? 'neutral') : 'neutral';

    // Fast hardware-instanced path for compacted single-mesh projectiles (all minion/monster projectiles!)
    if (entry.instancedTemplates && entry.instancedPool) {
      const template =
        entry.instancedTemplates.get(poolKey) ?? entry.instancedTemplates.get('neutral');
      if (template && !template.isDisposed()) {
        const scale = spec.scaleMultiplier ?? 1.0;
        const instBucket = entry.instancedPool.get(poolKey);
        let inst = instBucket?.pop();
        if (!inst || inst.isDisposed()) {
          inst = template.createInstance(`proj_inst_${instancePrefix}`);
          inst.isPickable = false;
          inst.receiveShadows = false;
          inst.alwaysSelectAsActiveMesh = true;
        } else {
          inst.name = `proj_inst_${instancePrefix}`;
          inst.setEnabled(true);
        }
        inst.scaling.set(scale, scale, scale);
        inst.rotation.set(0, 0, 0);
        const instRef = inst;
        return {
          rootNode: instRef,
          setEmpowered: () => {},
          dispose: () => {
            if (this.isDisposed || this.scene.isDisposed || instRef.isDisposed()) return;
            instRef.parent = null;
            instRef.name = `__vfx_pool_proj_${spec.id}`;
            instRef.setEnabled(false);
            let arr = entry.instancedPool!.get(poolKey);
            if (!arr) {
              arr = [];
              entry.instancedPool!.set(poolKey, arr);
            }
            if (arr.length < 48) {
              arr.push(instRef);
            } else {
              instRef.dispose();
            }
          },
        };
      }
    }

    if (!entry.container) return null;
    const bucket = entry.pool.get(poolKey);
    let pooledEntry = bucket?.pop();
    if (!pooledEntry || pooledEntry.rootNode.isDisposed()) {
      pooledEntry = this.createContainerPoolEntry(entry, spec, poolKey, instancePrefix);
    } else {
      pooledEntry.rootNode.name = `proj_root_${instancePrefix}`;
      pooledEntry.rootNode.setEnabled(true);
    }

    const scale = spec.scaleMultiplier ?? pooledEntry.defaultScale;
    pooledEntry.rootNode.parent = null;
    pooledEntry.rootNode.position.set(0, 0, 0);
    pooledEntry.rootNode.rotationQuaternion = null;
    pooledEntry.rootNode.rotation.set(0, 0, 0);
    pooledEntry.rootNode.scaling.set(scale, scale, scale);
    pooledEntry.setEmpowered(isEmpowered);

    const entryRef = pooledEntry;
    const dispose = (): void => {
      if (this.isDisposed || this.scene.isDisposed || entryRef.rootNode.isDisposed()) return;
      entryRef.rootNode.parent = null;
      entryRef.rootNode.name = `__vfx_pool_proj_${spec.id}`;
      entryRef.rootNode.setEnabled(false);
      let arr = entry.pool.get(poolKey);
      if (!arr) {
        arr = [];
        entry.pool.set(poolKey, arr);
      }
      if (arr.length < 32) {
        arr.push(entryRef);
      } else {
        entryRef.rootNode.dispose(false, false);
      }
    };

    return { rootNode: entryRef.rootNode, setEmpowered: entryRef.setEmpowered, dispose };
  }

  private createContainerPoolEntry(
    entry: CachedProjectileContainer,
    spec: ProjectileModelSpec,
    poolKey: string,
    instancePrefix: string
  ): PooledProjectileEntry {
    const instantiated = entry.container!.instantiateModelsToScene(
      (sourceName) => `${instancePrefix}_${sourceName}`,
      false,
      { doNotInstantiate: true }
    );

    const rootNode = new TransformNode(`proj_root_${instancePrefix}`, this.scene);
    const scale = spec.scaleMultiplier ?? 1.0;
    if (scale !== 1.0) {
      rootNode.scaling.set(scale, scale, scale);
    }

    const coreMeshes: Mesh[] = [];
    const applyTeamMat = (mesh: Mesh): void => {
      if (!entry.teamMaterialName || !mesh.material || mesh.material.name !== entry.teamMaterialName) {
        return;
      }
      const target =
        poolKey === 'red'
          ? entry.redTeamMats.get(mesh.material.uniqueId)
          : poolKey === 'blue'
            ? entry.blueTeamMats.get(mesh.material.uniqueId)
            : undefined;
      if (target) {
        mesh.material = target;
      }
    };

    for (const node of instantiated.rootNodes) {
      node.parent = rootNode;
      if (node instanceof Mesh && node.getTotalVertices() > 0) {
        node.isPickable = false;
        node.receiveShadows = false;
        node.alwaysSelectAsActiveMesh = true;
        applyTeamMat(node);
        if (entry.coreMaterialName && node.material?.name === entry.coreMaterialName) {
          coreMeshes.push(node);
        }
      }
      for (const child of node.getChildMeshes(false)) {
        if (child instanceof Mesh && child.getTotalVertices() > 0) {
          child.isPickable = false;
          child.receiveShadows = false;
          child.alwaysSelectAsActiveMesh = true;
          applyTeamMat(child);
          if (entry.coreMaterialName && child.material?.name === entry.coreMaterialName) {
            coreMeshes.push(child);
          }
        }
      }
    }

    const setEmpowered = (empowered: boolean): void => {
      if (coreMeshes.length === 0) return;
      const targetMat = empowered
        ? (entry.empoweredCoreMat ?? entry.baseCoreMat)
        : entry.baseCoreMat;
      if (!targetMat) return;
      for (const m of coreMeshes) {
        m.material = targetMat;
      }
    };

    for (const group of instantiated.animationGroups) {
      group.stop();
      group.dispose();
    }
    for (const skeleton of instantiated.skeletons) {
      skeleton.dispose();
    }

    return { rootNode, defaultScale: scale, setEmpowered };
  }

  private async loadProjectileSpec(
    spec: ProjectileModelSpec,
    abortSignal?: AbortSignal
  ): Promise<void> {
    if (this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) return;
    if (this.projectileContainers.has(spec.glbPath)) return;
    const pending = this.loadingProjectiles.get(spec.glbPath);
    if (pending) return pending;

    const loadPromise = (async () => {
      try {
        const { rootUrl, fileName } = splitAssetPath(spec.glbPath);
        const container = await SceneLoader.LoadAssetContainerAsync(rootUrl, fileName, this.scene);
        if (this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) {
          container.dispose();
          return;
        }

        // Compact untextured non-empowered rigid projectiles (all minion/monster projectiles) into
        // a single hardware-instanced mesh per team (1 draw call for all in-flight projectiles!).
        const compacted = await this.tryBuildInstancedProjectileTemplates(container, spec);
        if (compacted) {
          container.dispose();
          if (this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) {
            for (const m of compacted.templates.values()) m.dispose(false, false);
            for (const mat of compacted.materials) mat.dispose(true, false);
            return;
          }
          const instancedPool = new Map<string, InstancedMesh[]>();
          for (const [poolKey, template] of compacted.templates) {
            const arr: InstancedMesh[] = [];
            for (let i = 0; i < 6; i++) {
              const inst = template.createInstance(`__vfx_pool_proj_${spec.id}`);
              inst.isPickable = false;
              inst.receiveShadows = false;
              inst.alwaysSelectAsActiveMesh = true;
              inst.setEnabled(false);
              arr.push(inst);
            }
            instancedPool.set(poolKey, arr);
          }
          this.projectileContainers.set(spec.glbPath, {
            container: null,
            instancedTemplates: compacted.templates,
            instancedMaterials: compacted.materials,
            instancedPool,
            baseCoreMat: null,
            empoweredCoreMat: null,
            blueTeamMats: new Map(),
            redTeamMats: new Map(),
            pool: new Map(),
          });
          return;
        }

        let baseCoreMat: Material | null = null;
        let empoweredCoreMat: Material | null = null;
        if (spec.coreMaterialName) {
          baseCoreMat = container.materials.find((m) => m.name === spec.coreMaterialName) ?? null;
          if (baseCoreMat && spec.empoweredCoreColor) {
            empoweredCoreMat = createEmpoweredMaterialClone(
              baseCoreMat,
              spec.empoweredCoreColor,
              `${spec.id}_empowered_core`
            );
            this.scene.removeMaterial(empoweredCoreMat);
          }
        }

        const blueTeamMats = new Map<number, Material>();
        const redTeamMats = new Map<number, Material>();
        if (spec.teamMaterialName) {
          for (const mat of container.materials) {
            if (mat.name !== spec.teamMaterialName) continue;
            const bMat = createTeamTintedProjectileMaterial(mat, 'blue', `${spec.id}_blue_${mat.uniqueId}`);
            const rMat = createTeamTintedProjectileMaterial(mat, 'red', `${spec.id}_red_${mat.uniqueId}`);
            this.scene.removeMaterial(bMat);
            this.scene.removeMaterial(rMat);
            blueTeamMats.set(mat.uniqueId, bMat);
            redTeamMats.set(mat.uniqueId, rMat);
          }
        }

        const configureMat = (mat: Material): void => {
          if (mat instanceof PBRMaterial || mat instanceof StandardMaterial) {
            mat.maxSimultaneousLights = 3;
          }
          if (mat instanceof PBRMaterial && mat.backFaceCulling) {
            mat.twoSidedLighting = false;
          }
        };

        const compileJobs: Promise<void>[] = [];
        for (const mesh of container.meshes) {
          const mat = mesh.material;
          if (!mat || mesh.getTotalVertices() <= 0) continue;
          configureMat(mat);
          compileJobs.push(mat.forceCompilationAsync(mesh, { useInstances: false }).catch(() => {}));
          if (empoweredCoreMat && mat === baseCoreMat) {
            configureMat(empoweredCoreMat);
            compileJobs.push(
              empoweredCoreMat.forceCompilationAsync(mesh, { useInstances: false }).catch(() => {})
            );
          }
          const blueMat = blueTeamMats.get(mat.uniqueId);
          if (blueMat) {
            configureMat(blueMat);
            compileJobs.push(blueMat.forceCompilationAsync(mesh, { useInstances: false }).catch(() => {}));
          }
          const redMat = redTeamMats.get(mat.uniqueId);
          if (redMat) {
            configureMat(redMat);
            compileJobs.push(redMat.forceCompilationAsync(mesh, { useInstances: false }).catch(() => {}));
          }
        }
        await Promise.all(compileJobs);
        for (const mat of container.materials) mat.freeze();
        empoweredCoreMat?.freeze();
        for (const m of blueTeamMats.values()) m.freeze();
        for (const m of redTeamMats.values()) m.freeze();

        if (this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) {
          empoweredCoreMat?.dispose();
          for (const m of blueTeamMats.values()) m.dispose();
          for (const m of redTeamMats.values()) m.dispose();
          container.dispose();
          return;
        }

        const cachedEntry: CachedProjectileContainer = {
          container,
          coreMaterialName: spec.coreMaterialName,
          baseCoreMat,
          empoweredCoreMat,
          teamMaterialName: spec.teamMaterialName,
          blueTeamMats,
          redTeamMats,
          pool: new Map(),
        };
        const isPropSpec = spec.id.startsWith('fx_') || spec.id.startsWith('gear_');
        const preSeedCount = isPropSpec ? 2 : 3;
        const seedTeams = spec.teamMaterialName ? ['neutral', 'blue', 'red'] : ['neutral'];
        for (const seedTeam of seedTeams) {
          const arr: PooledProjectileEntry[] = [];
          for (let i = 0; i < preSeedCount; i++) {
            const pooled = this.createContainerPoolEntry(
              cachedEntry,
              spec,
              seedTeam,
              `__seed_${spec.id}_${seedTeam}_${i}`
            );
            pooled.rootNode.name = `__vfx_pool_proj_${spec.id}`;
            pooled.rootNode.setEnabled(false);
            arr.push(pooled);
          }
          cachedEntry.pool.set(seedTeam, arr);
        }
        this.projectileContainers.set(spec.glbPath, cachedEntry);
      } catch (err) {
        console.warn(`[ZooNexus] Failed to load projectile GLB ${spec.glbPath}, using fallback sphere:`, err);
      } finally {
        this.loadingProjectiles.delete(spec.glbPath);
      }
    })();

    this.loadingProjectiles.set(spec.glbPath, loadPromise);
    return loadPromise;
  }

  private async tryBuildInstancedProjectileTemplates(
    container: AssetContainer,
    spec: ProjectileModelSpec
  ): Promise<{ templates: Map<string, Mesh>; materials: Material[] } | null> {
    if (spec.coreMaterialName) return null;
    const activeMeshes = container.meshes.filter(
      (m): m is Mesh => m instanceof Mesh && !(m instanceof InstancedMesh) && m.getTotalVertices() > 0
    );
    if (activeMeshes.length === 0) return null;

    for (const root of container.rootNodes) root.computeWorldMatrix(true);
    for (const m of activeMeshes) {
      m.computeWorldMatrix(true);
      if (m.skeleton) return null;
      if (!m.material || m.material instanceof MultiMaterial) return null;
      if (!isUntexturedOpaquePbr(m.material, m)) return null;
      if (hasMaterialEmissive(m.material) && m.material.name !== spec.teamMaterialName) return null;
    }

    const teams: Array<'neutral' | 'blue' | 'red'> = spec.teamMaterialName
      ? ['neutral', 'blue', 'red']
      : ['neutral'];
    const templates = new Map<string, Mesh>();
    const materials: Material[] = [];
    const blueLinear = Color3.FromHexString(PROJ_BLUE_TINT_HEX).toLinearSpace();
    const redLinear = Color3.FromHexString(PROJ_RED_TINT_HEX).toLinearSpace();

    for (const team of teams) {
      const clones: Mesh[] = [];
      let bfc = true;
      for (const src of activeMeshes) {
        const srcMat = src.material;
        if (!(srcMat instanceof PBRMaterial)) continue;
        bfc = bfc && srcMat.backFaceCulling;
        const wm = src.getWorldMatrix().clone();
        const clone = src.clone(`${spec.id}_${team}_part_${clones.length}`, null, true, false);
        if (!clone) continue;
        clone.makeGeometryUnique();
        ensureMeshIndexed(clone);
        clone.parent = null;
        clone.position.set(0, 0, 0);
        clone.rotationQuaternion = null;
        clone.rotation.set(0, 0, 0);
        clone.scaling.set(1, 1, 1);
        clone.bakeTransformIntoVertices(wm);
        if (wm.determinant() < 0) {
          clone.flipFaces(false);
        }
        clone.overrideMaterialSideOrientation = Material.CounterClockWiseSideOrientation;
        clone.computeWorldMatrix(true);

        let albedo = srcMat.albedoColor;
        if (spec.teamMaterialName && srcMat.name === spec.teamMaterialName) {
          if (team === 'blue') albedo = blueLinear;
          else if (team === 'red') albedo = redLinear;
        }
        bakeAlbedoAndOrmLutIntoMesh(clone, albedo, srcMat.metallic ?? 0, srcMat.roughness ?? 1);
        clones.push(clone);
      }

      if (clones.length === 0) continue;
      const merged =
        clones.length === 1
          ? clones[0]!
          : Mesh.MergeMeshes(clones, true, true, undefined, false, false);
      if (!merged) continue;
      merged.name = `proj_template_${spec.id}_${team}`;
      merged.overrideMaterialSideOrientation = Material.CounterClockWiseSideOrientation;
      weldAndIndexMesh(merged);

      const mat = createOrmLutPbrMaterial(`proj_orm_${spec.id}_${team}`, this.scene, bfc, 3);
      configureUnitLighting(mat, 3);
      merged.material = mat;
      // Keep source template enabled so Babylon renders its InstancedMeshes; isVisible=false hides the template itself.
      merged.isVisible = false;
      merged.isPickable = false;
      merged.receiveShadows = false;
      merged.alwaysSelectAsActiveMesh = false;

      await mat.forceCompilationAsync(merged, { useInstances: true }).catch(() => {});
      mat.freeze();
      materials.push(mat);
      templates.set(team, merged);
    }

    if (templates.size === 0) return null;
    return { templates, materials };
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.meshPool.dispose();
    this.shaderPool.dispose();
    for (const mat of this.maskMaterialCache.values()) {
      mat.dispose(true, false);
    }
    this.maskMaterialCache.clear();
    for (const entry of this.projectileContainers.values()) {
      if (entry.instancedPool) {
        for (const arr of entry.instancedPool.values()) {
          for (const inst of arr) inst.dispose();
        }
        entry.instancedPool.clear();
      }
      if (entry.instancedTemplates) {
        for (const tmpl of entry.instancedTemplates.values()) tmpl.dispose(false, false);
        entry.instancedTemplates.clear();
      }
      if (entry.instancedMaterials) {
        for (const mat of entry.instancedMaterials) mat.dispose(true, false);
      }
      for (const arr of entry.pool.values()) {
        for (const p of arr) p.rootNode.dispose(false, false);
      }
      entry.pool.clear();
      entry.empoweredCoreMat?.dispose();
      for (const m of entry.blueTeamMats.values()) m.dispose();
      for (const m of entry.redTeamMats.values()) m.dispose();
      entry.container?.dispose();
    }
    this.projectileContainers.clear();
    this.loadingProjectiles.clear();
    for (const tex of this.textures.values()) {
      tex.dispose();
    }
    this.textures.clear();
  }
}

function waitForTextureReady(tex: Texture): Promise<void> {
  if (tex.isReady()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timerId);
      resolve();
    };
    const timerId = setTimeout(finish, TEXTURE_READY_TIMEOUT_MS);
    tex.onLoadObservable.addOnce(finish);
  });
}

function compileMaterialWithTimeout(
  mat: Material,
  probe: Mesh,
  timeoutMs: number
): Promise<void> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const compile = mat.forceCompilationAsync(probe, { useInstances: false }).catch(() => {});
  const timeout = new Promise<void>((resolve) => {
    timerId = setTimeout(resolve, timeoutMs);
  });
  return Promise.race([compile, timeout]).finally(() => {
    if (timerId !== undefined) clearTimeout(timerId);
  });
}
