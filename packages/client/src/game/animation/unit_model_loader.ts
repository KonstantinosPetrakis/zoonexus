import '@babylonjs/loaders/glTF';
import { GLTFLoaderAnimationStartMode } from '@babylonjs/loaders/glTF';
import {
  AbstractMesh,
  AnimationGroup,
  AssetContainer,
  BoundingInfo,
  Color3,
  InstancedMesh,
  Material,
  Matrix,
  Mesh,
  MultiMaterial,
  Node,
  PBRMaterial,
  Quaternion,
  Scene,
  SceneLoader,
  Skeleton,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexBuffer,
} from '@babylonjs/core';
import { AnimationGroupLike } from './entity_animation_controller';
import { MinionVatRenderer } from './minion_vat_renderer';
import {
  bakeAlbedoAndOrmLutIntoMesh,
  configureUnitLighting,
  createOrmLutPbrMaterial,
  ensureMeshIndexed,
  hasMaterialEmissive,
  isUntexturedOpaquePbr,
  weldAndIndexMesh,
} from './orm_lut';
import { UnitModelSpec } from './unit_model_registry';
import {
  getRedTeamHexForMaterial,
  isTeamMaterialName,
  remapEmissiveHue,
  splitAssetPath,
} from './team_material_utils';

export interface InstantiatedWheelNode {
  node: TransformNode;
  radiusMeters: number;
}

export interface InstantiatedUnitModel {
  rootMesh: Mesh;
  meshes: Mesh[];
  animationGroups: AnimationGroup[];
  clipsByName: Map<string, AnimationGroupLike>;
  spec: UnitModelSpec;
  muzzleNode?: TransformNode;
  socketNodes?: Record<string, TransformNode>;
  wheelNodes?: InstantiatedWheelNode[];
  isVatInstanced?: boolean;
  dispose: () => void;
}

function cloneRecoloredTeamMaterial(source: Material, team: 'red'): Material {
  if (!isTeamMaterialName(source.name)) return source;
  const hex = getRedTeamHexForMaterial(source.name);
  const targetSrgb = Color3.FromHexString(hex);
  const targetLinear = targetSrgb.toLinearSpace();
  const cloned = source.clone(`${source.name}_${team}_${source.uniqueId}`) ?? source;

  if (cloned instanceof PBRMaterial) {
    cloned.albedoColor = targetLinear.clone();
    const nextEmissive = remapEmissiveHue(cloned.emissiveColor, targetLinear);
    if (nextEmissive) {
      cloned.emissiveColor = nextEmissive;
    }
  } else if (cloned instanceof StandardMaterial) {
    cloned.diffuseColor = targetSrgb.clone();
    const nextEmissive = remapEmissiveHue(cloned.emissiveColor, targetSrgb);
    if (nextEmissive) {
      cloned.emissiveColor = nextEmissive;
    }
  }
  configureUnitMaterial(cloned);
  return cloned;
}

function stripInstancePrefix(name: string, instancePrefix: string): string {
  const lower = name.trim().toLowerCase();
  const prefix = `${instancePrefix.toLowerCase()}_`;
  return lower.startsWith(prefix) ? lower.slice(prefix.length) : lower;
}

export function indexAnimationGroups<T extends { name: string }>(
  groups: readonly T[],
  instancePrefix: string
): Map<string, T> {
  const map = new Map<string, T>();
  const prefix = `${instancePrefix.toLowerCase()}_`;
  for (const group of groups) {
    const normalized = group.name.trim().toLowerCase();
    if (!map.has(normalized)) {
      map.set(normalized, group);
    }
    if (normalized.startsWith(prefix)) {
      const clipName = normalized.slice(prefix.length);
      if (clipName && !map.has(clipName)) {
        map.set(clipName, group);
      }
    }
  }
  return map;
}

function isBakeableUntexturedPbr(mat: Material | null, mesh: Mesh): mat is PBRMaterial {
  if (mat && isTeamMaterialName(mat.name)) return false;
  return isUntexturedOpaquePbr(mat, mesh);
}

function getBakedBucketKey(mat: PBRMaterial): string {
  const bfc = mat.backFaceCulling ? 1 : 0;
  if (!hasMaterialEmissive(mat)) {
    return `orm|${bfc}`;
  }
  const em = mat.emissiveColor;
  const er = Math.round(em.r * 20) / 20;
  const eg = Math.round(em.g * 20) / 20;
  const eb = Math.round(em.b * 20) / 20;
  const ei = Math.round(mat.emissiveIntensity * 10) / 10;
  return `em|${er},${eg},${eb},${ei}|${bfc}`;
}

