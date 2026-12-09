import {
  Constants,
  Mesh,
  MeshBuilder,
  Scene,
  ShaderMaterial,
  ShaderStore,
} from '@babylonjs/core';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { VfxAssetCache } from './vfx_asset_cache';
import { ITEM_STATUS_AURA_PRESETS, VfxTextureId } from './vfx_presets';

const AURA_BATCH_SHADER_NAME = 'hvItemAuraBatch';
let auraBatchShaderRegistered = false;

function ensureItemAuraBatchShaderRegistered(): void {
  if (auraBatchShaderRegistered) return;
  auraBatchShaderRegistered = true;

  ShaderStore.ShadersStore[`${AURA_BATCH_SHADER_NAME}VertexShader`] = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    attribute vec4 auraColor;
    uniform mat4 viewProjection;
    #include<instancesDeclaration>
    varying vec2 vUV;
    varying vec4 vColor;
    void main(void) {
      #include<instancesVertex>
      gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
      vUV = uv;
      vColor = auraColor;
    }
  `;

  ShaderStore.ShadersStore[`${AURA_BATCH_SHADER_NAME}FragmentShader`] = `
    precision highp float;
    uniform sampler2D auraTex;
    varying vec2 vUV;
    varying vec4 vColor;
    void main(void) {
      vec3 tex = texture2D(auraTex, vUV).rgb;
      float mask = max(max(tex.r, tex.g), tex.b);
      float alpha = mask * vColor.a;
      if (alpha < 0.004) discard;
      gl_FragColor = vec4(tex * vColor.rgb, alpha);
    }
  `;
}

interface TextureBatch {
  mesh: Mesh;
  material: ShaderMaterial;
  matrixBuf: Float32Array;
  colorBuf: Float32Array;
  capacity: number;
  count: number;
}

const DEFAULT_CAPACITY = 64;

/**
 * Renders all horizontal spinning item/status ground-ring auras grouped by textureId
 * into thin-instanced additive batches (1 draw call per active texture instead of
 * 1 draw call per debuffed minion/champion).
 */
export class ItemAuraBatchRenderer {
  private readonly batches = new Map<VfxTextureId, TextureBatch>();
  private materialsFrozen = false;

  constructor(
    private readonly scene: Scene,
    private readonly assetCache?: VfxAssetCache
  ) {
    ensureItemAuraBatchShaderRegistered();
    // Pre-create batches for every unique aura texture so prewarmSceneShaders compiles THIN_INSTANCES up front.
    const uniqueTextures = new Set<VfxTextureId>();
    for (const preset of Object.values(ITEM_STATUS_AURA_PRESETS)) {
      uniqueTextures.add(preset.textureId);
    }
    for (const texId of uniqueTextures) {
      this.getOrCreateBatch(texId);
    }
  }

  public freezeMaterials(): void {
    this.materialsFrozen = true;
    for (const batch of this.batches.values()) {
      if (!batch.material.isFrozen) {
        batch.material.freeze();
      }
    }
  }

  public getActiveInstanceCount(textureId?: VfxTextureId): number {
    if (textureId !== undefined) {
      return this.batches.get(textureId)?.count ?? 0;
    }
    let total = 0;
    for (const batch of this.batches.values()) {
      total += batch.count;
    }
    return total;
  }

  public beginFrame(): void {
    for (const batch of this.batches.values()) {
      batch.count = 0;
    }
  }

  public push(
    textureId: VfxTextureId,
    x: number,
    y: number,
    z: number,
    rotY: number,
    scale: number,
    r: number,
    g: number,
    b: number,
    alpha: number
  ): void {
    if (this.scene.isDisposed) return;
    const batch = this.getOrCreateBatch(textureId);
    const idx = batch.count++;
    if (idx >= batch.capacity) {
      this.growBatch(batch, idx + 1);
    }

    const cy = Math.cos(rotY) * scale;
    const sy = Math.sin(rotY) * scale;
    const m = batch.matrixBuf;
    const mo = idx * 16;
    m[mo] = cy;
    m[mo + 1] = 0;
    m[mo + 2] = -sy;
    m[mo + 3] = 0;
    m[mo + 4] = 0;
    m[mo + 5] = 1;
    m[mo + 6] = 0;
    m[mo + 7] = 0;
    m[mo + 8] = sy;
    m[mo + 9] = 0;
    m[mo + 10] = cy;
    m[mo + 11] = 0;
    m[mo + 12] = x;
    m[mo + 13] = y;
    m[mo + 14] = z;
    m[mo + 15] = 1;

    const c = batch.colorBuf;
    const co = idx * 4;
    c[co] = r;
    c[co + 1] = g;
    c[co + 2] = b;
    c[co + 3] = alpha;
  }

  public endFrame(): void {
    if (this.scene.isDisposed) return;
    for (const batch of this.batches.values()) {
      const count = batch.count;
      if (count > 0) {
        batch.mesh.thinInstanceCount = count;
        batch.mesh.thinInstanceBufferUpdated('matrix');
        batch.mesh.thinInstanceBufferUpdated('auraColor');
        if (!batch.mesh.isEnabled()) batch.mesh.setEnabled(true);
      } else if (batch.mesh.isEnabled()) {
        batch.mesh.thinInstanceCount = 0;
        batch.mesh.setEnabled(false);
      }
    }
  }

  private getOrCreateBatch(textureId: VfxTextureId): TextureBatch {
    const existing = this.batches.get(textureId);
    if (existing) return existing;

    const material = new ShaderMaterial(
      `hv_item_aura_batch_mat_${textureId}`,
      this.scene,
      { vertex: AURA_BATCH_SHADER_NAME, fragment: AURA_BATCH_SHADER_NAME },
      {
        attributes: ['position', 'uv', 'auraColor'],
        uniforms: ['world', 'viewProjection'],
        samplers: ['auraTex'],
        needAlphaBlending: true,
      }
    );
    const tex = this.assetCache?.getTexture(textureId);
    if (tex) {
      material.setTexture('auraTex', tex);
    }
    material.alphaMode = Constants.ALPHA_ADD;
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.needDepthPrePass = false;

    const mesh = MeshBuilder.CreateGround(
      `hv_item_aura_batch_${textureId}`,
      { width: 1, height: 1 },
      this.scene
    );
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.renderingGroupId = 1;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;

    const matrixBuf = new Float32Array(DEFAULT_CAPACITY * 16);
    const colorBuf = new Float32Array(DEFAULT_CAPACITY * 4);
    mesh.thinInstanceSetBuffer('matrix', matrixBuf, 16, false);
    mesh.thinInstanceSetBuffer('auraColor', colorBuf, 4, false);
    // Keep 1 disabled dummy thin instance at construction so prewarmSceneShaders compiles THIN_INSTANCES.
    mesh.thinInstanceCount = 1;
    mesh.setEnabled(false);

    if (this.materialsFrozen) {
      material.freeze();
    }

    const batch: TextureBatch = {
      mesh,
      material,
      matrixBuf,
      colorBuf,
      capacity: DEFAULT_CAPACITY,
      count: 0,
    };
    this.batches.set(textureId, batch);
    return batch;
  }

  private growBatch(batch: TextureBatch, needed: number): void {
    const nextCap = Math.max(needed, batch.capacity * 2);
    const nextMatrix = new Float32Array(nextCap * 16);
    nextMatrix.set(batch.matrixBuf);
    const nextColor = new Float32Array(nextCap * 4);
    nextColor.set(batch.colorBuf);
    batch.capacity = nextCap;
    batch.matrixBuf = nextMatrix;
    batch.colorBuf = nextColor;
    batch.mesh.thinInstanceSetBuffer('matrix', nextMatrix, 16, false);
    batch.mesh.thinInstanceSetBuffer('auraColor', nextColor, 4, false);
  }

  public dispose(): void {
    for (const batch of this.batches.values()) {
      batch.mesh.dispose(false, false);
      batch.material.dispose(true, false);
    }
    this.batches.clear();
  }
}
