import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import {
  ALTAR_LOCKOUT_DURATION_SECONDS,
  ALTAR_UNLOCK_TIME_SECONDS,
  EntitySnapshot,
  HARVEST_VALLEY_ALTARS,
} from '@zoonexus/shared';

type AltarStateType = NonNullable<EntitySnapshot['altarState']>;
type AltarTeam = 'blue' | 'red' | 'neutral';

interface AltarVisualEntry {
  id: number;
  altarId: string;
  radius: number;
  basePos: { x: number; y: number; z: number };
  state: AltarStateType;
  controllingTeam: AltarTeam;
  capturingTeam: 'blue' | 'red' | null;
  progress: number;
  lockoutSec: number;
  groundMesh: Mesh;
  groundTexture: DynamicTexture;
  groundMat: StandardMaterial;
  crystalMesh: Mesh;
  crystalMat: StandardMaterial;
  bannerMesh: Mesh;
  bannerTexture: DynamicTexture;
  bannerMat: StandardMaterial;
  elapsed: number;
  lastGroundKey: string;
  lastBannerKey: string;
}

function getTeamHex(team: AltarTeam): { primary: string; glow: string; fill: string } {
  if (team === 'blue') {
    return { primary: '#38bdf8', glow: '#0ea5e9', fill: 'rgba(56, 189, 248, 0.14)' };
  }
  if (team === 'red') {
    return { primary: '#ef4444', glow: '#f87171', fill: 'rgba(239, 68, 68, 0.14)' };
  }
  return { primary: '#facc15', glow: '#fde047', fill: 'rgba(250, 204, 21, 0.10)' };
}