function normalizeColorBufferStride4(mesh: Mesh): void {
  const count = mesh.getTotalVertices();
  if (count <= 0) return;
  const vb = mesh.getVertexBuffer(VertexBuffer.ColorKind);
  if (!vb) {
    const rgba = new Float32Array(count * 4);
    rgba.fill(1);
    mesh.setVerticesData(VertexBuffer.ColorKind, rgba, false, 4);
    return;
  }
  if (vb.getSize() === 4) return;
  const existing = mesh.getVerticesData(VertexBuffer.ColorKind);
  if (!existing) return;
  const rgba = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const s = i * 3;
    const o = i * 4;
    rgba[o] = existing[s]!;
    rgba[o + 1] = existing[s + 1]!;
    rgba[o + 2] = existing[s + 2]!;
    rgba[o + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, rgba, false, 4);
}

function hasAnyTexture(mat: Material): boolean {
  if (!(mat instanceof PBRMaterial)) return true;
  return Boolean(
    mat.albedoTexture ||
      mat.bumpTexture ||
      mat.metallicTexture ||
      mat.emissiveTexture ||
      mat.ambientTexture ||
      mat.opacityTexture
  );
}

function padMeshBounds(mesh: Mesh, padMeters: number): void {
  const info = mesh.getBoundingInfo();
  const min = info.boundingBox.minimum.subtract(new Vector3(padMeters, padMeters, padMeters));
  const max = info.boundingBox.maximum.add(new Vector3(padMeters, padMeters, padMeters));
  mesh.setBoundingInfo(new BoundingInfo(min, max));
}

function getValueDistance(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
  if (a instanceof Vector3 && b instanceof Vector3) {
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
  }
  if (a instanceof Quaternion && b instanceof Quaternion) {
    const dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
    return 1 - Math.abs(dot);
  }
  return Infinity;
}

/**
 * Removes constant no-op animation channels (e.g. fixed bone scaling=(1,1,1)
 * or static local positions) that never vary in ANY clip and match bind pose.
 */
function pruneConstantAnimationChannels(container: AssetContainer): void {
  const varyingChannels = new Set<string>();
  const channelKey = (target: object, prop: string): string => {
    const id = 'uniqueId' in target && typeof target.uniqueId === 'number' ? target.uniqueId : 0;
    return `${id}:${prop}`;
  };

  for (const group of container.animationGroups) {
    for (const ta of group.targetedAnimations) {
      if (!ta.target || typeof ta.target !== 'object') continue;
      const keys = ta.animation.getKeys();
      if (keys.length === 0) continue;
      const first = keys[0]!.value;
      const prop = ta.animation.targetProperty;
      let isConstant = true;
      for (let i = 1; i < keys.length; i++) {
        if (getValueDistance(keys[i]!.value, first) > 1e-4) {
          isConstant = false;
          break;
        }
      }
      if (!isConstant) {
        varyingChannels.add(channelKey(ta.target, prop));
        continue;
      }
      // Also keep if constant value differs from node's bind pose
      const bindVal =
        prop in ta.target ? Reflect.get(ta.target, prop) : undefined;
      if (bindVal === undefined || getValueDistance(first, bindVal) > 1e-3) {
        varyingChannels.add(channelKey(ta.target, prop));
      }
    }
  }

  for (const group of container.animationGroups) {
    const list = group.targetedAnimations;
    for (let i = list.length - 1; i >= 0; i--) {
      const ta = list[i]!;
      if (!ta.target || typeof ta.target !== 'object') continue;
      if (!varyingChannels.has(channelKey(ta.target, ta.animation.targetProperty))) {
        list.splice(i, 1);
      }
    }
  }
}

function configureUnitMaterial(mat: Material): void {
  configureUnitLighting(mat, 4);
}

/**
 * Compacts sculpt/accessory-heavy GLB containers once at preload time:
 * - Bakes untextured opaque non-team PBR albedoColor into vertex COLOR_0
 * - Merges rigid meshes sharing (nearestAnimatedAncestor, material)
 * - Merges skinned meshes sharing (skeleton, parent, material)
 * Preserves wheel/recoil/muzzle/skeleton nodes and team_trim / team_accent slots.
 */
