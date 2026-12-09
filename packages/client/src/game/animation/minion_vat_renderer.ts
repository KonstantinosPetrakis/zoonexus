import {
  AbstractMesh,
  AssetContainer,
  Bone,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  Skeleton,
  TransformNode,
  VertexBuffer,
} from '@babylonjs/core';
import { AnimationGroupLike } from './entity_animation_controller';
import {
  bakeVatTemplateFromContainer,
  VatClipHandleLike,
  VatClipRange,
  VatMinionInstance,
  VatTemplate,
} from './minion_vat_baker';
import { configureUnitLighting, createOrmLutPbrMaterial } from './orm_lut';
import { UnitModelSpec } from './unit_model_registry';

export type { VatMinionInstance } from './minion_vat_baker';

export class VatClipHandle implements VatClipHandleLike {
  public readonly name: string;
  public readonly from: number;
  public readonly to: number;
  public isPlaying = false;
  public speedRatio = 1;
  public weight = 0;
  public readonly targetedAnimations: ReadonlyArray<{ animation?: { framePerSecond?: number } }>;

  public loop = false;
  public localFrame = 0;
  public readonly vatStartFrame: number;
  public readonly frameCount: number;
  public readonly fps: number;

  constructor(
    name: string,
    range: VatClipRange,
    private readonly onStart: (handle: VatClipHandle) => void
  ) {
    this.name = name;
    this.from = 0;
    this.to = Math.max(1, range.frameCount - 1);
    this.vatStartFrame = range.startFrame;
    this.frameCount = range.frameCount;
    this.fps = range.fps;
    this.targetedAnimations = [{ animation: { framePerSecond: range.fps } }];
  }

  public start(loop = false, speedRatio = 1, from = this.from, _to = this.to): void {
    this.loop = loop;
    this.speedRatio = speedRatio;
    this.localFrame = Math.max(0, Math.min(this.to, from));
    this.isPlaying = true;
    this.onStart(this);
  }

  public stop(): void {
    this.isPlaying = false;
    this.localFrame = 0;
  }

  public pause(): void {
    this.isPlaying = false;
  }

  public goToFrame(frame: number): void {
    this.localFrame = Math.max(0, Math.min(this.to, frame));
  }

  public getAbsoluteVatFrame(): number {
    const clamped = Math.max(0, Math.min(this.frameCount - 1, Math.floor(this.localFrame + 0.0001)));
    return this.vatStartFrame + clamped;
  }
}

/**
 * Bakes lane minion skeletal + rigid accessory animations into per-model Vertex Animation Textures
 * (VAT) and renders all active minions per (model, team) in 1–2 hardware thin-instanced draw calls.
 */
export class MinionVatRenderer {
  private readonly templates = new Map<string, VatTemplate>();
  private readonly dummySkeleton: Skeleton;
  private readonly activeShadowMeshes: AbstractMesh[] = [];
  private lastShadowSigCount = 0;
  private lastShadowSigPosHash = 0;
  private isDisposed = false;

  // Scratch matrices for zero-allocation per-frame thin-instance updates
  private readonly scratchPivotOffset = new Matrix();
  private readonly scratchRotY = new Matrix();
  private readonly scratchTrans = new Matrix();
  private readonly scratchTemp = new Matrix();
  private readonly scratchFinal = new Matrix();

  // Single reusable hover-highlight proxy (lazily created so unhovered frames pay zero cost)
  private readonly pickerToInstance = new Map<Mesh, VatMinionInstance>();
  private hoverSkeleton: Skeleton | null = null;
  private hoverBoneMats: Matrix[] = [];
  private activeHoverMeshes: Mesh[] | null = null;
  private hoveredInstance: VatMinionInstance | null = null;

  constructor(private readonly scene: Scene) {
    this.dummySkeleton = new Skeleton('minion_vat_dummy_skeleton', 'minion_vat_dummy_skeleton', scene);
    new Bone('vat_root', this.dummySkeleton, null, Matrix.Identity());
    this.dummySkeleton.useTextureToStoreBoneMatrices = false;
  }

  public hasTemplate(glbPath: string): boolean {
    return this.templates.has(glbPath);
  }

  public setMaterialsFrozen(frozen: boolean): void {
    for (const tmpl of this.templates.values()) {
      for (const mat of tmpl.materials) {
        if (frozen && !mat.isFrozen) mat.freeze();
        else if (!frozen && mat.isFrozen) mat.unfreeze();
      }
    }
  }

