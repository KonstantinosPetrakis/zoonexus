import {
  AbstractMesh,
  AssetContainer,
  Axis,
  BakedVertexAnimationManager,
  Color3,
  Constants,
  InstancedMesh,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  MultiMaterial,
  Node,
  PBRMaterial,
  Quaternion,
  RawTexture,
  Scene,
  Skeleton,
  Space,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
} from '@babylonjs/core';
import { getEntityWorldMetrics } from '@zoonexus/shared';
import { AnimationGroupLike } from './entity_animation_controller';
import {
  bakeAlbedoAndOrmLutIntoMesh,
  configureUnitLighting,
  createOrmLutPbrMaterial,
  ensureMeshIndexed,
  hasMaterialEmissive,
  isUntexturedOpaquePbr,
  weldAndIndexMesh,
} from './orm_lut';
import {
  getRedTeamHexForMaterial,
  isTeamMaterialName,
  RED_TEAM_ACCENT_HEX,
  RED_TEAM_TRIM_HEX,
  remapEmissiveHue,
} from './team_material_utils';
import { UnitModelSpec } from './unit_model_registry';

const VAT_SAMPLE_FPS = 30;
const DEFAULT_BATCH_CAPACITY = 16;

export interface VatClipRange {
  name: string;
  startFrame: number;
  endFrame: number;
  frameCount: number;
  fps: number;
}

export interface VatBatchMesh {
  mesh: Mesh;
  matrixBuffer: Float32Array;
  vatBuffer: Float32Array;
  capacity: number;
}

export interface VatHoverProxy {
  meshes: Mesh[];
  materials: Material[];
}

export interface VatShadowProxy {
  mesh: Mesh;
  matrixBuffer: Float32Array;
  capacity: number;
  visibleCount: number;
}

export interface VatTeamBatch {
  meshes: VatBatchMesh[];
  instances: Set<VatMinionInstance>;
  visibleCount: number;
  hoverProxy?: VatHoverProxy;
}

export interface VatTemplate {
  spec: UnitModelSpec;
  vatTexture: RawTexture;
  vatManager: BakedVertexAnimationManager;
  vatData: Float32Array;
  totalBones: number;
  strideFloats: number;
  clipRanges: Map<string, VatClipRange>;
  /** Armature world matrix * pivot scale/yaw/minY offset (excluding per-entity -yOffsetMeters). */
  armatureAndScaleMatrix: Matrix;
  scale: number;
  minYScaled: number;
  muzzleOffset?: Vector3;
  visualRadius: number;
  visualHeight: number;
  batches: Record<'blue' | 'red', VatTeamBatch>;
  shadowProxy: VatShadowProxy;
  materials: Material[];
}

export interface VatClipHandleLike extends AnimationGroupLike {
  readonly vatStartFrame: number;
  readonly frameCount: number;
  readonly fps: number;
  loop: boolean;
  localFrame: number;
  getAbsoluteVatFrame(): number;
}

export interface VatMinionInstance {
  rootMesh: Mesh;
  muzzleNode?: TransformNode;
  clipsByName: Map<string, AnimationGroupLike>;
  handles: VatClipHandleLike[];
  activeHandle: VatClipHandleLike | null;
  yOffsetMeters: number;
  team: 'blue' | 'red';
  batch: VatTeamBatch;
  template: VatTemplate;
  disposed: boolean;
  dispose: () => void;
}

function getEmissiveBucketKey(mat: PBRMaterial, team: 'blue' | 'red'): string {
  let em = mat.emissiveColor;
  if (team === 'red' && isTeamMaterialName(mat.name)) {
    const hex = getRedTeamHexForMaterial(mat.name);
    const remapped = remapEmissiveHue(em, Color3.FromHexString(hex).toLinearSpace());
    if (remapped) em = remapped;
  }
  const er = Math.round(em.r * 20) / 20;
  const eg = Math.round(em.g * 20) / 20;
  const eb = Math.round(em.b * 20) / 20;
  const ei = Math.round(mat.emissiveIntensity * 10) / 10;
  const bfc = mat.backFaceCulling ? 1 : 0;
  return `em|${er},${eg},${eb},${ei}|${bfc}`;
}

function recomputeWorldMatrixTopDown(node: Node): void {
  node.computeWorldMatrix(true);
  const children = node.getChildren(undefined, true);
  for (let i = 0; i < children.length; i++) {
    recomputeWorldMatrixTopDown(children[i]!);
  }
}