function compactUnitAssetContainer(
  container: AssetContainer,
  spec: UnitModelSpec,
  scene: Scene
): void {
  pruneConstantAnimationChannels(container);
  const activeMeshes = container.meshes.filter(
    (m): m is Mesh => m instanceof Mesh && !(m instanceof InstancedMesh) && m.getTotalVertices() > 0
  );
  if (activeMeshes.length <= 6) {
    for (const mat of container.materials) configureUnitMaterial(mat);
    return;
  }

  const protectedNodes = new Set<Node>();
  for (const group of container.animationGroups) {
    for (const ta of group.targetedAnimations) {
      if (ta.target instanceof Node) {
        protectedNodes.add(ta.target);
      }
    }
  }
  for (const skel of container.skeletons) {
    for (const bone of skel.bones) {
      const tn = bone.getTransformNode();
      if (tn) protectedNodes.add(tn);
    }
  }
  const specialNames = new Set<string>(
    [...(spec.muzzleNodeNames ?? []), ...(spec.wheelNodes?.map((w) => w.name) ?? [])].map((n) =>
      n.toLowerCase()
    )
  );
  for (const node of container.transformNodes) {
    if (specialNames.has(node.name.trim().toLowerCase())) {
      protectedNodes.add(node);
    }
  }

  // Ensure world matrices in container are up to date for rigid baking
  for (const root of container.rootNodes) {
    root.computeWorldMatrix(true);
  }
  for (const m of activeMeshes) {
    m.computeWorldMatrix(true);
  }

  const bucketMaterials = new Map<string, PBRMaterial>();
  for (const m of activeMeshes) {
    if (!m.material) continue;
    if (m.material instanceof MultiMaterial) continue;
    if (isBakeableUntexturedPbr(m.material, m)) {
      const srcMat = m.material;
      bakeAlbedoAndOrmLutIntoMesh(m, srcMat.albedoColor, srcMat.metallic ?? 0, srcMat.roughness ?? 1);
      const bucketKey = getBakedBucketKey(srcMat);
      let canonical = bucketMaterials.get(bucketKey);
      if (!canonical) {
        canonical = createOrmLutPbrMaterial(
          `baked_${spec.id}_${bucketMaterials.size}`,
          scene,
          srcMat.backFaceCulling,
          4
        );
        canonical.emissiveColor = srcMat.emissiveColor.clone();
        canonical.emissiveIntensity = srcMat.emissiveIntensity;
        configureUnitMaterial(canonical);
        bucketMaterials.set(bucketKey, canonical);
        scene.removeMaterial(canonical);
        container.materials.push(canonical);
      }
      m.material = canonical;
    } else if (isTeamMaterialName(m.material.name)) {
      normalizeColorBufferStride4(m);
      if (!hasAnyTexture(m.material)) {
        if (m.isVerticesDataPresent(VertexBuffer.UVKind)) m.removeVerticesData(VertexBuffer.UVKind);
        if (m.isVerticesDataPresent(VertexBuffer.UV2Kind)) m.removeVerticesData(VertexBuffer.UV2Kind);
        if (m.isVerticesDataPresent(VertexBuffer.TangentKind)) m.removeVerticesData(VertexBuffer.TangentKind);
      }
    }
  }

  const findMergeAnchor = (mesh: Mesh): Node | null => {
    let cur: Node | null = mesh.parent;
    while (cur) {
      if (protectedNodes.has(cur)) return cur;
      cur = cur.parent;
    }
    return mesh.parent;
  };

  // Group rigid meshes by (anchorNode, material, sideOrientation) and skinned meshes by (parent, skeleton, material, sideOrientation)
  const rigidGroups = new Map<
    string,
    { anchor: Node | null; mat: Material; sideOrientation: number | null; meshes: Mesh[] }
  >();
  const skinnedGroups = new Map<
    string,
    { parent: Node | null; skel: Skeleton; mat: Material; sideOrientation: number | null; meshes: Mesh[] }
  >();

  for (const m of activeMeshes) {
    ensureMeshIndexed(m);
    const mat = m.material;
    if (!mat || mat instanceof MultiMaterial) continue;
    // Never merge a mesh that itself is directly animated or referenced
    if (protectedNodes.has(m)) continue;

    const sideOri = m.overrideMaterialSideOrientation;
    if (m.skeleton) {
      // Only merge skinned meshes with standard 4-bone weights and non-extra attributes
      if (m.isVerticesDataPresent(VertexBuffer.MatricesIndicesExtraKind)) continue;
      const key = `${m.parent?.uniqueId ?? 0}:${m.skeleton.uniqueId}:${mat.uniqueId}:${sideOri ?? 'n'}`;
      let grp = skinnedGroups.get(key);
      if (!grp) {
        grp = { parent: m.parent, skel: m.skeleton, mat, sideOrientation: sideOri, meshes: [] };
        skinnedGroups.set(key, grp);
      }
      grp.meshes.push(m);
    } else {
      const anchor = findMergeAnchor(m);
      const key = `${anchor?.uniqueId ?? 0}:${mat.uniqueId}:${sideOri ?? 'n'}`;
      let grp = rigidGroups.get(key);
      if (!grp) {
        grp = { anchor, mat, sideOrientation: sideOri, meshes: [] };
        rigidGroups.set(key, grp);
      }
      grp.meshes.push(m);
    }
  }

  const removeMeshFromContainer = (dead: Mesh): void => {
    const idx = container.meshes.indexOf(dead);
    if (idx >= 0) container.meshes.splice(idx, 1);
    const rootIdx = container.rootNodes.indexOf(dead);
    if (rootIdx >= 0) container.rootNodes.splice(rootIdx, 1);
  };

  // 1. Merge rigid groups
  for (const grp of rigidGroups.values()) {
    if (grp.meshes.length < 2) continue;
    const anchorInv = grp.anchor
      ? grp.anchor.getWorldMatrix().clone().invert()
      : Matrix.Identity();

    const prepared: Mesh[] = [];
    for (const m of grp.meshes) {
      const rel = m.getWorldMatrix().multiply(anchorInv);
      if (rel.determinant() <= 0) continue; // preserve odd-parity meshes separately
      m.parent = null;
      m.position.set(0, 0, 0);
      m.rotationQuaternion = null;
      m.rotation.set(0, 0, 0);
      m.scaling.set(1, 1, 1);
      m.bakeTransformIntoVertices(rel);
      m.computeWorldMatrix(true);
      prepared.push(m);
    }
    if (prepared.length < 2) {
      for (const m of prepared) {
        m.parent = grp.anchor;
        m.computeWorldMatrix(true);
      }
      continue;
    }

    const merged = Mesh.MergeMeshes(prepared, true, true, undefined, false, false);
    if (merged) {
      merged.name = `merged_rigid_${spec.id}_${container.meshes.length}`;
      merged.material = grp.mat;
      if (grp.sideOrientation !== null) {
        merged.overrideMaterialSideOrientation = grp.sideOrientation;
      }
      merged.parent = grp.anchor;
      scene.removeMesh(merged);
      if (!grp.anchor) container.rootNodes.push(merged);
      container.meshes.push(merged);
      for (const src of prepared) removeMeshFromContainer(src);
    } else {
      for (const src of prepared) {
        src.parent = grp.anchor;
        src.computeWorldMatrix(true);
      }
    }
  }

  // 2. Merge skinned groups in parent-local bind space (detach parent before MergeMeshes
  // so Armature/root transforms are NOT baked into skinned vertices).
  for (const grp of skinnedGroups.values()) {
    if (grp.meshes.length < 2) continue;
    const parentInv = grp.parent
      ? grp.parent.getWorldMatrix().clone().invert()
      : Matrix.Identity();
    const compatible: Mesh[] = [];
    for (const m of grp.meshes) {
      const rel = m.getWorldMatrix().multiply(parentInv);
      if (rel.determinant() <= 0) continue;
      m.parent = null;
      m.position.set(0, 0, 0);
      m.rotationQuaternion = null;
      m.rotation.set(0, 0, 0);
      m.scaling.set(1, 1, 1);
      if (!rel.isIdentity()) {
        m.bakeTransformIntoVertices(rel);
      }
      m.computeWorldMatrix(true);
      compatible.push(m);
    }
    if (compatible.length < 2) {
      for (const m of compatible) {
        m.parent = grp.parent;
        m.computeWorldMatrix(true);
      }
      continue;
    }

    const merged = Mesh.MergeMeshes(compatible, true, true, undefined, false, false);
    if (merged) {
      merged.name = `merged_skinned_${spec.id}_${container.meshes.length}`;
      merged.material = grp.mat;
      if (grp.sideOrientation !== null) {
        merged.overrideMaterialSideOrientation = grp.sideOrientation;
      }
      merged.skeleton = grp.skel;
      merged.parent = grp.parent;
      scene.removeMesh(merged);
      if (!grp.parent) container.rootNodes.push(merged);
      padMeshBounds(merged, 0);
      container.meshes.push(merged);
      for (const src of compatible) removeMeshFromContainer(src);
    } else {
      for (const src of compatible) {
        src.parent = grp.parent;
        src.computeWorldMatrix(true);
      }
    }
  }

  // Prune empty non-protected child TransformNodes so instantiate doesn't clone 300+ dead nodes
  for (let i = container.transformNodes.length - 1; i >= 0; i--) {
    const tn = container.transformNodes[i]!;
    if (protectedNodes.has(tn) || container.rootNodes.includes(tn)) continue;
    if (tn.getChildren(undefined, true).length === 0) {
      container.transformNodes.splice(i, 1);
      tn.dispose();
    }
  }

  // Weld duplicate vertices into indexed geometry, dispose unused materials, and configure materials
  const usedMaterials = new Set<Material>();
  for (const m of container.meshes) {
    if (m instanceof Mesh && !(m instanceof InstancedMesh) && m.getTotalVertices() > 0) {
      weldAndIndexMesh(m);
    }
    if (m.material) {
      if (m.material instanceof MultiMaterial) {
        for (const sub of m.material.subMaterials) if (sub) usedMaterials.add(sub);
      } else {
        usedMaterials.add(m.material);
      }
    }
  }
  for (let i = container.materials.length - 1; i >= 0; i--) {
    const mat = container.materials[i]!;
    if (!usedMaterials.has(mat)) {
      container.materials.splice(i, 1);
      mat.dispose(true, false);
    } else {
      configureUnitMaterial(mat);
    }
  }
}

