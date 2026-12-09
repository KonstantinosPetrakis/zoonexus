import { AbstractMesh, Scene, SmartArray } from '@babylonjs/core';

function isHiddenCollider(mesh: AbstractMesh): boolean {
  const n = mesh.name;
  return (
    mesh.layerMask === 0 ||
    n === 'map_ground_texture' ||
    n === '__root__' ||
    n.endsWith('___root__') ||
    n.startsWith('hb_root_') ||
    n.startsWith('platform_') ||
    n.startsWith('ramp_') ||
    n.startsWith('vat_picker_') ||
    n.startsWith('vat_shadow_proxy_')
  );
}

/**
 * Group stationary scenery by flat world AABBs and cache visible static meshes per camera matrix.
 */
export function indexArenaMeshes(scene: Scene, meshes: AbstractMesh[]): void {
  const stationary: AbstractMesh[] = [];
  const stationarySet = new Set<AbstractMesh>();

  for (const mesh of meshes) {
    if (mesh.isWorldMatrixFrozen && mesh.getTotalVertices() > 0 && mesh.isVisible && !isHiddenCollider(mesh)) {
      // Stationary meshes are already exact-AABB frustum-culled below, so skip Babylon's
      // redundant second isInFrustum() check inside _evaluateActiveMeshes.
      mesh.alwaysSelectAsActiveMesh = true;
      stationary.push(mesh);
      stationarySet.add(mesh);
    }
  }
  if (!stationary.length) return;

  const count = stationary.length;
  const bounds = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const box = stationary[i]!.getBoundingInfo().boundingBox;
    const base = i * 6;
    bounds[base] = box.minimumWorld.x;
    bounds[base + 1] = box.minimumWorld.y;
    bounds[base + 2] = box.minimumWorld.z;
    bounds[base + 3] = box.maximumWorld.x;
    bounds[base + 4] = box.maximumWorld.y;
    bounds[base + 5] = box.maximumWorld.z;
  }

  const dynamicContent: AbstractMesh[] = [];
  const dynamicSet = new Set<AbstractMesh>();
  const dynamicIndex = new Map<AbstractMesh, number>();
  for (const mesh of scene.meshes) {
    if (
      !stationarySet.has(mesh) &&
      !mesh.isDisposed() &&
      mesh.getTotalVertices() > 0 &&
      !isHiddenCollider(mesh) &&
      !(mesh.name.toLowerCase().includes('relic') && !mesh.isVisible)
    ) {
      dynamicSet.add(mesh);
      dynamicIndex.set(mesh, dynamicContent.length);
      dynamicContent.push(mesh);
    }
  }

  scene.onNewMeshAddedObservable.add((mesh) => {
    if (
      !stationarySet.has(mesh) &&
      !mesh.isDisposed() &&
      !mesh.isWorldMatrixFrozen &&
      !isHiddenCollider(mesh) &&
      !dynamicSet.has(mesh)
    ) {
      dynamicSet.add(mesh);
      dynamicIndex.set(mesh, dynamicContent.length);
      dynamicContent.push(mesh);
    }
  });
  scene.onMeshRemovedObservable.add((mesh) => {
    stationarySet.delete(mesh);
    if (!dynamicSet.delete(mesh)) return;
    const index = dynamicIndex.get(mesh);
    dynamicIndex.delete(mesh);
    if (index === undefined) return;
    const last = dynamicContent.pop()!;
    if (index < dynamicContent.length) {
      dynamicContent[index] = last;
      dynamicIndex.set(last, index);
    }
  });

  const visibleStationary: AbstractMesh[] = [];
  const candidates = new SmartArray<AbstractMesh>(256);
  const lastTransform = new Float32Array(16);
  let hasCachedTransform = false;

  scene.getActiveMeshCandidates = () => {
    const m = scene.getTransformMatrix().m;
    let same = hasCachedTransform;
    if (same) {
      for (let i = 0; i < 16; i++) {
        if (Math.abs(m[i]! - lastTransform[i]!) > 1e-5) {
          same = false;
          break;
        }
      }
    }

    if (!same) {
      for (let i = 0; i < 16; i++) lastTransform[i] = m[i]!;
      hasCachedTransform = true;
      visibleStationary.length = 0;
      const planes = scene.frustumPlanes;
      const p0 = planes[0]!, p1 = planes[1]!, p2 = planes[2]!;
      const p3 = planes[3]!, p4 = planes[4]!, p5 = planes[5]!;
      const n0x = p0.normal.x, n0y = p0.normal.y, n0z = p0.normal.z, d0 = p0.d;
      const n1x = p1.normal.x, n1y = p1.normal.y, n1z = p1.normal.z, d1 = p1.d;
      const n2x = p2.normal.x, n2y = p2.normal.y, n2z = p2.normal.z, d2 = p2.d;
      const n3x = p3.normal.x, n3y = p3.normal.y, n3z = p3.normal.z, d3 = p3.d;
      const n4x = p4.normal.x, n4y = p4.normal.y, n4z = p4.normal.z, d4 = p4.d;
      const n5x = p5.normal.x, n5y = p5.normal.y, n5z = p5.normal.z, d5 = p5.d;

      for (let i = 0; i < count; i++) {
        const mesh = stationary[i]!;
        if (mesh.isDisposed()) continue;
        const base = i * 6;
        const minX = bounds[base]!, minY = bounds[base + 1]!, minZ = bounds[base + 2]!;
        const maxX = bounds[base + 3]!, maxY = bounds[base + 4]!, maxZ = bounds[base + 5]!;
        if (n0x * (n0x >= 0 ? maxX : minX) + n0y * (n0y >= 0 ? maxY : minY) + n0z * (n0z >= 0 ? maxZ : minZ) + d0 < 0) continue;
        if (n1x * (n1x >= 0 ? maxX : minX) + n1y * (n1y >= 0 ? maxY : minY) + n1z * (n1z >= 0 ? maxZ : minZ) + d1 < 0) continue;
        if (n2x * (n2x >= 0 ? maxX : minX) + n2y * (n2y >= 0 ? maxY : minY) + n2z * (n2z >= 0 ? maxZ : minZ) + d2 < 0) continue;
        if (n3x * (n3x >= 0 ? maxX : minX) + n3y * (n3y >= 0 ? maxY : minY) + n3z * (n3z >= 0 ? maxZ : minZ) + d3 < 0) continue;
        if (n4x * (n4x >= 0 ? maxX : minX) + n4y * (n4y >= 0 ? maxY : minY) + n4z * (n4z >= 0 ? maxZ : minZ) + d4 < 0) continue;
        if (n5x * (n5x >= 0 ? maxX : minX) + n5y * (n5y >= 0 ? maxY : minY) + n5z * (n5z >= 0 ? maxZ : minZ) + d5 < 0) continue;
        visibleStationary.push(mesh);
      }
    }

    candidates.reset();
    for (let i = 0; i < visibleStationary.length; i++) candidates.push(visibleStationary[i]!);
    for (let i = 0; i < dynamicContent.length; i++) {
      const mesh = dynamicContent[i]!;
      if (
        mesh.isVisible &&
        mesh.isEnabled(false) &&
        (mesh.parent === null || mesh.isEnabled(true)) &&
        mesh.getTotalVertices() > 0
      ) {
        candidates.push(mesh);
      }
    }
    return candidates;
  };
}