  public getActiveShadowMeshes(): readonly AbstractMesh[] {
    return this.activeShadowMeshes;
  }

  public getShadowSigCount(): number {
    return this.lastShadowSigCount;
  }

  public getShadowSigPosHash(): number {
    return this.lastShadowSigPosHash;
  }

  public getPrewarmMeshes(out: AbstractMesh[]): void {
    for (const tmpl of this.templates.values()) {
      out.push(tmpl.shadowProxy.mesh);
      return;
    }
  }

  /**
   * Converts a loaded minion AssetContainer into a VAT-baked thin-instanced template
   * (with Blue and Red team meshes) and disposes the raw container.
   */
  public async buildTemplateFromContainer(
    container: AssetContainer,
    spec: UnitModelSpec
  ): Promise<boolean> {
    if (this.isDisposed || this.scene.isDisposed) return false;
    if (this.templates.has(spec.glbPath)) return true;

    const template = await bakeVatTemplateFromContainer(
      this.scene,
      this.dummySkeleton,
      container,
      spec
    );
    if (!template) return false;
    this.templates.set(spec.glbPath, template);
    return true;
  }

  public instantiate(
    spec: UnitModelSpec,
    instancePrefix: string,
    yOffsetMeters: number,
    team?: 'blue' | 'red' | 'neutral'
  ): VatMinionInstance | null {
    const template = this.templates.get(spec.glbPath);
    if (!template || this.isDisposed || this.scene.isDisposed) return null;

    const batchTeam: 'blue' | 'red' = team === 'red' ? 'red' : 'blue';
    const batch = template.batches[batchTeam];

    // Lightweight invisible picking proxy (excluded from arena_culler dynamicContent since isVisible=false)
    const rootMesh = MeshBuilder.CreateCylinder(
      `vat_picker_${instancePrefix}`,
      {
        diameter: Math.max(1.3, template.visualRadius * 2.4),
        height: Math.max(1.35, template.visualHeight * 1.1),
        tessellation: 8,
      },
      this.scene
    );
    rootMesh.isVisible = false;
    rootMesh.isPickable = true;

    let muzzleNode: TransformNode | undefined;
    if (template.muzzleOffset) {
      muzzleNode = new TransformNode(`vat_muzzle_${instancePrefix}`, this.scene);
      muzzleNode.parent = rootMesh;
      muzzleNode.position.set(
        template.muzzleOffset.x,
        -yOffsetMeters + template.muzzleOffset.y,
        template.muzzleOffset.z
      );
    }

    const handles: VatClipHandle[] = [];
    const clipsByName = new Map<string, AnimationGroupLike>();
    let instanceRef: VatMinionInstance | null = null;

    const onClipStart = (handle: VatClipHandle): void => {
      if (instanceRef) {
        instanceRef.activeHandle = handle;
      }
    };

    for (const [clipName, range] of template.clipRanges.entries()) {
      const handle = new VatClipHandle(`${instancePrefix}_${clipName}`, range, onClipStart);
      handles.push(handle);
      clipsByName.set(clipName, handle);
      clipsByName.set(handle.name.toLowerCase(), handle);
    }

    const instance: VatMinionInstance = {
      rootMesh,
      muzzleNode,
      clipsByName,
      handles,
      activeHandle: handles[0] ?? null,
      yOffsetMeters,
      team: batchTeam,
      batch,
      template,
      disposed: false,
      dispose: () => {
        if (instance.disposed) return;
        instance.disposed = true;
        this.pickerToInstance.delete(rootMesh);
        if (this.hoveredInstance === instance) {
          this.clearHoverProxy();
        }
        batch.instances.delete(instance);
        muzzleNode?.dispose();
      },
    };
    instanceRef = instance;
    batch.instances.add(instance);
    this.pickerToInstance.set(rootMesh, instance);
    return instance;
  }

  private ensureHoverSkeleton(boneCount: number): Skeleton {
    if (!this.hoverSkeleton || this.hoverSkeleton.bones.length === 0) {
      this.hoverSkeleton = new Skeleton('minion_vat_hover_skeleton', 'minion_vat_hover_skeleton', this.scene);
      this.hoverSkeleton.needInitialSkinMatrix = false;
      this.hoverSkeleton.useTextureToStoreBoneMatrices = true;
    }
    while (this.hoverSkeleton.bones.length < boneCount) {
      const idx = this.hoverSkeleton.bones.length;
      new Bone(`vat_hover_bone_${idx}`, this.hoverSkeleton, null, Matrix.Identity());
      this.hoverBoneMats.push(Matrix.Identity());
    }
    return this.hoverSkeleton;
  }

