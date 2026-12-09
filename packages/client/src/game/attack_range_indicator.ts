import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
} from '@babylonjs/core';
import { getEntityWorldMetrics } from '@zoonexus/shared';

export class AttackRangeIndicator {
  private mesh: Mesh;
  private material: StandardMaterial;
  private visible = false;
  private currentRadius = getEntityWorldMetrics('champion').attackRange;

  constructor(scene: Scene) {
    const size = 1024;
    const dynamicTexture = new DynamicTexture('attack_range_texture', size, scene, true);
    dynamicTexture.hasAlpha = true;
    const ctx = dynamicTexture.getContext();

    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const r = (size / 2) - 16; // Margins for stroke & glow

    // Outer circle border with glow
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.08)'; // Subtle red/orange inner fill
    ctx.fill();

    ctx.shadowColor = '#ff2222';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = '#f87171'; // Crisp outline
    ctx.lineWidth = 6;
    ctx.stroke();

    // Secondary subtle dashed concentric accent ring
    ctx.beginPath();
    ctx.setLineDash([12, 16]);
    ctx.arc(cx, cy, r - 12, 0, 2 * Math.PI);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    dynamicTexture.update();

    this.material = new StandardMaterial('attack_range_mat', scene);
    this.material.diffuseTexture = dynamicTexture;
    this.material.useAlphaFromDiffuseTexture = true;
    this.material.emissiveColor = new Color3(1, 1, 1);
    this.material.disableLighting = true;
    this.material.backFaceCulling = false;
    this.material.disableDepthWrite = true;
    this.material.zOffset = -5;

    // Create horizontal ground circle flat on the terrain
    this.mesh = MeshBuilder.CreateGround('attack_range_ground', { width: 1, height: 1 }, scene);
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.renderingGroupId = 1;
    this.mesh.setEnabled(false);
  }

  public show(radiusMeters: number, initialPos?: { x: number; y: number; z: number }): void {
    this.currentRadius = radiusMeters;
    const diameter = radiusMeters * 2;
    this.mesh.scaling.set(diameter, 1, diameter);
    if (initialPos) {
      this.mesh.position.set(initialPos.x, initialPos.y + 0.08, initialPos.z);
    }
    this.mesh.setEnabled(true);
    this.visible = true;
  }

  public hide(): void {
    this.mesh.setEnabled(false);
    this.visible = false;
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public getRadius(): number {
    return this.currentRadius;
  }

  public updatePosition(x: number, y: number, z: number): void {
    if (!this.visible) return;
    this.mesh.position.set(x, y + 0.08, z);
  }

  public dispose(): void {
    this.mesh.dispose();
    this.material.dispose(true, true);
  }
}
