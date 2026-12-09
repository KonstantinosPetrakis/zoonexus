import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
} from '@babylonjs/core';
import { clampToRange } from '@zoonexus/shared';

export type SpellIndicatorShape = 'circle' | 'line' | 'cone' | 'self_ring';

export interface SpellRangeIndicatorShowOptions {
  restrictAoEToNorth?: boolean;
  initialCursorPos?: { x: number; y: number; z: number } | null;
  resolveGroundY?: (x: number, z: number) => number;
  shape?: SpellIndicatorShape;
  widthMeters?: number;
  angleDeg?: number;
}

export class SpellRangeIndicator {
  private rangeMesh: Mesh;
  private aoeMesh: Mesh;
  private dirMesh: Mesh;
  private dirTex: DynamicTexture;
  private rangeMat: StandardMaterial;
  private aoeMat: StandardMaterial;
  private dirMat: StandardMaterial;
  private isVisible = false;
  private hasAoE = false;
  private activeShape: SpellIndicatorShape = 'circle';
  private lastDirCacheKey = '';
  private currentRangeMeters = 0;
  private restrictAoEToNorth = true;
  private resolveGroundY?: (x: number, z: number) => number;

  constructor(scene: Scene) {

    // 1. Range Indicator Ground Circle (Cyan / Violet)
    const size = 1024;
    const rangeTex = new DynamicTexture('spell_range_texture', size, scene, true);
    rangeTex.hasAlpha = true;
    const ctx = rangeTex.getContext();
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - 16;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(168, 85, 247, 0.08)';
    ctx.fill();

    ctx.shadowColor = '#c084fc';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.beginPath();
    ctx.setLineDash([10, 14]);
    ctx.arc(cx, cy, r - 10, 0, 2 * Math.PI);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    rangeTex.update();

    this.rangeMat = new StandardMaterial('spell_range_mat', scene);
    this.rangeMat.diffuseTexture = rangeTex;
    this.rangeMat.useAlphaFromDiffuseTexture = true;
    this.rangeMat.emissiveColor = new Color3(1, 1, 1);
    this.rangeMat.disableLighting = true;
    this.rangeMat.backFaceCulling = false;
    this.rangeMat.disableDepthWrite = true;
    this.rangeMat.zOffset = -6;

    this.rangeMesh = MeshBuilder.CreateGround('spell_range_ground', { width: 1, height: 1 }, scene);
    this.rangeMesh.material = this.rangeMat;
    this.rangeMesh.isPickable = false;
    this.rangeMesh.renderingGroupId = 1;
    this.rangeMesh.setEnabled(false);

    // 2. Secondary AoE Reticle Circle (cursor-centered)
    const aoeTex = new DynamicTexture('spell_aoe_texture', 512, scene, true);
    aoeTex.hasAlpha = true;
    const aoeCtx = aoeTex.getContext();
    aoeCtx.clearRect(0, 0, 512, 512);

    const acx = 256;
    const acy = 256;
    const ar = 256 - 12;

    aoeCtx.save();
    aoeCtx.beginPath();
    aoeCtx.arc(acx, acy, ar, 0, 2 * Math.PI);
    aoeCtx.fillStyle = 'rgba(236, 72, 153, 0.15)';
    aoeCtx.fill();

    aoeCtx.shadowColor = '#f472b6';
    aoeCtx.shadowBlur = 10;
    aoeCtx.strokeStyle = '#f472b6';
    aoeCtx.lineWidth = 5;
    aoeCtx.stroke();
    aoeCtx.restore();

    aoeTex.update();

    this.aoeMat = new StandardMaterial('spell_aoe_mat', scene);
    this.aoeMat.diffuseTexture = aoeTex;
    this.aoeMat.useAlphaFromDiffuseTexture = true;
    this.aoeMat.emissiveColor = new Color3(1, 1, 1);
    this.aoeMat.disableLighting = true;
    this.aoeMat.backFaceCulling = false;
    this.aoeMat.disableDepthWrite = true;
    this.aoeMat.zOffset = -7;

    this.aoeMesh = MeshBuilder.CreateGround('spell_aoe_ground', { width: 1, height: 1 }, scene);
    this.aoeMesh.material = this.aoeMat;
    this.aoeMesh.isPickable = false;
    this.aoeMesh.renderingGroupId = 1;
    this.aoeMesh.setEnabled(false);

    // 3. Directional Line / Cone Reticle (caster-anchored toward cursor)
    this.dirTex = new DynamicTexture('spell_dir_texture', 512, scene, true);
    this.dirTex.hasAlpha = true;
    this.dirTex.getContext().clearRect(0, 0, 512, 512);
    this.dirTex.update();
    this.dirMat = new StandardMaterial('spell_dir_mat', scene);
    this.dirMat.diffuseTexture = this.dirTex;
    this.dirMat.useAlphaFromDiffuseTexture = true;
    this.dirMat.emissiveColor = new Color3(1, 1, 1);
    this.dirMat.disableLighting = true;
    this.dirMat.backFaceCulling = false;
    this.dirMat.disableDepthWrite = true;
    this.dirMat.zOffset = -7;

    this.dirMesh = MeshBuilder.CreateGround('spell_dir_ground', { width: 1, height: 1 }, scene);
    this.dirMesh.material = this.dirMat;
    this.dirMesh.isPickable = false;
    this.dirMesh.renderingGroupId = 1;
    this.dirMesh.setEnabled(false);
  }