  private ensureHoverProxy(tmpl: VatTemplate, team: 'blue' | 'red'): Mesh[] {
    const batch = tmpl.batches[team];
    if (batch.hoverProxy) return batch.hoverProxy.meshes;

    const skel = this.ensureHoverSkeleton(tmpl.totalBones);
    const meshes: Mesh[] = [];
    const materials: Material[] = [];
    const attrKinds = [
      VertexBuffer.PositionKind,
      VertexBuffer.NormalKind,
      VertexBuffer.UVKind,
      VertexBuffer.ColorKind,
      VertexBuffer.MatricesIndicesKind,
      VertexBuffer.MatricesWeightsKind,
    ] as const;

    for (let i = 0; i < batch.meshes.length; i++) {
      const src = batch.meshes[i]!.mesh;
      if (!src.material || src.getTotalVertices() <= 0) continue;

      // Build clean non-instanced geometry (avoid sharing src.geometry which holds thin-instance world0..3 buffers)
      const proxy = new Mesh(`vat_hover_${tmpl.spec.id}_${team}_${i}`, this.scene);
      for (const kind of attrKinds) {
        const vb = src.getVertexBuffer(kind);
        const data = src.getVerticesData(kind);
        if (vb && data) {
          proxy.setVerticesData(kind, data, false, vb.getSize());
        }
      }
      const indices = src.getIndices();
      if (indices) {
        proxy.setIndices(indices, src.getTotalVertices(), false);
      }

      const srcPbr = src.material instanceof PBRMaterial ? src.material : null;
      const hoverMat = createOrmLutPbrMaterial(
        `vat_hover_mat_${tmpl.spec.id}_${team}_${i}`,
        this.scene,
        srcPbr ? srcPbr.backFaceCulling : true,
        4
      );
      if (srcPbr) {
        hoverMat.emissiveColor.copyFrom(srcPbr.emissiveColor);
        hoverMat.emissiveIntensity = srcPbr.emissiveIntensity;
      }
      configureUnitLighting(hoverMat, 4);
      proxy.material = hoverMat;
      materials.push(hoverMat);

      if (src.overrideMaterialSideOrientation !== null) {
        proxy.overrideMaterialSideOrientation = src.overrideMaterialSideOrientation;
      }
      proxy.rotationQuaternion = Quaternion.Identity();
      proxy.numBoneInfluencers = 4;
      proxy.skeleton = skel;
      proxy.isPickable = false;
      proxy.receiveShadows = true;
      proxy.alwaysSelectAsActiveMesh = true;
      proxy.renderingGroupId = 0;
      proxy.setEnabled(false);
      meshes.push(proxy);
    }

    batch.hoverProxy = { meshes, materials };
    return meshes;
  }

  private computeInstanceMatrix(inst: VatMinionInstance): void {
    const pos = inst.rootMesh.position;
    const yaw = inst.rootMesh.rotation.y;
    Matrix.TranslationToRef(0, -inst.yOffsetMeters, 0, this.scratchPivotOffset);
    Matrix.RotationYToRef(yaw, this.scratchRotY);
    Matrix.TranslationToRef(pos.x, pos.y, pos.z, this.scratchTrans);
    inst.template.armatureAndScaleMatrix.multiplyToRef(this.scratchPivotOffset, this.scratchTemp);
    this.scratchTemp.multiplyToRef(this.scratchRotY, this.scratchFinal);
    this.scratchFinal.multiplyToRef(this.scratchTrans, this.scratchFinal);
  }

