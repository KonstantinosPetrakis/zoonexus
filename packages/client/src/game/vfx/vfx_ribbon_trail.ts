import {
  Color3,
  Constants,
  Mesh,
  Observer,
  Scene,
  StandardMaterial,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import type { VfxAssetCache } from './vfx_asset_cache';
import { ProjectileTrailPreset } from './vfx_presets';

const MAX_BATCHED_RIBBONS = 48;
const MAX_SEGMENTS = 18;
const VERTS_PER_RIBBON = MAX_SEGMENTS * 2;
const RIBBON_BASE_VISIBILITY = 0.85;
const MIN_POINT_UPDATE_DIST = 0.005;

class SharedRibbonBatch {
  public readonly mesh: Mesh;
  public readonly material: StandardMaterial;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly slots: Array<VfxRibbonTrail | null> = new Array(MAX_BATCHED_RIBBONS).fill(null);
  private readonly freeSlots: number[] = [];
  private activeCount = 0;
  private dirty = false;
  private readonly beforeRenderObserver: Observer<Scene>;

  constructor(private readonly scene: Scene, assetCache: VfxAssetCache) {
    const totalVerts = MAX_BATCHED_RIBBONS * VERTS_PER_RIBBON;
    const indicesPerRibbon = (MAX_SEGMENTS - 1) * 6;
    const totalIndices = MAX_BATCHED_RIBBONS * indicesPerRibbon;

    this.positions = new Float32Array(totalVerts * 3);
    this.colors = new Float32Array(totalVerts * 4);
    const uvs = new Float32Array(totalVerts * 2);
    const indices = new Uint16Array(totalIndices);

    for (let r = 0; r < MAX_BATCHED_RIBBONS; r++) {
      this.freeSlots.push(MAX_BATCHED_RIBBONS - 1 - r);
      const vBase = r * VERTS_PER_RIBBON;
      for (let s = 0; s < MAX_SEGMENTS; s++) {
        const u = s / (MAX_SEGMENTS - 1);
        const top = (vBase + s) * 2;
        const bot = (vBase + MAX_SEGMENTS + s) * 2;
        uvs[top] = u;
        uvs[top + 1] = 0;
        uvs[bot] = u;
        uvs[bot + 1] = 1;
      }
      const iBase = r * indicesPerRibbon;
      for (let s = 0; s < MAX_SEGMENTS - 1; s++) {
        const t0 = vBase + s;
        const t1 = vBase + s + 1;
        const b0 = vBase + MAX_SEGMENTS + s;
        const b1 = vBase + MAX_SEGMENTS + s + 1;
        const o = iBase + s * 6;
        indices[o] = t0;
        indices[o + 1] = b0;
        indices[o + 2] = t1;
        indices[o + 3] = t1;
        indices[o + 4] = b0;
        indices[o + 5] = b1;
      }
    }

    this.mesh = new Mesh('__vfx_ribbon_batch', scene);
    const vdata = new VertexData();
    vdata.positions = this.positions;
    vdata.colors = this.colors;
    vdata.uvs = uvs;
    vdata.indices = indices;
    vdata.applyToMesh(this.mesh, true);

    this.material = new StandardMaterial('__vfx_ribbon_batch_mat', scene);
    this.material.disableLighting = true;
    this.material.backFaceCulling = false;
    this.material.disableDepthWrite = true;
    this.material.diffuseColor = Color3.Black();
    this.material.specularColor = Color3.Black();
    this.material.emissiveColor = Color3.White();
    const tex = assetCache.getTexture('vfx_trail_ribbon_alpha');
    this.material.diffuseTexture = tex;
    this.material.useAlphaFromDiffuseTexture = true;
    this.material.alphaMode = Constants.ALPHA_ADD;
    this.material.alpha = 1.0;

    this.mesh.material = this.material;
    this.mesh.hasVertexAlpha = true;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = false;
    this.mesh.renderingGroupId = 2;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.setEnabled(false);

    this.beforeRenderObserver = scene.onBeforeRenderObservable.add(() => this.flush());
  }

  public freezeMaterial(): void {
    if (!this.material.isFrozen) {
      this.material.freeze();
    }
  }

  public allocateSlot(trail: VfxRibbonTrail): number {
    const slot = this.freeSlots.pop();
    if (slot === undefined) return -1;
    this.slots[slot] = trail;
    this.activeCount++;
    this.dirty = true;
    return slot;
  }

  public releaseSlot(slot: number): void {
    if (slot < 0 || slot >= MAX_BATCHED_RIBBONS) return;
    if (this.slots[slot] === null) return;
    this.slots[slot] = null;
    this.freeSlots.push(slot);
    this.activeCount--;
    // Collapse vertex positions & zero alpha so this slot produces degenerate zero-area triangles
    const vBase = slot * VERTS_PER_RIBBON;
    this.positions.fill(0, vBase * 3, (vBase + VERTS_PER_RIBBON) * 3);
    this.colors.fill(0, vBase * 4, (vBase + VERTS_PER_RIBBON) * 4);
    this.dirty = true;
  }

  public markDirty(): void {
    this.dirty = true;
  }

  public writeRibbonGeometry(
    slot: number,
    sampleX: Float32Array,
    sampleY: Float32Array,
    sampleZ: Float32Array,
    sampleLen: number,
    halfWidth: number,
    r: number,
    g: number,
    b: number,
    alpha: number
  ): void {
    if (slot < 0) return;
    const vBase = slot * VERTS_PER_RIBBON;
    const maxSample = Math.max(0, sampleLen - 1);
    const invCount = 1 / (MAX_SEGMENTS - 1);

    for (let i = 0; i < MAX_SEGMENTS; i++) {
      const t = i * invCount;
      const sampleIdx = Math.min(maxSample, Math.floor(t * maxSample));
      const prevIdx = sampleIdx > 0 ? sampleIdx - 1 : 0;
      const nextIdx = sampleIdx < maxSample ? sampleIdx + 1 : maxSample;

      let dirX = sampleX[nextIdx]! - sampleX[prevIdx]!;
      let dirZ = sampleZ[nextIdx]! - sampleZ[prevIdx]!;
      const len = Math.hypot(dirX, dirZ);
      if (len > 1e-4) {
        dirX /= len;
        dirZ /= len;
      } else {
        dirX = 0;
        dirZ = 1;
      }

      const perpX = -dirZ;
      const perpZ = dirX;
      const w = sampleLen >= 2 ? halfWidth * Math.max(0, 1 - t) : 0;
      const px = sampleX[sampleIdx]!;
      const py = sampleY[sampleIdx]!;
      const pz = sampleZ[sampleIdx]!;

      const topV = vBase + i;
      const botV = vBase + MAX_SEGMENTS + i;

      const tPos = topV * 3;
      this.positions[tPos] = px + perpX * w;
      this.positions[tPos + 1] = py;
      this.positions[tPos + 2] = pz + perpZ * w;

      const bPos = botV * 3;
      this.positions[bPos] = px - perpX * w;
      this.positions[bPos + 1] = py;
      this.positions[bPos + 2] = pz - perpZ * w;

      const tCol = topV * 4;
      this.colors[tCol] = r;
      this.colors[tCol + 1] = g;
      this.colors[tCol + 2] = b;
      this.colors[tCol + 3] = alpha;

      const bCol = botV * 4;
      this.colors[bCol] = r;
      this.colors[bCol + 1] = g;
      this.colors[bCol + 2] = b;
      this.colors[bCol + 3] = alpha;
    }

    this.dirty = true;
  }

  public updateRibbonColor(slot: number, r: number, g: number, b: number, alpha: number): void {
    if (slot < 0) return;
    const vBase = slot * VERTS_PER_RIBBON;
    for (let i = 0; i < VERTS_PER_RIBBON; i++) {
      const o = (vBase + i) * 4;
      this.colors[o] = r;
      this.colors[o + 1] = g;
      this.colors[o + 2] = b;
      this.colors[o + 3] = alpha;
    }
    this.dirty = true;
  }

  public flush(): void {
    if (!this.dirty || this.scene.isDisposed || this.mesh.isDisposed()) return;
    this.dirty = false;
    if (this.activeCount <= 0) {
      if (this.mesh.isEnabled()) this.mesh.setEnabled(false);
      return;
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.colors);
    if (!this.mesh.isEnabled()) this.mesh.setEnabled(true);
  }

  public dispose(): void {
    this.scene.onBeforeRenderObservable.remove(this.beforeRenderObserver);
    if (!this.mesh.isDisposed()) this.mesh.dispose(false, false);
    this.material.dispose(true, false);
  }
}

const sceneBatches = new WeakMap<Scene, SharedRibbonBatch>();
const trailPools = new WeakMap<Scene, VfxRibbonTrail[]>();

function getOrCreateSceneBatch(scene: Scene, assetCache: VfxAssetCache): SharedRibbonBatch {
  let batch = sceneBatches.get(scene);
  if (!batch) {
    batch = new SharedRibbonBatch(scene, assetCache);
    sceneBatches.set(scene, batch);
    scene.onDisposeObservable.addOnce(() => {
      sceneBatches.get(scene)?.dispose();
      sceneBatches.delete(scene);
      trailPools.delete(scene);
    });
  }
  return batch;
}

function getSceneTrailPool(scene: Scene): VfxRibbonTrail[] {
  let pool = trailPools.get(scene);
  if (!pool) {
    pool = [];
    trailPools.set(scene, pool);
  }
  return pool;
}

/**
 * Pooled dynamic world-space ribbon trail backed by a single shared batched
 * dynamic mesh per Scene (1 draw call for all active projectile & dash trails).
 */
export class VfxRibbonTrail {
  private readonly sampleX = new Float32Array(MAX_SEGMENTS);
  private readonly sampleY = new Float32Array(MAX_SEGMENTS);
  private readonly sampleZ = new Float32Array(MAX_SEGMENTS);
  private count = MAX_SEGMENTS;
  private sampleLen = 1;
  private slot = -1;
  private preset: ProjectileTrailPreset;
  private colorR = 1;
  private colorG = 1;
  private colorB = 1;
  private alpha = RIBBON_BASE_VISIBILITY;
  private fadingOut = false;
  private fadeElapsed = 0;
  private disposed = false;

  constructor(
    _name: string,
    private readonly scene: Scene,
    private batch: SharedRibbonBatch,
    preset: ProjectileTrailPreset,
    initialPos: Vector3
  ) {
    this.preset = preset;
    this.reset(batch, preset, initialPos);
  }

  public static acquire(
    scene: Scene,
    assetCache: VfxAssetCache,
    preset: ProjectileTrailPreset,
    initialPos: Vector3,
    name = 'vfx_ribbon'
  ): VfxRibbonTrail {
    const batch = getOrCreateSceneBatch(scene, assetCache);
    const pool = getSceneTrailPool(scene);
    const reused = pool.pop();
    if (reused) {
      reused.reset(batch, preset, initialPos);
      return reused;
    }
    return new VfxRibbonTrail(name, scene, batch, preset, initialPos);
  }

  public static prewarmPool(scene: Scene, assetCache: VfxAssetCache): void {
    if (scene.isDisposed) return;
    getOrCreateSceneBatch(scene, assetCache);
  }

  public static freezeBatchMaterial(scene: Scene): void {
    sceneBatches.get(scene)?.freezeMaterial();
  }

  private reset(
    batch: SharedRibbonBatch,
    preset: ProjectileTrailPreset,
    initialPos: Vector3
  ): void {
    this.batch = batch;
    this.preset = preset;
    this.count = Math.max(4, Math.min(MAX_SEGMENTS, preset.maxSegments));
    this.fadingOut = false;
    this.fadeElapsed = 0;
    this.disposed = false;
    this.sampleLen = 1;
    this.sampleX[0] = initialPos.x;
    this.sampleY[0] = initialPos.y;
    this.sampleZ[0] = initialPos.z;
    this.colorR = preset.colorCore.r;
    this.colorG = preset.colorCore.g;
    this.colorB = preset.colorCore.b;
    this.alpha = RIBBON_BASE_VISIBILITY;
    this.slot = batch.allocateSlot(this);
    if (this.slot >= 0) {
      batch.writeRibbonGeometry(
        this.slot,
        this.sampleX,
        this.sampleY,
        this.sampleZ,
        1,
        preset.halfWidthMeters,
        this.colorR,
        this.colorG,
        this.colorB,
        this.alpha
      );
    }
  }

  public addPoint(pos: Vector3): void {
    if (this.disposed || this.slot < 0) return;
    const minSampleDist = this.preset.maxLengthMeters / Math.max(2, this.count - 1);
    const dx = this.sampleX[0]! - pos.x;
    const dy = this.sampleY[0]! - pos.y;
    const dz = this.sampleZ[0]! - pos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < MIN_POINT_UPDATE_DIST) return;

    if (dist < minSampleDist * 0.4) {
      this.sampleX[0] = pos.x;
      this.sampleY[0] = pos.y;
      this.sampleZ[0] = pos.z;
    } else {
      const nextLen = Math.min(this.count, this.sampleLen + 1);
      for (let i = nextLen - 1; i >= 1; i--) {
        this.sampleX[i] = this.sampleX[i - 1]!;
        this.sampleY[i] = this.sampleY[i - 1]!;
        this.sampleZ[i] = this.sampleZ[i - 1]!;
      }
      this.sampleX[0] = pos.x;
      this.sampleY[0] = pos.y;
      this.sampleZ[0] = pos.z;
      this.sampleLen = nextLen;
    }

    if (this.sampleLen >= 2) {
      this.batch.writeRibbonGeometry(
        this.slot,
        this.sampleX,
        this.sampleY,
        this.sampleZ,
        this.sampleLen,
        this.preset.halfWidthMeters,
        this.colorR,
        this.colorG,
        this.colorB,
        this.alpha
      );
    }
  }

  public startFadeOut(): void {
    this.fadingOut = true;
  }

  /** Returns false once fade-out completes and caller should release back to pool. */
  public stepFade(dt: number): boolean {
    if (!this.fadingOut) return true;
    this.fadeElapsed += dt;
    const t = Math.min(1, this.fadeElapsed / Math.max(0.05, this.preset.fadeDurationSec));
    this.alpha = RIBBON_BASE_VISIBILITY * Math.max(0, 1 - t);
    if (this.slot >= 0) {
      this.batch.updateRibbonColor(this.slot, this.colorR, this.colorG, this.colorB, this.alpha);
    }
    return t < 1;
  }

  public setTint(color: Color3): void {
    this.colorR = color.r;
    this.colorG = color.g;
    this.colorB = color.b;
    if (this.slot >= 0) {
      this.batch.updateRibbonColor(this.slot, this.colorR, this.colorG, this.colorB, this.alpha);
    }
  }

  public destroyUnderlyingMesh(): void {
    this.dispose();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.slot >= 0) {
      this.batch.releaseSlot(this.slot);
      this.slot = -1;
    }
    if (this.scene.isDisposed) return;
    const pool = getSceneTrailPool(this.scene);
    if (pool.length < MAX_BATCHED_RIBBONS) {
      pool.push(this);
    }
  }
}