async function precompileContainerMaterials(container: AssetContainer): Promise<void> {
  const compiled = new Set<string>();
  const jobs: Promise<void>[] = [];
  for (const mesh of container.meshes) {
    const mat = mesh.material;
    if (!mat || mesh.getTotalVertices() <= 0) continue;
    const key = `${mat.uniqueId}:${mesh.skeleton ? 1 : 0}`;
    if (compiled.has(key)) continue;
    compiled.add(key);
    jobs.push(
      mat.forceCompilationAsync(mesh, { useInstances: false }).catch(() => {
        // Ignore shader compile failures if scene is disposing.
      })
    );
  }
  await Promise.all(jobs);
}

/**
 * Loads each unit GLB once into an AssetContainer and instantiates independent
 * rigged/animated copies per entity so shared champions/minions never share bone poses.
 */
export class UnitModelLoader {
  private readonly containers = new Map<string, AssetContainer>();
  private readonly loading = new Map<string, Promise<AssetContainer | null>>();
  private readonly teamMaterialCache = new Map<string, Material>();
  private readonly teamTintPaths = new Set<string>();
  private readonly minionVat: MinionVatRenderer;
  private materialsFrozen = false;
  private isDisposed = false;

  constructor(private readonly scene: Scene) {
    this.minionVat = new MinionVatRenderer(scene);
  }