  private redrawDirectionalTexture(
    shape: 'line' | 'cone',
    rangeMeters: number,
    widthMeters: number,
    angleDeg: number
  ): void {
    const key = `${shape}:${rangeMeters.toFixed(2)}:${widthMeters.toFixed(2)}:${angleDeg.toFixed(1)}`;
    if (key === this.lastDirCacheKey) return;
    this.lastDirCacheKey = key;

    const size = 512;
    const ctx = this.dirTex.getContext();
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;
    const radiusPx = size / 2 - 14;

    ctx.save();
    if (shape === 'line') {
      const halfWidthPx = Math.max(8, Math.min(cx - 12, ((widthMeters / 2) / Math.max(0.5, rangeMeters)) * radiusPx));
      ctx.beginPath();
      ctx.rect(cx - halfWidthPx, cy - radiusPx, halfWidthPx * 2, radiusPx);
      ctx.fillStyle = 'rgba(249, 115, 22, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Forward chevron tip
      ctx.beginPath();
      ctx.moveTo(cx - halfWidthPx * 0.75, cy - radiusPx + 18);
      ctx.lineTo(cx, cy - radiusPx + 4);
      ctx.lineTo(cx + halfWidthPx * 0.75, cy - radiusPx + 18);
      ctx.strokeStyle = '#fed7aa';
      ctx.lineWidth = 4;
      ctx.stroke();
    } else {
      const halfRad = ((angleDeg * Math.PI) / 180) / 2;
      const startAngle = -Math.PI / 2 - halfRad;
      const endAngle = -Math.PI / 2 + halfRad;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radiusPx, startAngle, endAngle);
      ctx.closePath();
      ctx.fillStyle = 'rgba(249, 115, 22, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.restore();
    this.dirTex.update();
  }

