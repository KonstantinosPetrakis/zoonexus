import {
  Color3,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';

export class NexusExplosionEffect {
  private ring: Mesh;
  private dome: Mesh;
  private ringMat: StandardMaterial;
  private domeMat: StandardMaterial;
  private isDisposed = false;
  private observer: ReturnType<Scene['onBeforeRenderObservable']['add']> = null;

  constructor(scene: Scene, position: Vector3, nexusTeam: 'blue' | 'red') {
    const isBlue = nexusTeam === 'blue';
    const primaryColor = isBlue ? new Color3(0.2, 0.55, 1.0) : new Color3(1.0, 0.2, 0.2);
    const brightColor = isBlue ? new Color3(0.5, 0.85, 1.0) : new Color3(1.0, 0.6, 0.3);

    // 1. Expanding Ground Shockwave Ring / Arc
    this.ring = MeshBuilder.CreateTorus(
      `nexus_shockwave_${Date.now()}`,
      { diameter: 6, thickness: 0.9, tessellation: 48 },
      scene
    );
    this.ring.position = new Vector3(position.x, position.y + 0.3, position.z);

    this.ringMat = new StandardMaterial(`nexus_shockwave_mat_${Date.now()}`, scene);
    this.ringMat.emissiveColor = brightColor;
    this.ringMat.disableLighting = true;
    this.ringMat.alpha = 0.95;
    this.ringMat.backFaceCulling = false;
    this.ring.material = this.ringMat;

    // 2. Expanding Energy Dome (takes over framing)
    this.dome = MeshBuilder.CreateSphere(
      `nexus_dome_${Date.now()}`,
      { diameter: 4, segments: 24 },
      scene
    );
    this.dome.position = new Vector3(position.x, position.y + 1.5, position.z);

    this.domeMat = new StandardMaterial(`nexus_dome_mat_${Date.now()}`, scene);
    this.domeMat.emissiveColor = primaryColor;
    this.domeMat.disableLighting = true;
    this.domeMat.alpha = 0.75;
    this.domeMat.backFaceCulling = false;
    this.dome.material = this.domeMat;

    // 3. Animation loop over 3.0 seconds
    const durationSec = 3.0;
    let elapsed = 0;

    this.observer = scene.onBeforeRenderObservable.add(() => {
      if (this.isDisposed) return;

      const dt = scene.getEngine().getDeltaTime() / 1000;
      elapsed += dt;
      const progress = Math.min(1, elapsed / durationSec);

      // Fast explosive expansion slowing down near edge
      const ringScale = 1 + Math.pow(progress, 0.65) * 45; // Expands to ~45m radius
      this.ring.scaling.set(ringScale, 1.0, ringScale);

      const domeScale = 1 + Math.pow(progress, 0.75) * 35;
      this.dome.scaling.set(domeScale, domeScale * 0.75, domeScale);

      // Alpha fade out
      const fade = Math.max(0, 1 - Math.pow(progress, 1.4));
      this.ringMat.alpha = 0.95 * fade;
      this.domeMat.alpha = 0.75 * fade;

      if (progress >= 1) {
        this.dispose();
      }
    });
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    if (this.observer) {
      this.observer.remove();
      this.observer = null;
    }

    this.ring.dispose();
    this.dome.dispose();
    this.ringMat.dispose();
    this.domeMat.dispose();
  }
}