function applyAnimatedValue(target: unknown, property: string, value: unknown): void {
  if (!(target instanceof TransformNode) || value === undefined || value === null) return;
  if (property === 'position' && value instanceof Vector3) {
    target.position.copyFrom(value);
  } else if (property === 'scaling' && value instanceof Vector3) {
    target.scaling.copyFrom(value);
  } else if (property === 'rotation' && value instanceof Vector3) {
    target.rotationQuaternion = null;
    target.rotation.copyFrom(value);
  } else if (property === 'rotationQuaternion' && value instanceof Quaternion) {
    if (target.rotationQuaternion) target.rotationQuaternion.copyFrom(value);
    else target.rotationQuaternion = value.clone();
  }
}

function setSingleBoneWeights(mesh: Mesh, boneIndex: number): void {
  const count = mesh.getTotalVertices();
  if (count <= 0) return;
  const indices = new Float32Array(count * 4);
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    indices[o] = boneIndex;
    weights[o] = 1;
  }
  mesh.setVerticesData(VertexBuffer.MatricesIndicesKind, indices, false, 4);
  mesh.setVerticesData(VertexBuffer.MatricesWeightsKind, weights, false, 4);
}

function createBatchMeshWrapper(mesh: Mesh): VatBatchMesh {
  const capacity = DEFAULT_BATCH_CAPACITY;
  const matrixBuffer = new Float32Array(capacity * 16);
  const vatBuffer = new Float32Array(capacity * 4);
  // Seed 1 disabled identity thin instance so forceCompilationAsync() and prewarmSceneShaders()
  // compile the exact THIN_INSTANCES + VAT shader permutation at load time instead of mid-match.
  matrixBuffer[0] = 1;
  matrixBuffer[5] = 1;
  matrixBuffer[10] = 1;
  matrixBuffer[15] = 1;
  mesh.thinInstanceSetBuffer('matrix', matrixBuffer, 16, false);
  mesh.thinInstanceSetBuffer('bakedVertexAnimationSettingsInstanced', vatBuffer, 4, false);
  mesh.thinInstanceCount = 1;
  mesh.setEnabled(false);
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  return { mesh, matrixBuffer, vatBuffer, capacity };
}

function getOrCreateShadowProxyMaterial(scene: Scene): StandardMaterial {
  const existing = scene.getMaterialByName('__vat_shadow_proxy_mat');
  if (existing instanceof StandardMaterial) return existing;
  const mat = new StandardMaterial('__vat_shadow_proxy_mat', scene);
  mat.disableLighting = true;
  mat.backFaceCulling = true;
  return mat;
}

function createMinionShadowProxy(
  scene: Scene,
  specId: string,
  subType: 'melee' | 'ranged' | 'siege',
  visualRadius: number,
  visualHeight: number
): VatShadowProxy {
  const parts: Mesh[] = [];
  if (subType === 'siege') {
    const cart = MeshBuilder.CreateBox(
      `${specId}_sh_cart`,
      { width: visualRadius * 1.4, height: visualHeight * 0.55, depth: visualRadius * 2.0 },
      scene
    );
    cart.position.y = visualHeight * 0.34;
    const barrel = MeshBuilder.CreateCylinder(
      `${specId}_sh_barrel`,
      { diameter: visualRadius * 0.65, height: visualRadius * 1.6, tessellation: 6 },
      scene
    );
    barrel.rotation.x = Math.PI * 0.44;
    barrel.position.set(0, visualHeight * 0.68, visualRadius * 0.35);
    parts.push(cart, barrel);
  } else {
    const body = MeshBuilder.CreateCylinder(
      `${specId}_sh_body`,
      {
        diameterBottom: visualRadius * 1.1,
        diameterTop: visualRadius * 0.9,
        height: visualHeight * 0.72,
        tessellation: 6,
      },
      scene
    );
    body.position.y = visualHeight * 0.38;
    const head = MeshBuilder.CreateSphere(
      `${specId}_sh_head`,
      { diameter: visualRadius * 0.95, segments: 3 },
      scene
    );
    head.position.y = visualHeight * 0.82;
    parts.push(body, head);
  }

  for (const part of parts) part.computeWorldMatrix(true);
  const proxyMesh = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
  proxyMesh.name = `vat_shadow_proxy_${specId}`;
  proxyMesh.material = getOrCreateShadowProxyMaterial(scene);
  proxyMesh.layerMask = 0; // Invisible to main camera; rendered only in actorMap shadow pass
  proxyMesh.isPickable = false;
  proxyMesh.receiveShadows = false;
  proxyMesh.alwaysSelectAsActiveMesh = false;
  proxyMesh.doNotSyncBoundingInfo = true;

  const capacity = DEFAULT_BATCH_CAPACITY * 2;
  const matrixBuffer = new Float32Array(capacity * 16);
  matrixBuffer[0] = 1;
  matrixBuffer[5] = 1;
  matrixBuffer[10] = 1;
  matrixBuffer[15] = 1;
  proxyMesh.thinInstanceSetBuffer('matrix', matrixBuffer, 16, false);
  proxyMesh.thinInstanceCount = 1;
  proxyMesh.setEnabled(false);

  return { mesh: proxyMesh, matrixBuffer, capacity, visibleCount: 0 };
}