  public async preload(
    specs: readonly UnitModelSpec[],
    abortSignal?: AbortSignal,
    onProgress?: (completed: number, total: number) => void
  ): Promise<void> {
    const teamTintPaths = new Set<string>();
    const specByPath = new Map<string, UnitModelSpec>();
    for (const spec of specs) {
      if (!specByPath.has(spec.glbPath)) {
        specByPath.set(spec.glbPath, spec);
      }
      if (spec.useTeamMaterialTinting) {
        teamTintPaths.add(spec.glbPath);
      }
    }
    const entries = Array.from(specByPath.entries());
    const total = entries.length;
    let completed = 0;
    onProgress?.(0, total);
    await Promise.all(
      entries.map(([glbPath, spec]) =>
        this.loadContainer(glbPath, spec, teamTintPaths.has(glbPath), abortSignal).finally(() => {
          completed += 1;
          onProgress?.(completed, total);
        })
      )
    );
  }

  public setMaterialsFrozen(frozen: boolean): void {
    this.materialsFrozen = frozen;
    const toggle = (mat: Material) => {
      if (frozen) mat.freeze();
      else mat.unfreeze();
    };
    for (const container of this.containers.values()) {
      for (const mat of container.materials) toggle(mat);
    }
    for (const mat of this.teamMaterialCache.values()) {
      toggle(mat);
    }
    this.minionVat.setMaterialsFrozen(frozen);
  }

  public stepAndFlushVat(dt: number, cameraFocusX?: number, cameraFocusZ?: number): void {
    this.minionVat.stepAndFlush(dt, cameraFocusX, cameraFocusZ);
  }