  private syncHoverProxy(inst: VatMinionInstance, vatFrame: number): void {
    const meshes = this.activeHoverMeshes;
    if (!meshes || meshes.length === 0) return;

    const tmpl = inst.template;
    const skel = this.ensureHoverSkeleton(tmpl.totalBones);
    const rowOffset = vatFrame * tmpl.strideFloats;
    const data = tmpl.vatData;
    for (let b = 0; b < tmpl.totalBones; b++) {
      const mat = this.hoverBoneMats[b]!;
      Matrix.FromArrayToRef(data, rowOffset + b * 16, mat);
      skel.bones[b]!.updateMatrix(mat, false, true);
    }
    skel.prepare(true);

    this.computeInstanceMatrix(inst);
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i]!;
      if (!m.isDisposed()) {
        const rq = m.rotationQuaternion ?? Quaternion.Identity();
        m.rotationQuaternion = rq;
        this.scratchFinal.decompose(m.scaling, rq, m.position);
        m.computeWorldMatrix(true);
      }
    }
  }

  /**
   * Activates a single animated non-instanced proxy mesh for the hovered VAT minion
   * so Babylon's HighlightLayer can render a crisp silhouette outline around it.
   */
  public setHoveredPickerMesh(pickerMesh: Mesh | null): Mesh[] | null {
    if (!pickerMesh || this.isDisposed || this.scene.isDisposed) {
      this.clearHoverProxy();
      return null;
    }
    const inst = this.pickerToInstance.get(pickerMesh);
    if (!inst || inst.disposed || inst.rootMesh.isDisposed() || !inst.rootMesh.isEnabled()) {
      this.clearHoverProxy();
      return null;
    }
    if (this.hoveredInstance === inst && this.activeHoverMeshes) {
      return this.activeHoverMeshes;
    }

    this.clearHoverProxy();
    const proxyMeshes = this.ensureHoverProxy(inst.template, inst.team);
    if (proxyMeshes.length === 0) return null;

    this.hoveredInstance = inst;
    this.activeHoverMeshes = proxyMeshes;
    for (const m of proxyMeshes) {
      if (!m.isDisposed()) m.setEnabled(true);
    }
    const vatFrame = inst.activeHandle ? inst.activeHandle.getAbsoluteVatFrame() : 0;
    this.syncHoverProxy(inst, vatFrame);
    return proxyMeshes;
  }

  /**
   * Advances active VAT clip clocks, frustum-culls off-screen minions, packs
   * thin-instance buffers for visible minions, and updates camera-local shadow proxies.
   */
  public stepAndFlush(dt: number, cameraFocusX?: number, cameraFocusZ?: number): void {
    if (this.isDisposed || this.scene.isDisposed) return;

    if (
      this.hoveredInstance &&
      (this.hoveredInstance.disposed ||
        this.hoveredInstance.rootMesh.isDisposed() ||
        !this.hoveredInstance.rootMesh.isEnabled() ||
        !this.hoveredInstance.rootMesh.isPickable)
    ) {
      this.clearHoverProxy();
    }

    const hasFocus = cameraFocusX !== undefined && cameraFocusZ !== undefined;
    const planes = this.scene.frustumPlanes;
    const useFrustum = hasFocus && planes != null && planes.length >= 6;
    let n0x = 0, n0y = 0, n0z = 0, d0 = 0;
    let n1x = 0, n1y = 0, n1z = 0, d1 = 0;
    let n2x = 0, n2y = 0, n2z = 0, d2 = 0;
    let n3x = 0, n3y = 0, n3z = 0, d3 = 0;
    let n4x = 0, n4y = 0, n4z = 0, d4 = 0;
    let n5x = 0, n5y = 0, n5z = 0, d5 = 0;
    if (useFrustum) {
      const p0 = planes[0]!, p1 = planes[1]!, p2 = planes[2]!;
      const p3 = planes[3]!, p4 = planes[4]!, p5 = planes[5]!;
      n0x = p0.normal.x; n0y = p0.normal.y; n0z = p0.normal.z; d0 = p0.d;
      n1x = p1.normal.x; n1y = p1.normal.y; n1z = p1.normal.z; d1 = p1.d;
      n2x = p2.normal.x; n2y = p2.normal.y; n2z = p2.normal.z; d2 = p2.d;
      n3x = p3.normal.x; n3y = p3.normal.y; n3z = p3.normal.z; d3 = p3.d;
      n4x = p4.normal.x; n4y = p4.normal.y; n4z = p4.normal.z; d4 = p4.d;
      n5x = p5.normal.x; n5y = p5.normal.y; n5z = p5.normal.z; d5 = p5.d;
    }

    const FRUSTUM_MARGIN = -2.2;
    const SHADOW_RANGE_SQ = 38 * 38;
    const ANIM_STEP_RANGE_SQ = 44 * 44;

    this.activeShadowMeshes.length = 0;
    let sigTotal = 0;
    let sigPosHash = 0;

    for (const tmpl of this.templates.values()) {
      const shadowProxy = tmpl.shadowProxy;
      const totalTemplateCount = tmpl.batches.blue.instances.size + tmpl.batches.red.instances.size;
      if (totalTemplateCount > shadowProxy.capacity) {
        const nextCap = Math.max(totalTemplateCount, shadowProxy.capacity * 2);
        shadowProxy.capacity = nextCap;
        shadowProxy.matrixBuffer = new Float32Array(nextCap * 16);
        shadowProxy.mesh.thinInstanceSetBuffer('matrix', shadowProxy.matrixBuffer, 16, false);
      }
      let shadowIdx = 0;

      for (const team of ['blue', 'red'] as const) {
        const batch = tmpl.batches[team];
        const count = batch.instances.size;
        if (count === 0) {
          if (batch.visibleCount !== 0) {
            batch.visibleCount = 0;
            for (const bm of batch.meshes) {
              bm.mesh.thinInstanceCount = 0;
              bm.mesh.setEnabled(false);
            }
          }
          continue;
        }

        // Grow thin-instance typed arrays if needed
        const firstMesh = batch.meshes[0];
        if (!firstMesh) continue;
        if (count > firstMesh.capacity) {
          const nextCap = Math.max(count, firstMesh.capacity * 2);
          for (const bm of batch.meshes) {
            bm.capacity = nextCap;
            bm.matrixBuffer = new Float32Array(nextCap * 16);
            bm.vatBuffer = new Float32Array(nextCap * 4);
            bm.mesh.thinInstanceSetBuffer('matrix', bm.matrixBuffer, 16, false);
            bm.mesh.thinInstanceSetBuffer('bakedVertexAnimationSettingsInstanced', bm.vatBuffer, 4, false);
          }
        }

        let visibleIdx = 0;
        for (const inst of batch.instances) {
          if (inst.disposed || inst.rootMesh.isDisposed() || !inst.rootMesh.isEnabled()) {
            continue;
          }

          const pos = inst.rootMesh.position;
          const dx = hasFocus ? pos.x - cameraFocusX : 0;
          const dz = hasFocus ? pos.z - cameraFocusZ : 0;
          const distSq = dx * dx + dz * dz;
          const isHovered = inst === this.hoveredInstance;

          let inFrustum = true;
          if (useFrustum && !isHovered) {
            const px = pos.x;
            const py = pos.y + 0.5;
            const pz = pos.z;
            if (
              n0x * px + n0y * py + n0z * pz + d0 < FRUSTUM_MARGIN ||
              n1x * px + n1y * py + n1z * pz + d1 < FRUSTUM_MARGIN ||
              n2x * px + n2y * py + n2z * pz + d2 < FRUSTUM_MARGIN ||
              n3x * px + n3y * py + n3z * pz + d3 < FRUSTUM_MARGIN ||
              n4x * px + n4y * py + n4z * pz + d4 < FRUSTUM_MARGIN ||
              n5x * px + n5y * py + n5z * pz + d5 < FRUSTUM_MARGIN
            ) {
              inFrustum = false;
            }
          }

          const inShadowRange = !hasFocus || distSq <= SHADOW_RANGE_SQ;
          if (!inFrustum && !inShadowRange && distSq > ANIM_STEP_RANGE_SQ) {
            continue;
          }

          let vatFrame = 0;
          if (inFrustum || isHovered) {
            // Advance playing clip frame (EntityAnimationController manages state & speedRatio)
            let chosen = inst.activeHandle;
            let bestWeight = chosen?.weight ?? -1;
            for (let h = 0; h < inst.handles.length; h++) {
              const handle = inst.handles[h]!;
              if (handle.isPlaying && handle.speedRatio !== 0) {
                handle.localFrame += dt * handle.fps * handle.speedRatio;
                if (handle.localFrame >= handle.to) {
                  if (handle.loop) {
                    handle.localFrame = handle.localFrame % Math.max(1, handle.to);
                  } else {
                    handle.localFrame = handle.to;
                    handle.isPlaying = false;
                  }
                }
              }
              if (handle.weight > bestWeight) {
                bestWeight = handle.weight;
                chosen = handle;
              }
            }
            inst.activeHandle = chosen;
            vatFrame = chosen ? chosen.getAbsoluteVatFrame() : 0;
          }

          if (isHovered) {
            this.syncHoverProxy(inst, vatFrame);
            if (this.activeHoverMeshes && this.activeHoverMeshes[0] && !this.activeHoverMeshes[0].isDisposed()) {
              this.activeShadowMeshes.push(this.activeHoverMeshes[0]);
            }
            sigPosHash = (sigPosHash + Math.round((pos.x + pos.z) * 8) + (vatFrame >> 1)) | 0;
            sigTotal++;
            continue;
          }

          if (inShadowRange) {
            const yaw = inst.rootMesh.rotation.y;
            const cos = Math.cos(yaw);
            const sin = Math.sin(yaw);
            const sOff = shadowIdx * 16;
            const buf = shadowProxy.matrixBuffer;
            buf[sOff] = cos;
            buf[sOff + 1] = 0;
            buf[sOff + 2] = -sin;
            buf[sOff + 3] = 0;
            buf[sOff + 4] = 0;
            buf[sOff + 5] = 1;
            buf[sOff + 6] = 0;
            buf[sOff + 7] = 0;
            buf[sOff + 8] = sin;
            buf[sOff + 9] = 0;
            buf[sOff + 10] = cos;
            buf[sOff + 11] = 0;
            buf[sOff + 12] = pos.x;
            buf[sOff + 13] = pos.y - inst.yOffsetMeters;
            buf[sOff + 14] = pos.z;
            buf[sOff + 15] = 1;
            shadowIdx++;
            sigPosHash = (sigPosHash + Math.round((pos.x + pos.z) * 8)) | 0;
            sigTotal++;
          }

          if (!inFrustum) continue;

          this.computeInstanceMatrix(inst);

          const mOff = visibleIdx * 16;
          const vOff = visibleIdx * 4;
          for (let b = 0; b < batch.meshes.length; b++) {
            const bm = batch.meshes[b]!;
            bm.matrixBuffer.set(this.scratchFinal.m, mOff);
            bm.vatBuffer[vOff] = vatFrame;
            bm.vatBuffer[vOff + 1] = vatFrame;
            bm.vatBuffer[vOff + 2] = 0;
            bm.vatBuffer[vOff + 3] = 0;
          }

          visibleIdx++;
        }

        batch.visibleCount = visibleIdx;
        for (let b = 0; b < batch.meshes.length; b++) {
          const bm = batch.meshes[b]!;
          if (visibleIdx > 0) {
            bm.mesh.thinInstanceCount = visibleIdx;
            bm.mesh.thinInstanceBufferUpdated('matrix');
            bm.mesh.thinInstanceBufferUpdated('bakedVertexAnimationSettingsInstanced');
            if (!bm.mesh.isEnabled()) bm.mesh.setEnabled(true);
          } else {
            bm.mesh.thinInstanceCount = 0;
            if (bm.mesh.isEnabled()) bm.mesh.setEnabled(false);
          }
        }
      }

      shadowProxy.visibleCount = shadowIdx;
      if (shadowIdx > 0) {
        shadowProxy.mesh.thinInstanceCount = shadowIdx;
        shadowProxy.mesh.thinInstanceBufferUpdated('matrix');
        if (!shadowProxy.mesh.isEnabled()) shadowProxy.mesh.setEnabled(true);
        this.activeShadowMeshes.push(shadowProxy.mesh);
      } else {
        shadowProxy.mesh.thinInstanceCount = 0;
        if (shadowProxy.mesh.isEnabled()) shadowProxy.mesh.setEnabled(false);
      }
    }

    this.lastShadowSigCount = sigTotal;
    this.lastShadowSigPosHash = sigPosHash;
  }

  private clearHoverProxy(): void {
    this.hoveredInstance = null;
    if (this.activeHoverMeshes) {
      for (const m of this.activeHoverMeshes) {
        if (!m.isDisposed()) m.setEnabled(false);
      }
      this.activeHoverMeshes = null;
    }
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.clearHoverProxy();
    this.pickerToInstance.clear();
    for (const tmpl of this.templates.values()) {
      for (const team of ['blue', 'red'] as const) {
        const batch = tmpl.batches[team];
        if (batch.hoverProxy) {
          for (const m of batch.hoverProxy.meshes) m.dispose(false, false);
          for (const mat of batch.hoverProxy.materials) mat.dispose(false, false);
          batch.hoverProxy = undefined;
        }
        for (const bm of batch.meshes) {
          bm.mesh.dispose(false, false);
        }
        batch.instances.clear();
      }
      tmpl.shadowProxy.mesh.dispose(false, false);
      tmpl.vatManager.dispose(false);
      tmpl.vatTexture.dispose();
      for (const mat of tmpl.materials) {
        mat.dispose(true, false);
      }
    }
    this.templates.clear();
    this.hoverSkeleton?.dispose();
    this.hoverSkeleton = null;
    this.hoverBoneMats.length = 0;
    this.dummySkeleton.dispose();
  }
}