function getMinionSubType(specId: string): 'melee' | 'ranged' | 'siege' {
  if (specId.includes(':ranged')) return 'ranged';
  if (specId.includes(':siege')) return 'siege';
  return 'melee';
}

export async function bakeVatTemplateFromContainer(
  scene: Scene,
  dummySkeleton: Skeleton,
  container: AssetContainer,
  spec: UnitModelSpec
): Promise<VatTemplate | null> {
  const skel = container.skeletons[0];
  if (!skel || skel.bones.length === 0) return null;

  const activeMeshes = container.meshes.filter(
    (m): m is Mesh | InstancedMesh =>
      (m instanceof Mesh || m instanceof InstancedMesh) && m.getTotalVertices() > 0
  );
  const skinnedMeshes = activeMeshes.filter((m): m is Mesh => m instanceof Mesh && m.skeleton === skel);
  if (skinnedMeshes.length === 0) return null;

  for (const root of container.rootNodes) recomputeWorldMatrixTopDown(root);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const m of activeMeshes) {
    const box = m.getBoundingInfo().boundingBox;
    if (box.minimumWorld.y < minY) minY = box.minimumWorld.y;
    if (box.maximumWorld.y > maxY) maxY = box.maximumWorld.y;
  }
  const rawHeight = Number.isFinite(minY) && Number.isFinite(maxY) ? maxY - minY : 1;
  const scale = spec.targetHeightMeters && rawHeight > 0.05 ? spec.targetHeightMeters / rawHeight : 1;
  const minYScaled = Number.isFinite(minY) ? minY * scale : 0;

  const armatureNode: Node | null =
    container.transformNodes.find((n) => n.name === 'Armature') ?? skinnedMeshes[0]!.parent;
  const armatureWorld = armatureNode ? armatureNode.getWorldMatrix().clone() : Matrix.Identity();
  const armatureWorldInv = armatureWorld.clone().invert();

  let muzzleOffset: Vector3 | undefined;
  if (spec.muzzleNodeNames) {
    const wanted = new Set(spec.muzzleNodeNames.map((n) => n.toLowerCase()));
    const muzzleTn = container.transformNodes.find((n) => wanted.has(n.name.trim().toLowerCase()));
    if (muzzleTn) {
      muzzleTn.computeWorldMatrix(true);
      const abs = muzzleTn.getAbsolutePosition();
      const yaw = spec.modelYawOffsetRad ?? 0;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const rx = abs.x * cos + abs.z * sin;
      const rz = -abs.x * sin + abs.z * cos;
      muzzleOffset = new Vector3(rx * scale, abs.y * scale - minYScaled, rz * scale);
    }
  }

  const protectedNodes = new Set<Node>();
  for (const group of container.animationGroups) {
    for (const ta of group.targetedAnimations) {
      if (ta.target instanceof Node) {
        protectedNodes.add(ta.target);
      }
    }
  }
  for (const bone of skel.bones) {
    const tn = bone.getTransformNode();
    if (tn) protectedNodes.add(tn);
  }
  const wheelNodeList: Array<{ node: TransformNode; radiusScaled: number; origQuat: Quaternion | null; origRot: Vector3 }> = [];
  if (spec.wheelNodes) {
    const wheelByName = new Map(spec.wheelNodes.map((w) => [w.name.toLowerCase(), w.radiusMeters]));
    for (const tn of container.transformNodes) {
      const radius = wheelByName.get(tn.name.trim().toLowerCase());
      if (radius !== undefined) {
        protectedNodes.add(tn);
        wheelNodeList.push({
          node: tn,
          radiusScaled: Math.max(0.05, radius * scale),
          origQuat: tn.rotationQuaternion ? tn.rotationQuaternion.clone() : null,
          origRot: tn.rotation.clone(),
        });
      }
    }
  }

  const findRigidAnchor = (mesh: AbstractMesh): Node | null => {
    if (protectedNodes.has(mesh)) return mesh;
    let cur: Node | null = mesh.parent;
    while (cur) {
      if (protectedNodes.has(cur)) return cur;
      cur = cur.parent;
    }
    return armatureNode;
  };

  const virtualNodes: Node[] = [];
  const virtualNodeIndex = new Map<Node, number>();
  const rigidMeshAnchor = new Map<AbstractMesh, { anchor: Node; boneIdx: number; relBindMatrix: Matrix }>();
  const skelBoneCount = skel.bones.length;

  for (const m of activeMeshes) {
    if (m instanceof Mesh && m.skeleton) continue;
    const anchor = findRigidAnchor(m) ?? armatureNode;
    if (!anchor) continue;
    let vIdx = virtualNodeIndex.get(anchor);
    if (vIdx === undefined) {
      vIdx = skelBoneCount + virtualNodes.length;
      virtualNodeIndex.set(anchor, vIdx);
      virtualNodes.push(anchor);
    }
    const anchorInv = anchor.getWorldMatrix().clone().invert();
    const rel = m.getWorldMatrix().multiply(anchorInv);
    rigidMeshAnchor.set(m, { anchor, boneIdx: vIdx, relBindMatrix: rel });
  }

  const totalBones = skelBoneCount + virtualNodes.length;
  const strideFloats = (totalBones + 1) * 16;
  const sampleSkinnedMesh = skinnedMeshes[0]!;
  const subType = getMinionSubType(spec.id);
  const minionMetrics = getEntityWorldMetrics('minion', subType);

  const groupsByLower = new Map(container.animationGroups.map((g) => [g.name.trim().toLowerCase(), g]));
  const clipNames = ['idle', 'move', 'attack', 'death'] as const;
  const clipsToBake: Array<{
    name: string;
    group: (typeof container.animationGroups)[number];
    srcFps: number;
    sampleCount: number;
    durationSec: number;
  }> = [];

  let totalFrames = 0;
  for (const clipName of clipNames) {
    const cfg = spec.clips[clipName];
    const group = groupsByLower.get((cfg?.clipName ?? clipName).toLowerCase());
    if (!group) continue;
    const srcFps = group.targetedAnimations[0]?.animation.framePerSecond ?? 60;
    const span = Math.max(0.001, group.to - group.from);
    const durationSec = span / Math.max(0.001, srcFps);
    const sampleCount = Math.max(2, Math.round(durationSec * VAT_SAMPLE_FPS) + 1);
    clipsToBake.push({ name: clipName, group, srcFps, sampleCount, durationSec });
    totalFrames += sampleCount;
  }
  if (totalFrames === 0) return null;

  const secondaryAttackGroups = (spec.secondaryAttackClips ?? [])
    .map((name) => groupsByLower.get(name.toLowerCase()))
    .filter((g): g is NonNullable<typeof g> => Boolean(g));

  const vatData = new Float32Array(totalFrames * strideFloats);
  const clipRanges = new Map<string, VatClipRange>();
  const tmpNodeMat = new Matrix();
  let frameCursor = 0;

  for (const g of container.animationGroups) {
    g.stop();
    g.weight = 0;
  }

  const touchedNodeSet = new Set<TransformNode>();
  for (const g of container.animationGroups) {
    for (const ta of g.targetedAnimations) {
      if (ta.target instanceof TransformNode) touchedNodeSet.add(ta.target);
    }
  }
  for (const w of wheelNodeList) touchedNodeSet.add(w.node);

  const bindPoses = Array.from(touchedNodeSet, (tn) => ({
    node: tn,
    pos: tn.position.clone(),
    rot: tn.rotation.clone(),
    quat: tn.rotationQuaternion ? tn.rotationQuaternion.clone() : null,
    scale: tn.scaling.clone(),
  }));
  const restoreBindPose = (): void => {
    for (let i = 0; i < bindPoses.length; i++) {
      const bp = bindPoses[i]!;
      bp.node.position.copyFrom(bp.pos);
      bp.node.rotation.copyFrom(bp.rot);
      if (bp.quat) {
        if (bp.node.rotationQuaternion) bp.node.rotationQuaternion.copyFrom(bp.quat);
        else bp.node.rotationQuaternion = bp.quat.clone();
      } else {
        bp.node.rotationQuaternion = null;
      }
      bp.node.scaling.copyFrom(bp.scale);
    }
  };

  const neededForBake = new Set<Node>();
  const addWithAncestors = (n: Node | null): void => {
    let cur = n;
    while (cur && !neededForBake.has(cur)) {
      neededForBake.add(cur);
      cur = cur.parent;
    }
  };
  for (const b of skel.bones) addWithAncestors(b.getTransformNode());
  for (const vn of virtualNodes) addWithAncestors(vn);
  addWithAncestors(sampleSkinnedMesh);

  const bakeMatrixOrder: Node[] = [];
  const collectOrder = (node: Node): void => {
    if (!neededForBake.has(node)) return;
    bakeMatrixOrder.push(node);
    const children = node.getChildren(undefined, true);
    for (let i = 0; i < children.length; i++) {
      collectOrder(children[i]!);
    }
  };
  for (const root of container.rootNodes) collectOrder(root);

  for (const item of clipsToBake) {
    const startFrame = frameCursor;
    const { group, sampleCount, durationSec } = item;
    const isAttack = item.name === 'attack';
    const isMove = item.name === 'move';

    for (let i = 0; i < sampleCount; i++) {
      const t = sampleCount > 1 ? i / (sampleCount - 1) : 0;
      const srcFrame = group.from + (group.to - group.from) * t;
      restoreBindPose();

      for (let k = 0; k < group.targetedAnimations.length; k++) {
        const ta = group.targetedAnimations[k]!;
        applyAnimatedValue(ta.target, ta.animation.targetProperty, ta.animation.evaluate(srcFrame));
      }
      if (isAttack) {
        for (const sec of secondaryAttackGroups) {
          const secFrame = sec.from + (sec.to - sec.from) * t;
          for (let k = 0; k < sec.targetedAnimations.length; k++) {
            const ta = sec.targetedAnimations[k]!;
            applyAnimatedValue(ta.target, ta.animation.targetProperty, ta.animation.evaluate(secFrame));
          }
        }
      }
      if (isMove && wheelNodeList.length > 0) {
        const movePlaybackSec = durationSec / (spec.clips.move?.speedRatio ?? 1);
        for (const w of wheelNodeList) {
          const turns = Math.max(1, Math.round((minionMetrics.moveSpeed * movePlaybackSec) / (2 * Math.PI * w.radiusScaled)));
          w.node.rotate(Axis.X, turns * Math.PI * 2 * t, Space.LOCAL);
        }
      }

      for (let n = 0; n < bakeMatrixOrder.length; n++) {
        bakeMatrixOrder[n]!.computeWorldMatrix(true);
      }
      skel.prepare(true);
      const skelMatrices = skel.getTransformMatrices(sampleSkinnedMesh);
      const rowOffset = frameCursor * strideFloats;
      if (skelMatrices) {
        vatData.set(skelMatrices.subarray(0, skelBoneCount * 16), rowOffset);
      }
      for (let v = 0; v < virtualNodes.length; v++) {
        const vNode = virtualNodes[v]!;
        vNode.getWorldMatrix().multiplyToRef(armatureWorldInv, tmpNodeMat);
        vatData.set(tmpNodeMat.m, rowOffset + (skelBoneCount + v) * 16);
      }
      frameCursor++;
    }

    clipRanges.set(item.name, {
      name: item.name,
      startFrame,
      endFrame: frameCursor - 1,
      frameCount: sampleCount,
      fps: VAT_SAMPLE_FPS,
    });
  }

  restoreBindPose();
  for (const root of container.rootNodes) recomputeWorldMatrixTopDown(root);
  skel.prepare(true);

  const vatTexture = RawTexture.CreateRGBATexture(
    vatData,
    (totalBones + 1) * 4,
    totalFrames,
    scene,
    false,
    false,
    Texture.NEAREST_SAMPLINGMODE,
    Constants.TEXTURETYPE_FLOAT
  );
  vatTexture.name = `vat_${spec.id}`;

  const vatManager = new BakedVertexAnimationManager(scene);
  vatManager.texture = vatTexture;
  vatManager.isEnabled = true;
  vatManager.time = 0;

  interface PreparedSource {
    mesh: Mesh;
    origMat: PBRMaterial;
    isTeamTrim: boolean;
    isTeamAccent: boolean;
    isEmissive: boolean;
    sideOrientation: number | null;
  }
  const orderedMeshes: Array<Mesh | InstancedMesh> = [
    ...activeMeshes.filter((m) => m instanceof InstancedMesh),
    ...activeMeshes.filter((m) => !(m instanceof InstancedMesh)),
  ];
  const preparedSources: PreparedSource[] = [];
  const tempOwnedClones: Mesh[] = [];
  for (const rawMesh of orderedMeshes) {
    const mat = rawMesh.material;
    const baseMesh = rawMesh instanceof InstancedMesh ? rawMesh.sourceMesh : rawMesh;
    if (!mat || mat instanceof MultiMaterial) continue;
    if (!isUntexturedOpaquePbr(mat, baseMesh)) continue;

    let workMesh: Mesh;
    if (rawMesh instanceof InstancedMesh) {
      const cloned = baseMesh.clone(`${spec.id}_inst_src_${tempOwnedClones.length}`, null, true, false);
      if (!cloned) continue;
      cloned.makeGeometryUnique();
      tempOwnedClones.push(cloned);
      workMesh = cloned;
    } else {
      workMesh = rawMesh;
    }
    ensureMeshIndexed(workMesh);

    const rigidInfo = rigidMeshAnchor.get(rawMesh);
    if (rigidInfo) {
      if (rigidInfo.relBindMatrix.determinant() <= 0) continue;
      workMesh.parent = null;
      workMesh.position.set(0, 0, 0);
      workMesh.rotationQuaternion = null;
      workMesh.rotation.set(0, 0, 0);
      workMesh.scaling.set(1, 1, 1);
      workMesh.bakeTransformIntoVertices(rigidInfo.relBindMatrix);
      setSingleBoneWeights(workMesh, rigidInfo.boneIdx);
      workMesh.computeWorldMatrix(true);
    } else {
      const rel = rawMesh.getWorldMatrix().multiply(armatureWorldInv);
      if (rel.determinant() <= 0) continue;
      workMesh.parent = null;
      workMesh.position.set(0, 0, 0);
      workMesh.rotationQuaternion = null;
      workMesh.rotation.set(0, 0, 0);
      workMesh.scaling.set(1, 1, 1);
      if (!rel.isIdentity()) {
        workMesh.bakeTransformIntoVertices(rel);
      }
      workMesh.computeWorldMatrix(true);
    }

    preparedSources.push({
      mesh: workMesh,
      origMat: mat,
      isTeamTrim: mat.name === 'team_trim',
      isTeamAccent: mat.name === 'team_accent',
      isEmissive: hasMaterialEmissive(mat),
      sideOrientation: baseMesh.overrideMaterialSideOrientation,
    });
  }

  const materials: Material[] = [];
  const redTrimLinear = Color3.FromHexString(RED_TEAM_TRIM_HEX).toLinearSpace();
  const redAccentLinear = Color3.FromHexString(RED_TEAM_ACCENT_HEX).toLinearSpace();

  const buildTeamMeshes = (team: 'blue' | 'red'): VatBatchMesh[] => {
    const bucketMats = new Map<string, PBRMaterial>();
    const groups = new Map<string, { mat: PBRMaterial; sideOrientation: number | null; clones: Mesh[] }>();

    for (const src of preparedSources) {
      const clone = src.mesh.clone(`${spec.id}_${team}_tmp_${groups.size}`, null, true, false);
      if (!clone) continue;
      clone.makeGeometryUnique();
      clone.parent = null;
      clone.position.set(0, 0, 0);
      clone.rotationQuaternion = null;
      clone.rotation.set(0, 0, 0);
      clone.scaling.set(1, 1, 1);
      clone.skeleton = null;

      let albedo = src.origMat.albedoColor;
      if (team === 'red' && src.isTeamTrim) albedo = redTrimLinear;
      else if (team === 'red' && src.isTeamAccent) albedo = redAccentLinear;

      bakeAlbedoAndOrmLutIntoMesh(
        clone,
        albedo,
        src.origMat.metallic ?? 0,
        src.origMat.roughness ?? 1
      );
      clone.computeWorldMatrix(true);

      const bfc = src.origMat.backFaceCulling;
      const matKey = src.isEmissive
        ? getEmissiveBucketKey(src.origMat, team)
        : `orm|${bfc ? 1 : 0}`;
      let mat = bucketMats.get(matKey);
      if (!mat) {
        mat = createOrmLutPbrMaterial(`vat_${spec.id}_${team}_${bucketMats.size}`, scene, bfc, 4);
        if (src.isEmissive) {
          let em = src.origMat.emissiveColor.clone();
          if (team === 'red' && (src.isTeamTrim || src.isTeamAccent)) {
            const target = src.isTeamTrim ? redTrimLinear : redAccentLinear;
            const remapped = remapEmissiveHue(em, target);
            if (remapped) em = remapped;
          }
          mat.emissiveColor = em;
          mat.emissiveIntensity = src.origMat.emissiveIntensity;
        }
        configureUnitLighting(mat, 4);
        bucketMats.set(matKey, mat);
        materials.push(mat);
      }

      const grpKey = `${matKey}:${src.sideOrientation ?? 'n'}`;
      let grp = groups.get(grpKey);
      if (!grp) {
        grp = { mat, sideOrientation: src.sideOrientation, clones: [] };
        groups.set(grpKey, grp);
      }
      grp.clones.push(clone);
    }

    const result: VatBatchMesh[] = [];
    let idx = 0;
    for (const grp of groups.values()) {
      let merged: Mesh | null;
      if (grp.clones.length === 1) {
        merged = grp.clones[0]!;
      } else {
        merged = Mesh.MergeMeshes(grp.clones, true, true, undefined, false, false);
      }
      if (!merged) continue;
      merged.name = `vat_batch_${spec.id}_${team}_${idx++}`;
      merged.material = grp.mat;
      if (grp.sideOrientation !== null) {
        merged.overrideMaterialSideOrientation = grp.sideOrientation;
      }
      weldAndIndexMesh(merged);
      merged.numBoneInfluencers = 4;
      merged.skeleton = dummySkeleton;
      merged.bakedVertexAnimationManager = vatManager;
      result.push(createBatchMeshWrapper(merged));
    }
    return result;
  };

  const blueMeshes = buildTeamMeshes('blue');
  const redMeshes = buildTeamMeshes('red');
  for (const temp of tempOwnedClones) temp.dispose(false, false);

  const compileJobs: Promise<void>[] = [];
  for (const bm of [...blueMeshes, ...redMeshes]) {
    const mat = bm.mesh.material;
    if (!mat) continue;
    compileJobs.push(
      (async () => {
        try {
          await mat.forceCompilationAsync(bm.mesh, { useInstances: true });
        } catch {
          // Non-fatal in headless NullEngine
        }
      })()
    );
  }
  await Promise.all(compileJobs);
  for (const mat of materials) {
    mat.freeze();
  }

  const pivotScale = Matrix.Scaling(scale, scale, scale);
  const pivotRot = spec.modelYawOffsetRad ? Matrix.RotationY(spec.modelYawOffsetRad) : Matrix.Identity();
  const pivotMinY = Matrix.Translation(0, -minYScaled, 0);
  const armatureAndScaleMatrix = armatureWorld.multiply(pivotScale).multiply(pivotRot).multiply(pivotMinY);

  const shadowProxy = createMinionShadowProxy(
    scene,
    spec.id,
    getMinionSubType(spec.id),
    minionMetrics.visualRadius,
    minionMetrics.visualHeight
  );

  return {
    spec,
    vatTexture,
    vatManager,
    vatData,
    totalBones,
    strideFloats,
    clipRanges,
    armatureAndScaleMatrix,
    scale,
    minYScaled,
    muzzleOffset,
    visualRadius: minionMetrics.visualRadius,
    visualHeight: minionMetrics.visualHeight,
    batches: {
      blue: { meshes: blueMeshes, instances: new Set(), visibleCount: 0 },
      red: { meshes: redMeshes, instances: new Set(), visibleCount: 0 },
    },
    shadowProxy,
    materials,
  };
}