  public getPrewarmMeshes(): {
    unitMeshes: AbstractMesh[];
    unitMaterialPairs: Array<{ material: Material; mesh: AbstractMesh; stealth?: boolean }>;
    championStealthMeshes: AbstractMesh[];
    shadowAndOutlineMeshes: AbstractMesh[];
  } {
    const unitMeshes: AbstractMesh[] = [];
    const unitMaterialPairs: Array<{ material: Material; mesh: AbstractMesh; stealth?: boolean }> = [];
    const championStealthMeshes: AbstractMesh[] = [];
    const shadowAndOutlineMeshes: AbstractMesh[] = [];
    for (const [glbPath, container] of this.containers.entries()) {
      const isChampion = glbPath.includes('/champions/');
      const hasTeamTint = this.teamTintPaths.has(glbPath);
      for (const mesh of container.meshes) {
        if (mesh.isDisposed() || mesh.getTotalVertices() <= 0) continue;
        // Live spawned units set receiveShadows = true; match that before prewarmSceneShaders()
        // so skinned PBR shaders compile with SHADOW0/SHADOW1 at load time instead of mid-match.
        mesh.receiveShadows = true;
        unitMeshes.push(mesh);
        const isStealthCandidate = isChampion && Boolean(mesh.skeleton);
        if (isStealthCandidate) {
          championStealthMeshes.push(mesh);
        }
        if (hasTeamTint && mesh.material) {
          const mats =
            mesh.material instanceof MultiMaterial ? mesh.material.subMaterials : [mesh.material];
          for (const mat of mats) {
            if (!mat || !isTeamMaterialName(mat.name)) continue;
            const redMat = this.getOrCreateTeamMaterial(mat, 'red');
            if (redMat !== mat) {
              unitMaterialPairs.push({ material: redMat, mesh, stealth: isStealthCandidate });
            }
          }
        }
        shadowAndOutlineMeshes.push(mesh);
      }
    }
    this.minionVat.getPrewarmMeshes(shadowAndOutlineMeshes);
    return { unitMeshes, unitMaterialPairs, championStealthMeshes, shadowAndOutlineMeshes };
  }

  public setHoveredVatMesh(pickerMesh: Mesh | null): Mesh[] | null {
    return this.minionVat.setHoveredPickerMesh(pickerMesh);
  }

  public getActiveVatShadowMeshes(): readonly AbstractMesh[] {
    return this.minionVat.getActiveShadowMeshes();
  }

  public getVatShadowSigCount(): number {
    return this.minionVat.getShadowSigCount();
  }

  public getVatShadowSigPosHash(): number {
    return this.minionVat.getShadowSigPosHash();
  }

  public hasLoaded(glbPath: string): boolean {
    return this.minionVat.hasTemplate(glbPath) || this.containers.has(glbPath);
  }

  public getOrCreateTeamMaterial(source: Material, team?: 'blue' | 'red' | 'neutral'): Material {
    if (team !== 'red' || !isTeamMaterialName(source.name)) {
      return source;
    }
    const cacheKey = `${source.uniqueId}:red`;
    const cached = this.teamMaterialCache.get(cacheKey);
    if (cached) return cached;
    const cloned = cloneRecoloredTeamMaterial(source, 'red');
    this.teamMaterialCache.set(cacheKey, cloned);
    return cloned;
  }

  private ensureTeamVariants(container: AssetContainer): void {
    for (const mesh of container.meshes) {
      if (mesh.getTotalVertices() <= 0 || !mesh.material) continue;
      const mats =
        mesh.material instanceof MultiMaterial ? mesh.material.subMaterials : [mesh.material];
      for (const mat of mats) {
        if (!mat || !isTeamMaterialName(mat.name)) continue;
        this.getOrCreateTeamMaterial(mat, 'red');
      }
    }
  }

  private async precompileTeamVariants(container: AssetContainer): Promise<void> {
    const jobs: Promise<void>[] = [];
    const seen = new Set<string>();
    for (const mesh of container.meshes) {
      if (mesh.getTotalVertices() <= 0 || !mesh.material) continue;
      const mats =
        mesh.material instanceof MultiMaterial ? mesh.material.subMaterials : [mesh.material];
      for (const mat of mats) {
        if (!mat || !isTeamMaterialName(mat.name)) continue;
        const redMat = this.getOrCreateTeamMaterial(mat, 'red');
        const key = `${redMat.uniqueId}:${mesh.skeleton ? 1 : 0}`;
        if (seen.has(key)) continue;
        seen.add(key);
        jobs.push(
          redMat.forceCompilationAsync(mesh, { useInstances: false }).catch(() => {
            // Ignore shader compile failures if scene is disposing.
          })
        );
      }
    }
    await Promise.all(jobs);
  }

