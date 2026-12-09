import {
  Color3,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import { Polyline } from './types';

export class PolylineRenderer {
  private scene: Scene;
  private meshes: Mesh[] = [];
  private materials = new Map<string, StandardMaterial>();

  constructor(scene: Scene) {
    this.scene = scene;
  }

  private getMaterial(hexColor: string): StandardMaterial {
    const existing = this.materials.get(hexColor);
    if (existing) return existing;

    const color = Color3.FromHexString(hexColor);
    const mat = new StandardMaterial(`mat_poly_${hexColor}`, this.scene);
    mat.diffuseColor = color;
    mat.emissiveColor = color.scale(0.8);
    mat.disableLighting = true;
    this.materials.set(hexColor, mat);
    return mat;
  }

  public update(polylines: Polyline[]): void {
    // Clear previous meshes
    for (const mesh of this.meshes) {
      mesh.dispose(false, true);
    }
    this.meshes = [];

    const ELEVATION_OFFSET = 0.25; // Elevation above ground to avoid z-fighting with terrain

    for (const poly of polylines) {
      if (!poly.visible || poly.points.length === 0) continue;

      const mat = this.getMaterial(poly.color);
      const color3 = Color3.FromHexString(poly.color);

      // 1. Draw Polyline Line Strip
      if (poly.points.length >= 2) {
        const linePoints = poly.points.map(
          (p) => new Vector3(p.x, p.y + ELEVATION_OFFSET, p.z)
        );

        const lineMesh = MeshBuilder.CreateLines(
          `poly_line_${poly.id}`,
          { points: linePoints, updatable: false },
          this.scene
        );
        lineMesh.color = color3;
        lineMesh.isPickable = false;
        this.meshes.push(lineMesh);
      }

      // 2. Draw Sphere Waypoint Markers
      for (let i = 0; i < poly.points.length; i++) {
        const pt = poly.points[i]!;
        const isStart = i === 0;
        const isEnd = i === poly.points.length - 1 && poly.points.length > 1;

        const diameter = isStart || isEnd ? 0.7 : 0.45;
        const sphere = MeshBuilder.CreateSphere(
          `poly_pt_${poly.id}_${i}`,
          { diameter, segments: 12 },
          this.scene
        );
        sphere.position.set(pt.x, pt.y + ELEVATION_OFFSET, pt.z);
        sphere.isPickable = false;

        // Custom highlight for start/end nodes
        if (isStart) {
          const startMat = this.getMaterial('#22c55e'); // Vibrant Green for Start
          sphere.material = startMat;
        } else if (isEnd) {
          const endMat = this.getMaterial('#eab308'); // Vibrant Gold for End
          sphere.material = endMat;
        } else {
          sphere.material = mat;
        }

        this.meshes.push(sphere);
      }
    }
  }

  public dispose(): void {
    for (const mesh of this.meshes) {
      mesh.dispose();
    }
    this.meshes = [];

    for (const mat of this.materials.values()) {
      mat.dispose();
    }
    this.materials.clear();
  }
}