  public show(
    rangeMeters: number,
    championPos: { x: number; y: number; z: number },
    aoeRadiusMeters?: number,
    options?: SpellRangeIndicatorShowOptions
  ): void {
    this.currentRangeMeters = rangeMeters;
    this.restrictAoEToNorth = options?.restrictAoEToNorth ?? true;
    this.resolveGroundY = options?.resolveGroundY;
    this.activeShape = options?.shape ?? 'circle';

    const diameter = rangeMeters * 2;
    this.rangeMesh.scaling.set(diameter, 1, diameter);
    this.rangeMesh.position.set(championPos.x, championPos.y + 0.09, championPos.z);
    this.rangeMesh.setEnabled(true);

    if (this.activeShape === 'line' || this.activeShape === 'cone') {
      this.hasAoE = false;
      this.aoeMesh.setEnabled(false);
      this.redrawDirectionalTexture(
        this.activeShape,
        rangeMeters,
        options?.widthMeters ?? 2.0,
        options?.angleDeg ?? 65
      );
      this.dirMesh.scaling.set(diameter, 1, diameter);
      this.dirMesh.setEnabled(true);
      this.isVisible = true;
      this.updateDirectionalAim(championPos, options?.initialCursorPos);
      return;
    }

    this.dirMesh.setEnabled(false);
    if (aoeRadiusMeters && aoeRadiusMeters > 0) {
      this.hasAoE = true;
      const aoeDiameter = aoeRadiusMeters * 2;
      this.aoeMesh.scaling.set(aoeDiameter, 1, aoeDiameter);
      this.aoeMesh.setEnabled(true);
      this.isVisible = true;
      this.updateAoEPosition(championPos, options?.initialCursorPos);
    } else {
      this.hasAoE = false;
      this.aoeMesh.setEnabled(false);
      this.isVisible = true;
    }
  }

  private updateDirectionalAim(
    championPos: { x: number; y: number; z: number },
    cursorGroundPos?: { x: number; y: number; z: number } | null
  ): void {
    this.dirMesh.position.set(championPos.x, championPos.y + 0.11, championPos.z);
    if (cursorGroundPos) {
      const dx = cursorGroundPos.x - championPos.x;
      const dz = cursorGroundPos.z - championPos.z;
      if (dx * dx + dz * dz > 1e-4) {
        this.dirMesh.rotation.y = Math.atan2(dx, dz);
        return;
      }
    }
    this.dirMesh.rotation.y = 0;
  }

  private updateAoEPosition(
    championPos: { x: number; y: number; z: number },
    cursorGroundPos?: { x: number; y: number; z: number } | null
  ): void {
    const origin = { x: championPos.x, z: championPos.z };
    const defaultPreviewZ = championPos.z + Math.max(2, this.currentRangeMeters * 0.75);
    const targetZ = cursorGroundPos
      ? (this.restrictAoEToNorth && cursorGroundPos.z <= championPos.z ? defaultPreviewZ : cursorGroundPos.z)
      : defaultPreviewZ;
    const targetX = cursorGroundPos ? cursorGroundPos.x : championPos.x;

    const clamped = clampToRange(origin, { x: targetX, z: targetZ }, this.currentRangeMeters);
    const groundY = this.resolveGroundY
      ? this.resolveGroundY(clamped.x, clamped.z)
      : (cursorGroundPos ? cursorGroundPos.y : championPos.y);
    this.aoeMesh.position.set(clamped.x, groundY + 0.1, clamped.z);
  }

  public update(
    championPos: { x: number; y: number; z: number },
    cursorGroundPos?: { x: number; y: number; z: number } | null
  ): void {
    if (!this.isVisible) return;

    this.rangeMesh.position.set(championPos.x, championPos.y + 0.09, championPos.z);

    if (this.activeShape === 'line' || this.activeShape === 'cone') {
      this.updateDirectionalAim(championPos, cursorGroundPos);
      return;
    }

    if (this.hasAoE) {
      this.updateAoEPosition(championPos, cursorGroundPos);
    }
  }

  public hide(): void {
    if (!this.isVisible) return;
    this.rangeMesh.setEnabled(false);
    this.aoeMesh.setEnabled(false);
    this.dirMesh.setEnabled(false);
    this.isVisible = false;
    this.hasAoE = false;
    this.activeShape = 'circle';
    this.restrictAoEToNorth = true;
    this.resolveGroundY = undefined;
  }

  public dispose(): void {
    this.hide();
    this.rangeMesh.dispose();
    this.aoeMesh.dispose();
    this.dirMesh.dispose();
    this.rangeMat.dispose();
    this.aoeMat.dispose();
    this.dirMat.dispose();
    this.dirTex.dispose();
  }
}