  private async loadContainer(
    glbPath: string,
    spec: UnitModelSpec,
    precompileTeamTint: boolean,
    abortSignal?: AbortSignal
  ): Promise<AssetContainer | null> {
    if (this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) return null;

    const existing = this.containers.get(glbPath);
    if (existing) return existing;

    const pending = this.loading.get(glbPath);
    if (pending) return pending;

    const loadPromise = (async (): Promise<AssetContainer | null> => {
      try {
        const { rootUrl, fileName } = splitAssetPath(glbPath);
        const pluginObserver = SceneLoader.OnPluginActivatedObservable.add((plugin) => {
          if (plugin.name === 'gltf' && 'animationStartMode' in plugin) {
            (plugin as { animationStartMode: GLTFLoaderAnimationStartMode }).animationStartMode =
              GLTFLoaderAnimationStartMode.NONE;
          }
        });
        let container: AssetContainer;
        try {
          container = await SceneLoader.LoadAssetContainerAsync(rootUrl, fileName, this.scene);
        } finally {
          SceneLoader.OnPluginActivatedObservable.remove(pluginObserver);
        }
        for (const group of container.animationGroups) {
          group.stop();
          group.weight = 0;
        }
        if (this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) {
          container.dispose();
          return null;
        }
        if (spec.id.startsWith('minion:')) {
          const bakedOk = await this.minionVat.buildTemplateFromContainer(container, spec);
          if (bakedOk) {
            container.dispose();
            return null;
          }
        }
        compactUnitAssetContainer(container, spec, this.scene);
        for (const mesh of container.meshes) {
          if (mesh.getTotalVertices() > 0) {
            mesh.receiveShadows = true;
          }
        }
        if (precompileTeamTint) {
          this.teamTintPaths.add(glbPath);
          this.ensureTeamVariants(container);
        }
        if (this.materialsFrozen) {
          await precompileContainerMaterials(container);
          if (precompileTeamTint) {
            await this.precompileTeamVariants(container);
          }
          if (this.isDisposed || this.scene.isDisposed || abortSignal?.aborted) {
            container.dispose();
            return null;
          }
          for (const mat of container.materials) {
            mat.freeze();
          }
          if (precompileTeamTint) {
            for (const mat of this.teamMaterialCache.values()) {
              mat.freeze();
            }
          }
        }
        this.containers.set(glbPath, container);
        return container;
      } catch (error) {
        console.warn(`[ZooNexus] Failed to load unit GLB ${glbPath}, using fallback mesh:`, error);
        return null;
      } finally {
        this.loading.delete(glbPath);
      }
    })();

    this.loading.set(glbPath, loadPromise);
    return loadPromise;
  }