function getTeamColor3(team: AltarTeam, isLocked: boolean): { diffuse: Color3; emissive: Color3 } {
  if (isLocked && team === 'neutral') {
    return { diffuse: new Color3(0.45, 0.5, 0.58), emissive: new Color3(0.15, 0.18, 0.22) };
  }
  if (team === 'blue') {
    return isLocked
      ? { diffuse: new Color3(0.2, 0.45, 0.72), emissive: new Color3(0.08, 0.22, 0.4) }
      : { diffuse: new Color3(0.22, 0.74, 0.98), emissive: new Color3(0.1, 0.45, 0.85) };
  }
  if (team === 'red') {
    return isLocked
      ? { diffuse: new Color3(0.65, 0.22, 0.24), emissive: new Color3(0.32, 0.08, 0.08) }
      : { diffuse: new Color3(0.95, 0.26, 0.26), emissive: new Color3(0.7, 0.12, 0.12) };
  }
  return { diffuse: new Color3(0.98, 0.8, 0.18), emissive: new Color3(0.55, 0.4, 0.05) };
}

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export class AltarRenderer {
  private readonly scene: Scene;
  private readonly entries = new Map<number, AltarVisualEntry>();
  private gameTimeSeconds = 0;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  public syncAltar(snap: EntitySnapshot, gameTimeSeconds: number): void {
    this.gameTimeSeconds = gameTimeSeconds;
    const altarId = snap.altarId ?? `altar_${snap.id}`;
    const fallbackRadius = HARVEST_VALLEY_ALTARS[altarId]?.radius ?? 10.54;
    const radius = snap.altarRadius ?? fallbackRadius;
    const state: AltarStateType = snap.altarState ?? 'LOCKED_PRE_MATCH';
    const controllingTeam: AltarTeam = snap.controllingTeam ?? 'neutral';
    const capturingTeam = snap.altarCapturingTeam ?? null;
    const progress =
      snap.altarProgress !== undefined
        ? Math.max(0, Math.min(1, snap.altarProgress))
        : controllingTeam !== 'neutral'
          ? 1
          : 0;
    const lockoutSec =
      state === 'LOCKED_PRE_MATCH'
        ? Math.max(0, ALTAR_UNLOCK_TIME_SECONDS - gameTimeSeconds)
        : (snap.altarLockoutSec ?? 0);

    let entry = this.entries.get(snap.id);
    if (!entry) {
      entry = this.createEntry(snap.id, altarId, radius, snap.position);
      this.entries.set(snap.id, entry);
    }

    entry.radius = radius;
    entry.basePos.x = snap.position.x;
    entry.basePos.y = snap.position.yVisual;
    entry.basePos.z = snap.position.z;
    entry.state = state;
    entry.controllingTeam = controllingTeam;
    entry.capturingTeam = capturingTeam;
    entry.progress = progress;
    entry.lockoutSec = lockoutSec;

    this.refreshVisuals(entry);
  }

  public pruneMissing(activeIds: Set<number>): void {
    for (const [id, entry] of this.entries.entries()) {
      if (!activeIds.has(id)) {
        this.disposeEntry(entry);
        this.entries.delete(id);
      }
    }
  }

  public update(dt: number): void {
    for (const entry of this.entries.values()) {
      entry.elapsed += dt;
      const isCapturing = entry.state === 'CAPTURING';
      const spinSpeed = isCapturing ? 1.8 : 0.75;
      entry.crystalMesh.rotation.y += spinSpeed * dt;
      entry.crystalMesh.position.y =
        entry.basePos.y + 2.3 + Math.sin(entry.elapsed * (isCapturing ? 4.2 : 2.0)) * 0.16;

      if (isCapturing) {
        const pulse = 1.0 + 0.08 * Math.sin(entry.elapsed * 6.0);
        entry.crystalMesh.scaling.set(pulse, pulse * 1.35, pulse);
      } else {
        entry.crystalMesh.scaling.set(1.0, 1.35, 1.0);
      }
    }
  }

  private createEntry(
    id: number,
    altarId: string,
    radius: number,
    pos: { x: number; yVisual: number; z: number }
  ): AltarVisualEntry {
    const groundTexture = new DynamicTexture(`altar_ring_tex_${id}`, 512, this.scene, true);
    groundTexture.hasAlpha = true;

    const groundMat = new StandardMaterial(`altar_ring_mat_${id}`, this.scene);
    groundMat.diffuseTexture = groundTexture;
    groundMat.useAlphaFromDiffuseTexture = true;
    groundMat.emissiveColor = new Color3(1, 1, 1);
    groundMat.disableLighting = true;
    groundMat.backFaceCulling = false;
    groundMat.disableDepthWrite = true;
    groundMat.zOffset = -4;

    // Place slightly above the 0.35m GLB AltarPad top so it never z-fights or clips under the pad
    const groundMesh = MeshBuilder.CreateGround(
      `altar_ring_${id}`,
      { width: radius * 2, height: radius * 2 },
      this.scene
    );
    groundMesh.position = new Vector3(pos.x, pos.yVisual + 0.42, pos.z);
    groundMesh.material = groundMat;
    groundMesh.isPickable = false;
    groundMesh.renderingGroupId = 1;

    const crystalMat = new StandardMaterial(`altar_crystal_mat_${id}`, this.scene);
    crystalMat.specularColor = new Color3(0.9, 0.95, 1.0);
    crystalMat.specularPower = 32;

    const crystalMesh = MeshBuilder.CreatePolyhedron(
      `altar_crystal_${id}`,
      { type: 1, size: 0.72 },
      this.scene
    );
    crystalMesh.position = new Vector3(pos.x, pos.yVisual + 2.3, pos.z);
    crystalMesh.scaling.set(1.0, 1.35, 1.0);
    crystalMesh.material = crystalMat;
    crystalMesh.isPickable = false;

    const bannerTexture = new DynamicTexture(
      `altar_banner_tex_${id}`,
      { width: 320, height: 88 },
      this.scene,
      true
    );
    bannerTexture.hasAlpha = true;

    const bannerMat = new StandardMaterial(`altar_banner_mat_${id}`, this.scene);
    bannerMat.diffuseTexture = bannerTexture;
    bannerMat.useAlphaFromDiffuseTexture = true;
    bannerMat.emissiveColor = new Color3(1, 1, 1);
    bannerMat.disableLighting = true;
    bannerMat.backFaceCulling = false;
    bannerMat.disableDepthWrite = true;

    const bannerMesh = MeshBuilder.CreatePlane(
      `altar_banner_${id}`,
      { width: 4.6, height: 1.26 },
      this.scene
    );
    bannerMesh.position = new Vector3(pos.x, pos.yVisual + 4.15, pos.z);
    bannerMesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    bannerMesh.material = bannerMat;
    bannerMesh.isPickable = false;

    return {
      id,
      altarId,
      radius,
      basePos: { x: pos.x, y: pos.yVisual, z: pos.z },
      state: 'LOCKED_PRE_MATCH',
      controllingTeam: 'neutral',
      capturingTeam: null,
      progress: 0,
      lockoutSec: ALTAR_UNLOCK_TIME_SECONDS,
      groundMesh,
      groundTexture,
      groundMat,
      crystalMesh,
      crystalMat,
      bannerMesh,
      bannerTexture,
      bannerMat,
      elapsed: 0,
      lastGroundKey: '',
      lastBannerKey: '',
    };
  }

  private refreshVisuals(entry: AltarVisualEntry): void {
    const isLocked =
      entry.state === 'LOCKED_PRE_MATCH' || entry.state === 'LOCKED_POST_CAPTURE';
    const crystalColors = getTeamColor3(entry.controllingTeam, isLocked);
    entry.crystalMat.diffuseColor = crystalColors.diffuse;
    entry.crystalMat.emissiveColor = crystalColors.emissive;

    const quantizedProg = Math.round(entry.progress * 200);
    const quantizedLock = Math.ceil(entry.lockoutSec);
    const preMatchProgress =
      entry.state === 'LOCKED_PRE_MATCH'
        ? Math.round((this.gameTimeSeconds / ALTAR_UNLOCK_TIME_SECONDS) * 100)
        : 0;

    const groundKey = `${entry.state}|${entry.controllingTeam}|${entry.capturingTeam ?? 'none'}|${quantizedProg}|${quantizedLock}|${preMatchProgress}`;
    if (groundKey !== entry.lastGroundKey) {
      entry.lastGroundKey = groundKey;
      this.renderGroundRing(entry);
    }

    const bannerKey = `${entry.state}|${entry.controllingTeam}|${entry.capturingTeam ?? 'none'}|${Math.round(entry.progress * 100)}|${quantizedLock}`;
    if (bannerKey !== entry.lastBannerKey) {
      entry.lastBannerKey = bannerKey;
      this.renderBanner(entry);
    }
  }

  private renderGroundRing(entry: AltarVisualEntry): void {
    const ctx = entry.groundTexture.getContext();
    if (typeof CanvasRenderingContext2D === 'undefined' || !(ctx instanceof CanvasRenderingContext2D)) {
      return;
    }

    const size = 512;
    const cx = size / 2;
    const cy = size / 2;
    const outerR = 232;
    const innerR = 192;

    ctx.clearRect(0, 0, size, size);
    ctx.save();

    const isLocked =
      entry.state === 'LOCKED_PRE_MATCH' || entry.state === 'LOCKED_POST_CAPTURE';
    const ownerColors = getTeamHex(entry.controllingTeam);
    const activeTeam: AltarTeam = entry.capturingTeam ?? entry.controllingTeam;
    const activeColors = getTeamHex(activeTeam);

    // 1. Capture zone perimeter circle
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.fillStyle = isLocked ? 'rgba(30, 41, 59, 0.14)' : ownerColors.fill;
    ctx.fill();

    ctx.strokeStyle = isLocked ? 'rgba(148, 163, 184, 0.38)' : ownerColors.primary;
    ctx.globalAlpha = isLocked ? 0.65 : entry.controllingTeam === 'neutral' ? 0.55 : 0.78;
    ctx.lineWidth = isLocked ? 5 : 6;
    if (isLocked) {
      ctx.setLineDash([14, 12]);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // 2. Inner track ring
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 8;
    ctx.stroke();

    // 3. Radial progress arc (capture / neutralize / lockout countdown)
    let arcFraction = 0;
    let arcColor = activeColors.primary;
    let arcGlow = activeColors.glow;
    let drawLeadingMarker = false;

    if (entry.state === 'LOCKED_PRE_MATCH') {
      arcFraction = Math.max(0, Math.min(1, this.gameTimeSeconds / ALTAR_UNLOCK_TIME_SECONDS));
      arcColor = '#94a3b8';
      arcGlow = '#cbd5e1';
    } else if (entry.state === 'LOCKED_POST_CAPTURE') {
      arcFraction = Math.max(0, Math.min(1, entry.lockoutSec / ALTAR_LOCKOUT_DURATION_SECONDS));
      arcColor = ownerColors.primary;
      arcGlow = ownerColors.glow;
    } else if (entry.progress > 0.004) {
      arcFraction = entry.progress;
      arcColor =
        entry.controllingTeam !== 'neutral' ? ownerColors.primary : activeColors.primary;
      arcGlow = entry.controllingTeam !== 'neutral' ? ownerColors.glow : activeColors.glow;
      drawLeadingMarker = entry.progress < 0.996;
    }

    // 3. Radial progress arc (capture / neutralize / lockout countdown) — layered strokes avoid slow shadowBlur
    if (arcFraction > 0.004) {
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + arcFraction * Math.PI * 2;

      ctx.beginPath();
      ctx.arc(cx, cy, innerR, startAngle, endAngle, false);
      ctx.globalAlpha = 0.28;
      ctx.strokeStyle = arcGlow;
      ctx.lineWidth = 24;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, innerR, startAngle, endAngle, false);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = arcColor;
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, innerR, startAngle, endAngle, false);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.stroke();

      if (drawLeadingMarker) {
        const lx = cx + innerR * Math.cos(endAngle);
        const ly = cy + innerR * Math.sin(endAngle);
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(endAngle);
        ctx.beginPath();
        ctx.moveTo(0, -13);
        ctx.lineTo(13, 0);
        ctx.lineTo(0, 13);
        ctx.lineTo(-13, 0);
        ctx.closePath();
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = arcGlow;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(0, -9);
        ctx.lineTo(9, 0);
        ctx.lineTo(0, 9);
        ctx.lineTo(-9, 0);
        ctx.closePath();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.restore();
      }
    }

    // 4. Contesting ring highlight when an enemy is actively neutralizing a controlled altar
    if (
      entry.state === 'CAPTURING' &&
      entry.controllingTeam !== 'neutral' &&
      entry.capturingTeam &&
      entry.capturingTeam !== entry.controllingTeam
    ) {
      const enemyColors = getTeamHex(entry.capturingTeam);
      ctx.beginPath();
      ctx.arc(cx, cy, outerR - 14, 0, Math.PI * 2);
      ctx.setLineDash([16, 12]);
      ctx.strokeStyle = enemyColors.primary;
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
    entry.groundTexture.update();
  }

  private renderBanner(entry: AltarVisualEntry): void {
    const ctx = entry.bannerTexture.getContext();
    if (typeof CanvasRenderingContext2D === 'undefined' || !(ctx instanceof CanvasRenderingContext2D)) {
      return;
    }

    const w = 320;
    const h = 88;
    ctx.clearRect(0, 0, w, h);
    ctx.save();

    // Backdrop pill
    const padX = 12;
    const padY = 10;
    const boxW = w - padX * 2;
    const boxH = h - padY * 2;
    const radius = 14;

    ctx.beginPath();
    ctx.roundRect(padX, padY, boxW, boxH, radius);
    ctx.fillStyle = 'rgba(10, 15, 28, 0.86)';
    ctx.fill();

    let borderTeam: AltarTeam = entry.controllingTeam;
    if (entry.capturingTeam && entry.state === 'CAPTURING') {
      borderTeam = entry.capturingTeam;
    }
    const isLocked =
      entry.state === 'LOCKED_PRE_MATCH' || entry.state === 'LOCKED_POST_CAPTURE';
    const borderHex = isLocked ? '#64748b' : getTeamHex(borderTeam).primary;
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 3;
    ctx.stroke();

    let label = 'ALTAR READY';
    let labelColor = '#fde047';
    let showBar = false;
    let barProgress = entry.progress;
    let barColor = getTeamHex(borderTeam).primary;

    if (entry.state === 'LOCKED_PRE_MATCH') {
      label = `LOCKED  ${formatCountdown(entry.lockoutSec)}`;
      labelColor = '#cbd5e1';
      showBar = true;
      barProgress = Math.max(0, Math.min(1, this.gameTimeSeconds / ALTAR_UNLOCK_TIME_SECONDS));
      barColor = '#94a3b8';
    } else if (entry.state === 'LOCKED_POST_CAPTURE') {
      const ownerLabel = entry.controllingTeam.toUpperCase();
      label = `${ownerLabel} • LOCKED ${formatCountdown(entry.lockoutSec)}`;
      labelColor = getTeamHex(entry.controllingTeam).primary;
      showBar = true;
      barProgress = Math.max(0, Math.min(1, entry.lockoutSec / ALTAR_LOCKOUT_DURATION_SECONDS));
      barColor = getTeamHex(entry.controllingTeam).primary;
    } else if (entry.state === 'CAPTURING') {
      const pct = Math.round(entry.progress * 100);
      showBar = true;
      if (
        entry.controllingTeam !== 'neutral' &&
        entry.capturingTeam &&
        entry.capturingTeam !== entry.controllingTeam
      ) {
        label = `NEUTRALIZING  ${pct}%`;
        labelColor = getTeamHex(entry.capturingTeam).primary;
        barColor = getTeamHex(entry.controllingTeam).primary;
      } else if (entry.capturingTeam) {
        const capLabel = entry.capturingTeam.toUpperCase();
        label = `${capLabel} CAPTURING  ${pct}%`;
        labelColor = getTeamHex(entry.capturingTeam).primary;
        barColor = getTeamHex(entry.capturingTeam).primary;
      } else {
        label = `CONTESTED  ${pct}%`;
        labelColor = '#fde047';
        barColor = '#facc15';
      }
    } else if (entry.progress > 0.004 && entry.progress < 0.996) {
      const pct = Math.round(entry.progress * 100);
      const teamLabel = (entry.capturingTeam ?? entry.controllingTeam).toUpperCase();
      label = `${teamLabel} PAUSED  ${pct}%`;
      labelColor = getTeamHex(entry.capturingTeam ?? entry.controllingTeam).primary;
      showBar = true;
      barColor = labelColor;
    } else if (entry.controllingTeam !== 'neutral') {
      label = `${entry.controllingTeam.toUpperCase()} CONTROLLED`;
      labelColor = getTeamHex(entry.controllingTeam).primary;
    }

    ctx.fillStyle = labelColor;
    ctx.font = 'bold 20px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, showBar ? 33 : h / 2);

    if (showBar) {
      const barX = padX + 18;
      const barY = 52;
      const barW = boxW - 36;
      const barH = 14;

      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, barH, 7);
      ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
      ctx.fill();

      const fillW = Math.max(0, Math.min(barW, barW * barProgress));
      if (fillW > 2) {
        ctx.beginPath();
        ctx.roundRect(barX, barY, fillW, barH, 7);
        ctx.fillStyle = barColor;
        ctx.fill();
      }
    }

    ctx.restore();
    entry.bannerTexture.update();
  }

  private disposeEntry(entry: AltarVisualEntry): void {
    entry.groundMesh.dispose();
    entry.groundMat.dispose(true, true);
    entry.groundTexture.dispose();
    entry.crystalMesh.dispose();
    entry.crystalMat.dispose();
    entry.bannerMesh.dispose();
    entry.bannerMat.dispose(true, true);
    entry.bannerTexture.dispose();
  }

  public dispose(): void {
    for (const entry of this.entries.values()) {
      this.disposeEntry(entry);
    }
    this.entries.clear();
  }
}
