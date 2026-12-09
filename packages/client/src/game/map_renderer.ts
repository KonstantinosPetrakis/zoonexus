import '@babylonjs/loaders';
import '@babylonjs/loaders/glTF';
import {
  AbstractMesh,
  AnimationGroup,
  Bone,
  Color3,
  InstancedMesh,
  Material,
  Mesh,
  MeshBuilder,
  Scene,
  SceneLoader,
  Skeleton,
  StandardMaterial,
  TargetCamera,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import { MapDefinition, Vector2D, computeRampElevation, isBlockingObjective } from '@zoonexus/shared';
import { indexArenaMeshes } from './arena_culler';
import { configureArenaLighting, isObjectiveMeshName } from './arena_lighting';
import { GraphicsSettings, getGraphicsSettings } from './graphics_settings';
import { CreekChannel, readCreekWaterChannel } from './shaders/creek_water_channel';

function triangulate2D(poly: Vector2D[]): number[] {
  const n = poly.length;
  if (n < 3) return [];
  if (n === 3) return [0, 1, 2];
  if (n === 4) return [0, 1, 2, 0, 2, 3];

  const indices: number[] = [];
  const V = Array.from({ length: n }, (_, i) => i);
  let count = 2 * n;

  for (let v = n - 1; V.length > 2; ) {
    if (count-- <= 0) {
      for (let i = 1; i < V.length - 1; i++) {
        indices.push(V[0]!, V[i]!, V[i + 1]!);
      }
      break;
    }

    const u = v >= V.length ? 0 : v;
    const i = u;
    const j = (u + 1) % V.length;
    const k = (u + 2) % V.length;
    const A = poly[V[i]!]!;
    const B = poly[V[j]!]!;
    const C = poly[V[k]!]!;

    const cross = (B.x - A.x) * (C.z - A.z) - (B.z - A.z) * (C.x - A.x);
    if (cross <= 1e-6) {
      v++;
      continue;
    }

    let hasPointInside = false;
    for (let p = 0; p < V.length; p++) {
      if (p === i || p === j || p === k) continue;
      const P = poly[V[p]!]!;
      const d1 = (P.x - B.x) * (A.z - B.z) - (A.x - B.x) * (P.z - B.z);
      const d2 = (P.x - C.x) * (B.z - C.z) - (B.x - C.x) * (P.z - C.z);
      const d3 = (P.x - A.x) * (C.z - A.z) - (C.x - A.x) * (P.z - A.z);
      const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
      const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
      if (!(hasNeg && hasPos)) {
        hasPointInside = true;
        break;
      }
    }

    if (hasPointInside) {
      v++;
      continue;
    }

    indices.push(V[i]!, V[j]!, V[k]!);
    V.splice(j, 1);
    count = 2 * V.length;
  }

  return indices;
}

function createPolygonSurface(
  name: string,
  poly: Vector2D[],
  heightFn: (pt: Vector2D) => number,
  scene: Scene
): Mesh {
  const mesh = new Mesh(name, scene);
  const triIndices = triangulate2D(poly);
  const positions: number[] = [];
  const indices: number[] = [];

  for (const pt of poly) {
    positions.push(pt.x, heightFn(pt), pt.z);
  }

  for (let i = 0; i < triIndices.length; i += 3) {
    const i0 = triIndices[i]!;
    const i1 = triIndices[i + 1]!;
    const i2 = triIndices[i + 2]!;
    indices.push(i0, i1, i2);
    indices.push(i2, i1, i0);
  }

  const vertexData = new VertexData();
  vertexData.positions = positions;
  vertexData.indices = indices;
  vertexData.applyToMesh(mesh);
  return mesh;
}

export interface RenderMapResult {
  objectiveMeshes: Map<string, Mesh[]>;
  bushMeshes: Map<string, Mesh[]>;
  shopMeshes: Map<'blue' | 'red', Mesh[]>;
  mapMaterials: Material[];
  waterMaterials: Material[];
  waterChannel?: CreekChannel;
  updateActorShadows?: (meshes: readonly AbstractMesh[], extraSigA?: number, extraSigB?: number) => void;
  applyGraphicsSettings?: (settings: GraphicsSettings) => void;
}

function makeInteractiveMesh(mesh: AbstractMesh): AbstractMesh {
  const name = mesh.name.toLowerCase();
  if (!(mesh instanceof InstancedMesh) || (!name.startsWith('bush_') && !isObjectiveMeshName(name))) {
    return mesh;
  }

  // Retain shared geometry while allowing each objective or bush to control its visibility and material.
  const interactive = mesh.sourceMesh.clone(mesh.name, mesh.parent, true);
  interactive.position.copyFrom(mesh.position);
  interactive.scaling.copyFrom(mesh.scaling);
  interactive.rotation.copyFrom(mesh.rotation);
  interactive.rotationQuaternion = mesh.rotationQuaternion?.clone() ?? null;
  for (const child of mesh.getChildren()) child.parent = interactive;
  mesh.dispose(true);
  return interactive;
}

export function isArenaMeshPickable(meshName: string): boolean {
  const name = meshName.toLowerCase().replace(/_primitive\d+$/, '');
  if (isObjectiveMeshName(name)) return false;
  if (
    name.startsWith('decor_') ||
    name.startsWith('bush_') ||
    name.includes('wall') ||
    name.includes('cliff') ||
    (name.includes('pit') && !name.endsWith('_floor')) ||
    name.includes('border')
  ) {
    return false;
  }
  return true;
}

function assignArenaAlphaOrder(scene: Scene, mapMeshes: readonly AbstractMesh[]): void {
  // Draw broad opaque surfaces last so pixels covered by props or terrain
  // fail the depth test before the GPU shades the ground beneath them.
  for (const mesh of mapMeshes) {
    if (mesh.name.startsWith('Bush_')) continue;
    if (
      mesh.name.startsWith('Wall_') ||
      mesh.name.startsWith('Platform_') ||
      mesh.name === 'Decor_Creek_Banks' ||
      mesh.name.startsWith('Decor_CropBed_') ||
      mesh.name === 'Vilemaw_Pit_Floor'
    ) {
      mesh.alphaIndex = 1;
    } else if (mesh.name.startsWith('Ground_')) {
      mesh.alphaIndex = 2;
    } else if (mesh.name.startsWith('Floor1_')) {
      mesh.alphaIndex = 3;
    } else if (mesh.name === 'Border_OrchardBackdrop') {
      mesh.alphaIndex = 4;
    } else {
      mesh.alphaIndex = 0;
    }
  }
  scene.setRenderingOrder(0, (a, b) => {
    const alphaDiff = a.getMesh().alphaIndex - b.getMesh().alphaIndex;
    if (alphaDiff !== 0) return alphaDiff;
    const matA = a.getMaterial();
    const matB = b.getMaterial();
    const matDiff = (matA ? matA.uniqueId : 0) - (matB ? matB.uniqueId : 0);
    if (matDiff !== 0) return matDiff;
    return (a.effect ? a.effect.uniqueId : 0) - (b.effect ? b.effect.uniqueId : 0);
  });
}

function setupIdleAnimationCulling(
  scene: Scene,
  idleGroups: readonly AnimationGroup[],
  mapMeshes: readonly AbstractMesh[],
  mapSkeletons: readonly Skeleton[],
  initialEnabled: boolean
): (enabled: boolean) => void {
  const nodeToSkeleton = new Map<TransformNode, Skeleton>();
  for (let s = 0; s < mapSkeletons.length; s++) {
    const skel = mapSkeletons[s]!;
    for (let b = 0; b < skel.bones.length; b++) {
      const tn = skel.bones[b]!.getTransformNode();
      if (tn) nodeToSkeleton.set(tn, skel);
    }
  }

  const idleAnchors = idleGroups.map((group) => {
    let anchor: Vector3 | null = null;
    const cullableMeshes = new Set<AbstractMesh>();
    const groupSkeletons = new Set<Skeleton>();

    for (let i = 0; i < group.targetedAnimations.length; i++) {
      const target = group.targetedAnimations[i]?.target;
      let node: AbstractMesh | TransformNode | null = null;
      if (target instanceof AbstractMesh || target instanceof TransformNode) {
        node = target;
        if (target instanceof TransformNode) {
          const linkedSkel = nodeToSkeleton.get(target);
          if (linkedSkel) groupSkeletons.add(linkedSkel);
        }
      } else if (target instanceof Bone) {
        node = target.getTransformNode();
        const skel = target.getSkeleton();
        if (skel) groupSkeletons.add(skel);
      }
      if (!anchor && node) {
        node.computeWorldMatrix(true);
        anchor = node.getAbsolutePosition().clone();
      }
    }

    if (groupSkeletons.size > 0) {
      for (let i = 0; i < mapMeshes.length; i++) {
        const mesh = mapMeshes[i]!;
        if (mesh.skeleton && groupSkeletons.has(mesh.skeleton)) {
          if (!anchor) {
            mesh.computeWorldMatrix(true);
            anchor = mesh.getBoundingInfo().boundingBox.centerWorld.clone();
          }
          if (mesh.name.includes('FireflyIllumination')) {
            cullableMeshes.add(mesh);
          }
        }
      }
    }

    if (initialEnabled) group.start(true);
    else group.pause();
    return {
      group,
      anchor,
      cullableMeshes: Array.from(cullableMeshes),
      playing: initialEnabled,
    };
  });

    const fireflyMeshes: Array<{ mesh: AbstractMesh; anchor: Vector3; enabled: boolean }> = [];
    for (let i = 0; i < mapMeshes.length; i++) {
      const mesh = mapMeshes[i]!;
      if (!mesh.name.includes('FireflyIllumination')) continue;
      mesh.computeWorldMatrix(true);
      const anchor = mesh.getBoundingInfo().boundingBox.centerWorld.clone();
      mesh.setEnabled(initialEnabled);
      fireflyMeshes.push({ mesh, anchor, enabled: initialEnabled });
    }

    let effectsEnabled = initialEnabled;
    const lastAnimCheckPos = new Vector3();
    let hasLastAnimCheckPos = false;
    scene.onBeforeAnimationsObservable.add(() => {
      if (!effectsEnabled) return;
      const cam = scene.activeCamera;
      const focus = cam instanceof TargetCamera ? cam.getTarget() : cam?.position;
      if (!focus) return;
      if (hasLastAnimCheckPos && Vector3.DistanceSquared(lastAnimCheckPos, focus) < 9) return;
      hasLastAnimCheckPos = true;
      lastAnimCheckPos.copyFrom(focus);

      const planes = scene.frustumPlanes;
      const hasPlanes = planes != null && planes.length >= 6;
      for (let i = 0; i < idleAnchors.length; i++) {
        const entry = idleAnchors[i]!;
        const anchor = entry.anchor;
        if (!anchor) continue;
        let active = Vector3.DistanceSquared(anchor, focus) < 36 * 36;
        if (active && hasPlanes) {
          const ax = anchor.x, ay = anchor.y, az = anchor.z;
          for (let p = 0; p < 6; p++) {
            const plane = planes[p]!;
            if (plane.normal.x * ax + plane.normal.y * ay + plane.normal.z * az + plane.d < -6.0) {
              active = false;
              break;
            }
          }
        }
        if (active === entry.playing) continue;
        entry.playing = active;
        if (active) entry.group.play(true);
        else entry.group.pause();
        for (let m = 0; m < entry.cullableMeshes.length; m++) {
          const mesh = entry.cullableMeshes[m]!;
          if (!mesh.isDisposed()) mesh.setEnabled(active);
        }
      }
      for (let i = 0; i < fireflyMeshes.length; i++) {
        const entry = fireflyMeshes[i]!;
        const anchor = entry.anchor;
        let active = Vector3.DistanceSquared(anchor, focus) < 36 * 36;
        if (active && hasPlanes) {
          const ax = anchor.x, ay = anchor.y, az = anchor.z;
          for (let p = 0; p < 6; p++) {
            const plane = planes[p]!;
            if (plane.normal.x * ax + plane.normal.y * ay + plane.normal.z * az + plane.d < -6.0) {
              active = false;
              break;
            }
          }
        }
        if (active === entry.enabled) continue;
        entry.enabled = active;
        if (!entry.mesh.isDisposed()) entry.mesh.setEnabled(active);
      }
    });

    return (enabled: boolean) => {
      effectsEnabled = enabled;
      hasLastAnimCheckPos = false;
      if (enabled) return;
      for (const entry of idleAnchors) {
        if (!entry.playing) continue;
        entry.playing = false;
        entry.group.pause();
        for (let m = 0; m < entry.cullableMeshes.length; m++) {
          const mesh = entry.cullableMeshes[m]!;
          if (!mesh.isDisposed()) mesh.setEnabled(false);
        }
      }
      for (const entry of fireflyMeshes) {
        if (!entry.enabled) continue;
        entry.enabled = false;
        if (!entry.mesh.isDisposed()) entry.mesh.setEnabled(false);
      }
    };
}

function createShopPickFallback(
  team: 'blue' | 'red',
  pos: { x: number; z: number },
  height: number,
  radius: number,
  scene: Scene
): Mesh {
  const pad = MeshBuilder.CreateCylinder(
    `Shop_${team}_shop_pad`,
    { diameter: Math.max(4.5, Math.min(8, radius)), height: 1.8, tessellation: 24 },
    scene
  );
  pad.position = new Vector3(pos.x, height + 0.9, pos.z);
  pad.metadata = { isShop: true, shopTeam: team };
  pad.isPickable = true;

  const mat = new StandardMaterial(`shop_pad_mat_${team}`, scene);
  mat.diffuseColor = new Color3(0.95, 0.72, 0.16);
  mat.emissiveColor = new Color3(0.45, 0.3, 0.05);
  mat.alpha = 0.25;
  pad.material = mat;
  return pad;
}

export async function renderMap(
  scene: Scene,
  map: MapDefinition,
  graphics: GraphicsSettings = getGraphicsSettings(),
  onDownloadProgress?: (ratio01: number) => void
): Promise<RenderMapResult> {
  if (scene.isDisposed) {
    return { objectiveMeshes: new Map(), bushMeshes: new Map(), shopMeshes: new Map(), mapMaterials: [], waterMaterials: [] };
  }
  // ==========================================
  // 1. INVISIBLE MOVEMENT PICKING COLLIDERS
  // ==========================================
  // A. Floor 1 Base Picking Plane
  const groundPicker = MeshBuilder.CreateGround(
    'map_ground_texture',
    { width: 420, height: 260 },
    scene
  );
  // Freeze invisible picking colliders so they stay out of dynamic render candidates.
  groundPicker.freezeWorldMatrix();
  groundPicker.doNotSyncBoundingInfo = true;
  groundPicker.position = new Vector3(0, -0.05, 0);
  groundPicker.isVisible = false;
  groundPicker.isPickable = true;

  // B. Elevated Platforms Picking Colliders (Floor 2 & Floor 3)
  for (const platform of map.platforms) {
    if (platform.height === 0 || platform.polygon.length < 3) continue;

    const mesh = createPolygonSurface(
      `platform_${platform.id}`,
      platform.polygon,
      () => platform.height,
      scene
    );
    mesh.isVisible = false;
    mesh.isPickable = true;
    mesh.freezeWorldMatrix();
    mesh.doNotSyncBoundingInfo = true;
  }

  // C. Sloped Ramps Picking Colliders
  for (const ramp of map.ramps) {
    if (ramp.polygon.length < 3) continue;

    const rampMesh = createPolygonSurface(
      `ramp_${ramp.id}`,
      ramp.polygon,
      (pt) => computeRampElevation(pt.x, pt.z, ramp),
      scene
    );
    rampMesh.isVisible = false;
    rampMesh.isPickable = true;
    rampMesh.freezeWorldMatrix();
    rampMesh.doNotSyncBoundingInfo = true;
  }

  // ==========================================
  // 2. PRODUCTION 3D BLENDER ASSET LOADING
  // ==========================================
  try {
    const result = await SceneLoader.ImportMeshAsync(
      '',
      '/models/',
      'harvest_valley.glb',
      scene,
      (event) => {
        if (event.lengthComputable && event.total > 0) {
          onDownloadProgress?.(Math.min(1, Math.max(0, event.loaded / event.total)));
        }
      }
    );

    if (scene.isDisposed) {
      for (const mesh of result.meshes) {
        mesh.dispose(false, true);
      }
      return { objectiveMeshes: new Map(), bushMeshes: new Map(), shopMeshes: new Map(), mapMaterials: [], waterMaterials: [] };
    }

    // 1. Root transform alignment
    const root = result.meshes[0];
    if (root) {
      // Clear Babylon glTF loader's synthetic 180-degree Y rotation
      root.rotationQuaternion = null;
      root.rotation = Vector3.Zero();
      // Blender exported with Blender Y -> glTF -Z. Invert Z to map directly to Game +Z (North).
      root.scaling = new Vector3(1, 1, -1);

      // Verify Vilemaw is North (+Z)
      const vilemawMesh = result.meshes.find((m) => m.name.toLowerCase().includes('vilemaw'));
      if (vilemawMesh) {
        vilemawMesh.computeWorldMatrix(true);
        const center = vilemawMesh.getBoundingInfo().boundingBox.centerWorld;
        if (center.z < 0) {
          root.scaling.z *= -1;
        }
      }

      // Verify Blue platform is West (-X)
      const bluePlatform = result.meshes.find((m) =>
        m.name.toLowerCase().includes('blue_spawn') || m.name.toLowerCase().includes('platform_blue')
      );
      if (bluePlatform) {
        bluePlatform.computeWorldMatrix(true);
        const center = bluePlatform.getBoundingInfo().boundingBox.centerWorld;
        if (center.x > 0) {
          root.scaling.x *= -1;
        }
      }

      root.computeWorldMatrix(true);
    }

    const objectiveMeshes = new Map<string, Mesh[]>();
    const bushMeshes = new Map<string, Mesh[]>();
    const shopMeshes = new Map<'blue' | 'red', Mesh[]>([
      ['blue', []],
      ['red', []],
    ]);
    const clonedBushMaterials = new Map<string, Material>();
    const uniqueMaterials = new Set<Material>();
    const waterMaterials = new Set<Material>();
    let waterChannel: CreekChannel | undefined;

    const objectiveLandmarks = map.landmarks.filter(
      (lm) => lm.type === 'turret' || lm.type === 'inhibitor' || lm.type === 'nexus'
    );
    const bushLandmarks = map.landmarks.filter((lm) => lm.type === 'bush');

    const idleGroups = result.animationGroups.filter((group) => group.name.startsWith('HV_Idle_'));
    for (const group of idleGroups) group.stop(true);
    const replacements = new Map<AbstractMesh, AbstractMesh>();
    const mapMeshes = result.meshes.map((mesh) => {
      const replacement = makeInteractiveMesh(mesh);
      if (mesh !== replacement) replacements.set(mesh, replacement);
      return replacement;
    });
    const animatedMeshes = new Set<AbstractMesh>();
    for (const group of idleGroups) {
      for (const track of group.targetedAnimations) {
        if (track.target instanceof AbstractMesh) {
          track.target = replacements.get(track.target) ?? track.target;
          animatedMeshes.add(track.target);
        }
        if (track.target instanceof TransformNode) {
          for (const mesh of track.target.getChildMeshes()) animatedMeshes.add(mesh);
        }
      }
    }
    for (const mesh of mapMeshes) {
      const name = mesh.name.toLowerCase().replace(/_primitive\d+$/, '');
      const isObjectiveStructure = isObjectiveMeshName(name);

      if (isObjectiveStructure && mesh instanceof Mesh && mesh.getTotalVertices() > 0) {
        let landmark = objectiveLandmarks.find((lm) => name.startsWith(`${lm.type}_${lm.id}_`));
        if (!landmark) {
          mesh.computeWorldMatrix(true);
          const center = mesh.getBoundingInfo().boundingBox.centerWorld;
          let closest = 25;
          for (const lm of objectiveLandmarks) {
            const distance = Math.hypot(center.x - lm.position.x, center.z - lm.position.z);
            if (distance < closest) {
              closest = distance;
              landmark = lm;
            }
          }
        }
        if (landmark) {
          const list = objectiveMeshes.get(landmark.id) ?? [];
          list.push(mesh);
          objectiveMeshes.set(landmark.id, list);
        }
      }

      if (name.startsWith('bush_') && mesh instanceof Mesh && mesh.getTotalVertices() > 0) {
        let matchedBush = bushLandmarks.find((b) => name.endsWith(`_${b.id.toLowerCase()}`));
        if (!matchedBush) {
          mesh.computeWorldMatrix(true);
          const center = mesh.getBoundingInfo().boundingBox.centerWorld;
          let closestDist = Infinity;
          for (const b of bushLandmarks) {
            const d = Math.hypot(center.x - b.position.x, center.z - b.position.z);
            if (d < closestDist && d < 20) {
              closestDist = d;
              matchedBush = b;
            }
          }
        }

        if (matchedBush) {
          // Bush COLOR_0 is VEC4 with opaque alpha=255; disable hasVertexAlpha so
          // ALPHABLEND prewarm and runtime transparencyMode transitions share the same shader.
          mesh.hasVertexAlpha = false;
          const list = bushMeshes.get(matchedBush.id) ?? [];
          list.push(mesh);
          bushMeshes.set(matchedBush.id, list);

          if (mesh.material) {
            const key = `${matchedBush.id}_${mesh.material.uniqueId}`;
            let bushMat = clonedBushMaterials.get(key);
            if (!bushMat) {
              const cloned = mesh.material.clone(`bush_mat_${key}`);
              if (cloned) {
                cloned.backFaceCulling = false;
                clonedBushMaterials.set(key, cloned);
                bushMat = cloned;
              }
            }
            if (bushMat) {
              mesh.material = bushMat;
            }
          }
        }
      }

      if (mesh.material) {
        uniqueMaterials.add(mesh.material);
        if (name.includes('creek_water') || mesh.material.name.toLowerCase().includes('creekwater')) {
          waterMaterials.add(mesh.material);
          if (mesh instanceof Mesh) waterChannel ??= readCreekWaterChannel(mesh);
        }
      }

      if ((name.includes('shop') || name.includes('vendor')) && mesh instanceof Mesh && mesh.getTotalVertices() > 0) {
        mesh.computeWorldMatrix(true);
        const center = mesh.getBoundingInfo().boundingBox.centerWorld;
        const shopTeam: 'blue' | 'red' = name.includes('red')
          ? 'red'
          : name.includes('blue')
            ? 'blue'
            : (center.x >= 0 ? 'red' : 'blue');
        const shopLm = map.landmarks.find((lm) => lm.id === `${shopTeam}_shop`);
        const isNearShopLandmark =
          !shopLm ||
          Math.hypot(center.x - shopLm.position.x, center.z - shopLm.position.z) <=
            Math.max(10, shopLm.radius * 1.5);
        if (isNearShopLandmark) {
          mesh.metadata = { ...(mesh.metadata ?? {}), isShop: true, shopTeam };
          mesh.isPickable = true;
          shopMeshes.get(shopTeam)?.push(mesh);
        }
      }

      if (name.includes('relic') && mesh instanceof Mesh && mesh.getTotalVertices() > 0) {
        mesh.isVisible = false;
        mesh.isPickable = false;
        continue;
      }

      // Wall, obstacle, and objective structure meshes shouldn't capture movement clicks
      // (walkable floors such as Vilemaw_Pit_Floor remain pickable).
      mesh.isPickable = isArenaMeshPickable(mesh.name);
    }

    const lighting = configureArenaLighting(scene, result.lights, mapMeshes, animatedMeshes, graphics, {
      map,
      objectiveMeshes,
    });
    indexArenaMeshes(scene, mapMeshes);
    assignArenaAlphaOrder(scene, mapMeshes);
    const setIdleAnimationsEnabled = setupIdleAnimationCulling(
      scene,
      idleGroups,
      mapMeshes,
      result.skeletons,
      graphics.effects === 'on'
    );

    const applyGraphicsSettings = (next: GraphicsSettings) => {
      lighting?.applyGraphics(next);
      setIdleAnimationsEnabled(next.effects === 'on');
    };

    // Ensure clickable shop landmarks exist from map metadata if GLB had no dedicated shop mesh
    for (const lm of map.landmarks) {
      if ((lm.id === 'blue_shop' || lm.id === 'red_shop') && (lm.team === 'blue' || lm.team === 'red')) {
        const list = shopMeshes.get(lm.team) ?? [];
        if (list.length === 0) {
          const pad = createShopPickFallback(lm.team, lm.position, lm.height, lm.radius, scene);
          list.push(pad);
          shopMeshes.set(lm.team, list);
          if (pad.material) uniqueMaterials.add(pad.material);
        }
      }
    }

    // 2. Optional visual collision debug overlay (?debug=1 in browser URL)
    if (typeof window !== 'undefined' && window.location.search.includes('debug=1')) {
      for (let i = 0; i < map.staticObstacles.length; i++) {
        const poly = map.staticObstacles[i];
        if (!poly || poly.length < 2) continue;
        const linePoints = poly.map((p) => new Vector3(p.x, 2.0, p.z));
        linePoints.push(new Vector3(poly[0]!.x, 2.0, poly[0]!.z));
        const debugLines = MeshBuilder.CreateLines(`debug_obs_${i}`, { points: linePoints }, scene);
        debugLines.color = new Color3(1, 0, 0);
        debugLines.isPickable = false;
      }

      const debugObjMat = new StandardMaterial('debugObjectiveMat', scene);
      debugObjMat.diffuseColor = new Color3(1, 0.5, 0);
      debugObjMat.wireframe = true;

      for (const lm of map.landmarks) {
        if (!isBlockingObjective(lm)) continue;
        const r = lm.collisionRadius ?? lm.radius;
        const debugCyl = MeshBuilder.CreateCylinder(`debug_obj_${lm.id}`, { diameter: r * 2, height: 6.0 }, scene);
        debugCyl.position = new Vector3(lm.position.x, lm.height + 3.0, lm.position.z);
        debugCyl.material = debugObjMat;
        debugCyl.isPickable = false;
      }
    }

    return {
      objectiveMeshes,
      bushMeshes,
      shopMeshes,
      mapMaterials: Array.from(uniqueMaterials),
      waterMaterials: Array.from(waterMaterials),
      waterChannel,
      updateActorShadows: lighting?.updateActorShadows,
      applyGraphicsSettings,
    };
  } catch (error) {
    if (scene.isDisposed) {
      return { objectiveMeshes: new Map(), bushMeshes: new Map(), shopMeshes: new Map(), mapMaterials: [], waterMaterials: [] };
    }
    console.warn('Failed to load /models/harvest_valley.glb, falling back to procedural meshes:', error);
    const mapMaterials = renderProceduralFallback(scene, map);
    const shopMeshes = new Map<'blue' | 'red', Mesh[]>([
      ['blue', []],
      ['red', []],
    ]);
    for (const lm of map.landmarks) {
      if ((lm.id === 'blue_shop' || lm.id === 'red_shop') && (lm.team === 'blue' || lm.team === 'red')) {
        const pad = createShopPickFallback(lm.team, lm.position, lm.height, lm.radius, scene);
        shopMeshes.get(lm.team)?.push(pad);
        if (pad.material) mapMaterials.push(pad.material);
      }
    }
    return { objectiveMeshes: new Map(), bushMeshes: new Map(), shopMeshes, mapMaterials, waterMaterials: [] };
  }
}

function renderProceduralFallback(scene: Scene, map: MapDefinition): Material[] {
  const materials: Material[] = [];

  // Ground
  const ground = MeshBuilder.CreateBox(
    'map_ground_fallback',
    { width: 380, depth: 220, height: 2 },
    scene
  );
  ground.position = new Vector3(0, -1.0, 0);
  const groundMat = new StandardMaterial('groundFloorMatFallback', scene);
  groundMat.diffuseColor = new Color3(0.12, 0.15, 0.22);
  ground.material = groundMat;
  ground.isPickable = true;
  materials.push(groundMat);

  // Platforms
  for (const platform of map.platforms) {
    if (platform.height === 0 || platform.polygon.length < 3) continue;

    const platMesh = createPolygonSurface(
      `fallback_plat_${platform.id}`,
      platform.polygon,
      () => platform.height,
      scene
    );
    const platMat = new StandardMaterial(`fallback_mat_${platform.id}`, scene);
    platMat.diffuseColor = platform.id.includes('blue')
      ? new Color3(0.1, 0.25, 0.5)
      : new Color3(0.5, 0.15, 0.2);
    platMat.backFaceCulling = false;
    platMesh.material = platMat;
    platMesh.isPickable = true;
    materials.push(platMat);
  }

  // Walls
  const wallMat = new StandardMaterial('wallObstacleMatFallback', scene);
  wallMat.diffuseColor = new Color3(0.22, 0.27, 0.35);
  wallMat.backFaceCulling = false;
  materials.push(wallMat);

  for (let i = 0; i < map.staticObstacles.length; i++) {
    const obstacle = map.staticObstacles[i];
    if (!obstacle || obstacle.length < 3) continue;

    const wall = createPolygonSurface(
      `fallback_wall_${i}`,
      obstacle,
      () => 4.5,
      scene
    );
    wall.material = wallMat;
    wall.isPickable = false;
  }

  // Objectives (turrets, inhibitors, nexuses)
  const objMat = new StandardMaterial('fallbackObjectiveMat', scene);
  objMat.diffuseColor = new Color3(0.85, 0.55, 0.15);
  materials.push(objMat);

  for (const lm of map.landmarks) {
    if (!isBlockingObjective(lm)) continue;
    const r = lm.collisionRadius ?? lm.radius;
    const cyl = MeshBuilder.CreateCylinder(`fallback_obj_${lm.id}`, { diameter: r * 2, height: 5.0 }, scene);
    cyl.position = new Vector3(lm.position.x, lm.height + 2.5, lm.position.z);
    cyl.material = objMat;
    cyl.isPickable = false;
  }

  return materials;
}