  public instantiate(
    spec: UnitModelSpec,
    instancePrefix: string,
    yOffsetMeters: number,
    team?: 'blue' | 'red' | 'neutral'
  ): InstantiatedUnitModel | null {
    if (this.isDisposed || this.scene.isDisposed) return null;

    if (this.minionVat.hasTemplate(spec.glbPath)) {
      const vatInst = this.minionVat.instantiate(spec, instancePrefix, yOffsetMeters, team);
      if (vatInst) {
        return {
          rootMesh: vatInst.rootMesh,
          meshes: [],
          animationGroups: [],
          clipsByName: vatInst.clipsByName,
          spec,
          muzzleNode: vatInst.muzzleNode,
          isVatInstanced: true,
          dispose: vatInst.dispose,
        };
      }
    }

    const container = this.containers.get(spec.glbPath);
    if (!container) return null;

    const instantiated = container.instantiateModelsToScene(
      (sourceName) => `${instancePrefix}_${sourceName}`,
      false,
      { doNotInstantiate: true }
    );
    for (const group of instantiated.animationGroups) {
      group.stop();
      group.weight = 0;
    }

    const rootMesh = new Mesh(`unit_root_${instancePrefix}`, this.scene);
    rootMesh.isVisible = false;
    rootMesh.isPickable = false;

    const modelPivot = new TransformNode(`unit_pivot_${instancePrefix}`, this.scene);
    modelPivot.parent = rootMesh;
    if (spec.modelYawOffsetRad) {
      modelPivot.rotation.y = spec.modelYawOffsetRad;
    }

    const meshes: Mesh[] = [];
    const nodesByName = new Map<string, TransformNode>();
    let minY = Infinity;
    let maxY = -Infinity;

    for (const node of instantiated.rootNodes) {
      node.parent = modelPivot;
      if (node instanceof TransformNode) {
        nodesByName.set(stripInstancePrefix(node.name, instancePrefix), node);
      }
      if (node instanceof Mesh && node.getTotalVertices() > 0) {
        meshes.push(node);
      }
      for (const child of node.getDescendants(false)) {
        if (child instanceof TransformNode) {
          nodesByName.set(stripInstancePrefix(child.name, instancePrefix), child);
        }
        if (child instanceof Mesh && child.getTotalVertices() > 0) {
          meshes.push(child);
        }
      }
    }

    const applyTeamTint = Boolean(spec.useTeamMaterialTinting && team === 'red');
    rootMesh.computeWorldMatrix(true);
    modelPivot.computeWorldMatrix(true);
    for (const node of instantiated.rootNodes) {
      if (node instanceof TransformNode) {
        node.computeWorldMatrix(true);
      }
      for (const child of node.getDescendants(false)) {
        if (child instanceof TransformNode) {
          child.computeWorldMatrix(true);
        }
      }
    }
    for (const mesh of meshes) {
      mesh.isPickable = true;
      mesh.receiveShadows = true;
      mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
      if (applyTeamTint && mesh.material) {
        if (mesh.material instanceof MultiMaterial) {
          for (let i = 0; i < mesh.material.subMaterials.length; i++) {
            const sub = mesh.material.subMaterials[i];
            if (sub) {
              mesh.material.subMaterials[i] = this.getOrCreateTeamMaterial(sub, team);
            }
          }
        } else {
          mesh.material = this.getOrCreateTeamMaterial(mesh.material, team);
        }
      }
      mesh.computeWorldMatrix(true);
      const box = mesh.getBoundingInfo().boundingBox;
      if (box.minimumWorld.y < minY) minY = box.minimumWorld.y;
      if (box.maximumWorld.y > maxY) maxY = box.maximumWorld.y;
    }

    let scale = 1;
    if (Number.isFinite(minY) && Number.isFinite(maxY)) {
      const rawHeight = maxY - minY;
      if (spec.targetHeightMeters && rawHeight > 0.05) {
        scale = spec.targetHeightMeters / rawHeight;
        modelPivot.scaling = new Vector3(scale, scale, scale);
      }
      // Entity rootMesh sits at (yVisual + yOffsetMeters); shift feet (minY) onto terrain (yVisual).
      modelPivot.position.y = -yOffsetMeters - minY * scale;
    } else {
      modelPivot.position.y = -yOffsetMeters;
    }
    const localPad = 0.7 / Math.max(0.1, scale);
    for (const mesh of meshes) {
      if (mesh.skeleton) {
        padMeshBounds(mesh, localPad);
      }
    }

    let muzzleNode: TransformNode | undefined;
    if (spec.muzzleNodeNames) {
      for (const name of spec.muzzleNodeNames) {
        const found = nodesByName.get(name.toLowerCase());
        if (found) {
          muzzleNode = found;
          break;
        }
      }
    }

    let socketNodes: Record<string, TransformNode> | undefined;
    if (spec.socketNodeNames) {
      const resolvedSockets: Record<string, TransformNode> = {};
      for (const name of spec.socketNodeNames) {
        const found = nodesByName.get(name.toLowerCase());
        if (found) resolvedSockets[name] = found;
      }
      if (Object.keys(resolvedSockets).length > 0) {
        socketNodes = resolvedSockets;
      }
    }

    let wheelNodes: InstantiatedWheelNode[] | undefined;
    if (spec.wheelNodes) {
      const resolvedWheels: InstantiatedWheelNode[] = [];
      for (const cfg of spec.wheelNodes) {
        const found = nodesByName.get(cfg.name.toLowerCase());
        if (found) {
          resolvedWheels.push({
            node: found,
            radiusMeters: Math.max(0.05, cfg.radiusMeters * scale),
          });
        }
      }
      if (resolvedWheels.length > 0) {
        wheelNodes = resolvedWheels;
      }
    }

    for (const group of instantiated.animationGroups) {
      group.stop();
      group.weight = 0;
    }

    const dispose = (): void => {
      for (const group of instantiated.animationGroups) {
        group.stop();
        group.dispose();
      }
      for (const skeleton of instantiated.skeletons) {
        skeleton.dispose();
      }
      modelPivot.dispose(false, false);
    };

    return {
      rootMesh,
      meshes,
      animationGroups: instantiated.animationGroups,
      clipsByName: indexAnimationGroups(instantiated.animationGroups, instancePrefix),
      spec,
      muzzleNode,
      socketNodes,
      wheelNodes,
      dispose,
    };
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.minionVat.dispose();
    for (const mat of this.teamMaterialCache.values()) {
      mat.dispose(true, false);
    }
    this.teamMaterialCache.clear();
    this.teamTintPaths.clear();
    for (const container of this.containers.values()) {
      container.dispose();
    }
    this.containers.clear();
    this.loading.clear();
  }
}
