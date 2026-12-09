import { Mesh, MeshBuilder, Scene, Vector3, VertexData } from '@babylonjs/core';

export type VfxPrimitiveKind =
  | 'unit_ground'
  | 'unit_plane'
  | 'unit_cylinder_open'
  | 'unit_cylinder_tapered'
  | 'unit_cylinder_solid'
  | 'unit_bolt_cone'
  | 'unit_hemisphere'
  | 'unit_sphere';

export interface VfxMeshAcquireOptions {
  name: string;
  renderingGroupId?: number;
  billboardMode?: number;
}

const PREWARM_COUNTS: Readonly<Record<VfxPrimitiveKind, number>> = {
  unit_ground: 24,
  unit_plane: 6,
  unit_cylinder_open: 4,
  unit_cylinder_tapered: 6,
  unit_cylinder_solid: 6,
  unit_bolt_cone: 6,
  unit_hemisphere: 4,
  unit_sphere: 10,
};

const POOL_CAP_DEFAULT = 24;
const POOL_CAP_GROUND = 48;

export function createFlameLinesConeMesh(
  name: string,
  scene: Scene,
  range: number,
  halfAngleRad: number
): Mesh {
  const rows = 14;
  const cols = 18;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const dist = 0.25 + v * Math.max(0.1, range - 0.25);
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const angle = (u - 0.5) * 2 * halfAngleRad;
      const x = Math.sin(angle) * dist;
      const z = Math.cos(angle) * dist;
      const y = 0.12 + v * 0.22 + 0.18 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
      positions.push(x, y, z);
      normals.push(0, 1, 0);
      uvs.push(u, v);
      if (r < rows && c < cols) {
        const a = r * (cols + 1) + c;
        const b = a + cols + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  mesh.renderingGroupId = 1;
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}

function buildPrimitiveMesh(kind: VfxPrimitiveKind, name: string, scene: Scene): Mesh {
  switch (kind) {
    case 'unit_ground':
      return MeshBuilder.CreateGround(name, { width: 1, height: 1 }, scene);
    case 'unit_plane':
      return MeshBuilder.CreatePlane(name, { size: 1 }, scene);
    case 'unit_cylinder_open':
      return MeshBuilder.CreateCylinder(
        name,
        { diameterTop: 1, diameterBottom: 1, height: 1, tessellation: 24, cap: Mesh.NO_CAP },
        scene
      );
    case 'unit_cylinder_tapered':
      return MeshBuilder.CreateCylinder(
        name,
        { diameterTop: 0.65, diameterBottom: 1.0, height: 1, tessellation: 24, cap: Mesh.NO_CAP },
        scene
      );
    case 'unit_cylinder_solid':
      return MeshBuilder.CreateCylinder(name, { diameter: 1, height: 1, tessellation: 12 }, scene);
    case 'unit_bolt_cone':
      return MeshBuilder.CreateCylinder(
        name,
        { diameterBottom: 0.14, diameterTop: 0.38, height: 0.85, tessellation: 10 },
        scene
      );
    case 'unit_hemisphere':
      return MeshBuilder.CreateSphere(name, { diameter: 1, segments: 18, slice: 0.5 }, scene);
    case 'unit_sphere':
      return MeshBuilder.CreateSphere(name, { diameter: 1, segments: 18 }, scene);
  }
}

function configureAcquiredMesh(mesh: Mesh, options: VfxMeshAcquireOptions): void {
  mesh.name = options.name;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.parent = null;
  mesh.position.set(0, 0, 0);
  mesh.rotationQuaternion = null;
  mesh.rotation.set(0, 0, 0);
  mesh.scaling.set(1, 1, 1);
  mesh.visibility = 1;
  mesh.renderingGroupId = options.renderingGroupId ?? 1;
  mesh.billboardMode = options.billboardMode ?? Mesh.BILLBOARDMODE_NONE;
  mesh.setEnabled(true);
}

/**
 * Scene-scoped pool for shared VFX unit primitives, updatable lightning tubes,
 * and custom flame cone meshes to eliminate runtime VBO/IBO allocations.
 */
export class VfxMeshPool {
  private readonly primitivePools = new Map<VfxPrimitiveKind, Mesh[]>();
  private readonly tubePools = new Map<string, Mesh[]>();
  private readonly flameConePools = new Map<string, Mesh[]>();
  private prewarmed = false;

  constructor(private readonly scene: Scene) {}

  public prewarm(): void {
    if (this.prewarmed || this.scene.isDisposed) return;
    this.prewarmed = true;

    for (const [kind, count] of Object.entries(PREWARM_COUNTS) as Array<[VfxPrimitiveKind, number]>) {
      const bucket = this.getOrCreateBucket(this.primitivePools, kind);
      while (bucket.length < count) {
        const mesh = buildPrimitiveMesh(kind, `__vfx_pool_${kind}`, this.scene);
        mesh.isPickable = false;
        mesh.receiveShadows = false;
        mesh.alwaysSelectAsActiveMesh = true;
        mesh.setEnabled(false);
        bucket.push(mesh);
      }
    }

    // Seed updatable tubes for chain lightning (5 points, tess 6) and smite (6 points, tess 8).
    this.seedUpdatableTubes(5, 6, 4);
    this.seedUpdatableTubes(6, 8, 2);

    // Seed Ignatius Q flame cones for standard & empowered widths at 65 deg.
    const halfAngleRad = ((65 * Math.PI) / 180) / 2;
    this.seedFlameCone(5.5, halfAngleRad, 1);
    this.seedFlameCone(10.5, halfAngleRad, 1);
  }

  private seedUpdatableTubes(pointCount: number, tessellation: number, count: number): void {
    const key = `${pointCount}_${tessellation}`;
    const bucket = this.getOrCreateBucket(this.tubePools, key);
    if (bucket.length >= count) return;
    const dummyPath = Array.from({ length: pointCount }, (_, idx) => new Vector3(0, idx * 0.5, 0));
    while (bucket.length < count) {
      const mesh = MeshBuilder.CreateTube(
        `__vfx_pool_tube_${key}`,
        { path: dummyPath, radius: 0.1, tessellation, updatable: true },
        this.scene
      );
      mesh.isPickable = false;
      mesh.receiveShadows = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.renderingGroupId = 2;
      mesh.setEnabled(false);
      bucket.push(mesh);
    }
  }

  private seedFlameCone(range: number, halfAngleRad: number, count: number): void {
    const key = this.getFlameConeKey(range, halfAngleRad);
    const bucket = this.getOrCreateBucket(this.flameConePools, key);
    while (bucket.length < count) {
      const mesh = createFlameLinesConeMesh(`__vfx_pool_cone_${key}`, this.scene, range, halfAngleRad);
      mesh.setEnabled(false);
      bucket.push(mesh);
    }
  }

  public acquire(kind: VfxPrimitiveKind, options: VfxMeshAcquireOptions): Mesh {
    const bucket = this.primitivePools.get(kind);
    let mesh = bucket?.pop();
    if (!mesh || mesh.isDisposed()) {
      mesh = buildPrimitiveMesh(kind, options.name, this.scene);
    }
    configureAcquiredMesh(mesh, options);
    return mesh;
  }

  public release(kind: VfxPrimitiveKind, mesh: Mesh): void {
    if (this.scene.isDisposed || mesh.isDisposed()) return;
    mesh.parent = null;
    mesh.setEnabled(false);
    mesh.name = `__vfx_pool_${kind}`;
    mesh.visibility = 1;
    const bucket = this.getOrCreateBucket(this.primitivePools, kind);
    const cap = kind === 'unit_ground' ? POOL_CAP_GROUND : POOL_CAP_DEFAULT;
    if (bucket.length < cap) {
      bucket.push(mesh);
    } else {
      mesh.dispose(false, false);
    }
  }

  public acquireUpdatableTube(
    name: string,
    path: Vector3[],
    radius: number,
    tessellation: number
  ): { mesh: Mesh; key: string } {
    const key = `${path.length}_${tessellation}`;
    const bucket = this.tubePools.get(key);
    let mesh = bucket?.pop();
    if (mesh && !mesh.isDisposed()) {
      MeshBuilder.CreateTube(name, { path, radius, tessellation, instance: mesh }, this.scene);
    } else {
      mesh = MeshBuilder.CreateTube(
        name,
        { path, radius, tessellation, updatable: true },
        this.scene
      );
    }
    configureAcquiredMesh(mesh, { name, renderingGroupId: 2 });
    return { mesh, key };
  }

  public releaseUpdatableTube(mesh: Mesh, key: string): void {
    if (this.scene.isDisposed || mesh.isDisposed()) return;
    mesh.parent = null;
    mesh.setEnabled(false);
    mesh.name = `__vfx_pool_tube_${key}`;
    mesh.visibility = 1;
    const bucket = this.getOrCreateBucket(this.tubePools, key);
    if (bucket.length < POOL_CAP_DEFAULT) {
      bucket.push(mesh);
    } else {
      mesh.dispose(false, false);
    }
  }

  public getFlameConeKey(range: number, halfAngleRad: number): string {
    return `${Math.round(range * 2)}_${Math.round(halfAngleRad * 100)}`;
  }

  public acquireFlameConeMesh(
    name: string,
    range: number,
    halfAngleRad: number
  ): { mesh: Mesh; key: string } {
    const key = this.getFlameConeKey(range, halfAngleRad);
    const bucket = this.flameConePools.get(key);
    let mesh = bucket?.pop();
    if (!mesh || mesh.isDisposed()) {
      mesh = createFlameLinesConeMesh(name, this.scene, range, halfAngleRad);
    }
    configureAcquiredMesh(mesh, { name, renderingGroupId: 1 });
    return { mesh, key };
  }

  public releaseFlameConeMesh(mesh: Mesh, key: string): void {
    if (this.scene.isDisposed || mesh.isDisposed()) return;
    mesh.parent = null;
    mesh.setEnabled(false);
    mesh.name = `__vfx_pool_cone_${key}`;
    mesh.visibility = 1;
    const bucket = this.getOrCreateBucket(this.flameConePools, key);
    if (bucket.length < 12) {
      bucket.push(mesh);
    } else {
      mesh.dispose(false, false);
    }
  }

  private getOrCreateBucket<K>(map: Map<K, Mesh[]>, key: K): Mesh[] {
    let bucket = map.get(key);
    if (!bucket) {
      bucket = [];
      map.set(key, bucket);
    }
    return bucket;
  }

  public dispose(): void {
    for (const bucket of this.primitivePools.values()) {
      for (const m of bucket) m.dispose(false, false);
    }
    this.primitivePools.clear();
    for (const bucket of this.tubePools.values()) {
      for (const m of bucket) m.dispose(false, false);
    }
    this.tubePools.clear();
    for (const bucket of this.flameConePools.values()) {
      for (const m of bucket) m.dispose(false, false);
    }
    this.flameConePools.clear();
  }
}
