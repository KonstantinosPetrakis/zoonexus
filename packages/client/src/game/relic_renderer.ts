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
  EntitySnapshot,
  RELIC_INITIAL_SPAWN_SECONDS,
  RELIC_PICKUP_RADIUS_METERS,
  RELIC_RESPAWN_SECONDS,
} from '@zoonexus/shared';

type RelicStateType = NonNullable<EntitySnapshot['relicState']>;

interface RelicVisualEntry {
  id: number;
  pickupRadius: number;
  basePos: { x: number; y: number; z: number };
  state: RelicStateType;
  respawnSec: number;
  padMesh: Mesh;
  padMat: StandardMaterial;
  groundMesh: Mesh;
  groundTexture: DynamicTexture;
  groundMat: StandardMaterial;
  orbMesh: Mesh;
  orbMat: StandardMaterial;
  bannerMesh: Mesh;
  bannerTexture: DynamicTexture;
  bannerMat: StandardMaterial;
  elapsed: number;
  lastGroundKey: string;
  lastBannerKey: string;
}

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export class RelicRenderer {
  private readonly scene: Scene;
  private readonly entries = new Map<number, RelicVisualEntry>();

  constructor(scene: Scene) {
    this.scene = scene;
  }

  public syncRelic(snap: EntitySnapshot, gameTimeSeconds: number): void {
    const pickupRadius = snap.relicRadius ?? RELIC_PICKUP_RADIUS_METERS;
    const state: RelicStateType = snap.relicState ?? 'UNSPAWNED';
    const respawnSec =
      state === 'UNSPAWNED'
        ? Math.max(0, RELIC_INITIAL_SPAWN_SECONDS - gameTimeSeconds)
        : (snap.relicRespawnSec ?? 0);

    let entry = this.entries.get(snap.id);
    if (!entry) {
      entry = this.createEntry(snap.id, pickupRadius, snap.position);
      this.entries.set(snap.id, entry);
    }

    entry.pickupRadius = pickupRadius;
    entry.basePos.x = snap.position.x;
    entry.basePos.y = snap.position.yVisual;
    entry.basePos.z = snap.position.z;
    entry.state = state;
    entry.respawnSec = respawnSec;

    this.refreshVisuals(entry, gameTimeSeconds);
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
      if (entry.state === 'AVAILABLE') {
        entry.orbMesh.rotation.y += 1.6 * dt;
        entry.orbMesh.position.y = entry.basePos.y + 1.55 + Math.sin(entry.elapsed * 3.2) * 0.16;
        const pulse = 1.0 + 0.08 * Math.sin(entry.elapsed * 4.5);
        entry.orbMesh.scaling.set(pulse, pulse, pulse);
      }
    }
  }

  private createEntry(
    id: number,
    pickupRadius: number,
    pos: { x: number; yVisual: number; z: number }
  ): RelicVisualEntry {
    const padMat = new StandardMaterial(`relic_pad_mat_${id}`, this.scene);
    padMat.diffuseColor = new Color3(0.18, 0.24, 0.28);
    padMat.emissiveColor = new Color3(0.05, 0.14, 0.1);

    const padMesh = MeshBuilder.CreateCylinder(
      `relic_pad_${id}`,
      { diameterTop: 3.4, diameterBottom: 4.0, height: 0.28, tessellation: 16 },
      this.scene
    );
    padMesh.position = new Vector3(pos.x, pos.yVisual + 0.14, pos.z);
    padMesh.material = padMat;
    padMesh.isPickable = false;

    const groundTexture = new DynamicTexture(`relic_ring_tex_${id}`, 512, this.scene, true);
    groundTexture.hasAlpha = true;

    const groundMat = new StandardMaterial(`relic_ring_mat_${id}`, this.scene);
    groundMat.diffuseTexture = groundTexture;
    groundMat.useAlphaFromDiffuseTexture = true;
    groundMat.emissiveColor = new Color3(1, 1, 1);
    groundMat.disableLighting = true;
    groundMat.backFaceCulling = false;
    groundMat.disableDepthWrite = true;
    groundMat.zOffset = -4;

    const groundMesh = MeshBuilder.CreateGround(
      `relic_ring_${id}`,
      { width: pickupRadius * 2, height: pickupRadius * 2 },
      this.scene
    );
    groundMesh.position = new Vector3(pos.x, pos.yVisual + 0.32, pos.z);
    groundMesh.material = groundMat;
    groundMesh.isPickable = false;
    groundMesh.renderingGroupId = 1;

    const orbMat = new StandardMaterial(`relic_orb_mat_${id}`, this.scene);
    orbMat.diffuseColor = new Color3(0.15, 0.92, 0.52);
    orbMat.emissiveColor = new Color3(0.1, 0.65, 0.35);
    orbMat.specularColor = new Color3(0.75, 1.0, 0.85);
    orbMat.specularPower = 32;

    const orbMesh = MeshBuilder.CreatePolyhedron(
      `relic_orb_${id}`,
      { type: 1, size: 0.72 },
      this.scene
    );
    orbMesh.position = new Vector3(pos.x, pos.yVisual + 1.55, pos.z);
    orbMesh.material = orbMat;
    orbMesh.isPickable = false;

    const bannerTexture = new DynamicTexture(
      `relic_banner_tex_${id}`,
      { width: 280, height: 80 },
      this.scene,
      true
    );
    bannerTexture.hasAlpha = true;

    const bannerMat = new StandardMaterial(`relic_banner_mat_${id}`, this.scene);
    bannerMat.diffuseTexture = bannerTexture;
    bannerMat.useAlphaFromDiffuseTexture = true;
    bannerMat.emissiveColor = new Color3(1, 1, 1);
    bannerMat.disableLighting = true;
    bannerMat.backFaceCulling = false;
    bannerMat.disableDepthWrite = true;

    const bannerMesh = MeshBuilder.CreatePlane(
      `relic_banner_${id}`,
      { width: 3.8, height: 1.08 },
      this.scene
    );
    bannerMesh.position = new Vector3(pos.x, pos.yVisual + 3.05, pos.z);
    bannerMesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    bannerMesh.material = bannerMat;
    bannerMesh.isPickable = false;

    return {
      id,
      pickupRadius,
      basePos: { x: pos.x, y: pos.yVisual, z: pos.z },
      state: 'UNSPAWNED',
      respawnSec: RELIC_INITIAL_SPAWN_SECONDS,
      padMesh,
      padMat,
      groundMesh,
      groundTexture,
      groundMat,
      orbMesh,
      orbMat,
      bannerMesh,
      bannerTexture,
      bannerMat,
      elapsed: 0,
      lastGroundKey: '',
      lastBannerKey: '',
    };
  }

  private refreshVisuals(entry: RelicVisualEntry, gameTimeSeconds: number): void {
    const isAvailable = entry.state === 'AVAILABLE';
    entry.orbMesh.setEnabled(isAvailable);
    entry.padMat.emissiveColor = isAvailable
      ? new Color3(0.08, 0.36, 0.2)
      : new Color3(0.04, 0.07, 0.09);

    const totalWindow =
      entry.state === 'UNSPAWNED' ? RELIC_INITIAL_SPAWN_SECONDS : RELIC_RESPAWN_SECONDS;
    const progress =
      isAvailable
        ? 1
        : Math.max(0, Math.min(1, 1 - entry.respawnSec / Math.max(1, totalWindow)));
    const quantizedProgress = Math.round(progress * 120);
    const quantizedSec = Math.ceil(entry.respawnSec);

    const groundKey = `${entry.state}|${quantizedProgress}`;
    if (groundKey !== entry.lastGroundKey) {
      entry.lastGroundKey = groundKey;
      this.renderGroundRing(entry, progress);
    }

    const bannerKey = isAvailable
      ? 'AVAILABLE'
      : `${entry.state}|${quantizedSec}|${Math.round(gameTimeSeconds)}`;
    if (bannerKey !== entry.lastBannerKey) {
      entry.lastBannerKey = bannerKey;
      this.renderBanner(entry, progress);
    }
  }

  private renderGroundRing(entry: RelicVisualEntry, progress: number): void {
    const ctx = entry.groundTexture.getContext();
    if (typeof CanvasRenderingContext2D === 'undefined' || !(ctx instanceof CanvasRenderingContext2D)) {
      return;
    }

    const size = 512;
    const cx = size / 2;
    const cy = size / 2;
    const outerR = 228;
    const innerR = 192;

    ctx.clearRect(0, 0, size, size);
    ctx.save();

    const isAvailable = entry.state === 'AVAILABLE';

    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.fillStyle = isAvailable ? 'rgba(16, 185, 129, 0.16)' : 'rgba(30, 41, 59, 0.14)';
    ctx.fill();

    ctx.strokeStyle = isAvailable ? '#10b981' : 'rgba(148, 163, 184, 0.4)';
    ctx.lineWidth = isAvailable ? 8 : 5;
    if (!isAvailable) {
      ctx.setLineDash([12, 10]);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    if (!isAvailable && progress > 0.005) {
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + progress * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, startAngle, endAngle, false);
      ctx.globalAlpha = 0.28;
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 22;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, innerR, startAngle, endAngle, false);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    ctx.restore();
    entry.groundTexture.update();
  }

  private renderBanner(entry: RelicVisualEntry, progress: number): void {
    const ctx = entry.bannerTexture.getContext();
    if (typeof CanvasRenderingContext2D === 'undefined' || !(ctx instanceof CanvasRenderingContext2D)) {
      return;
    }

    const w = 280;
    const h = 80;
    ctx.clearRect(0, 0, w, h);
    ctx.save();

    const padX = 10;
    const padY = 8;
    const boxW = w - padX * 2;
    const boxH = h - padY * 2;

    ctx.beginPath();
    ctx.roundRect(padX, padY, boxW, boxH, 12);
    ctx.fillStyle = 'rgba(10, 15, 28, 0.86)';
    ctx.fill();

    const isAvailable = entry.state === 'AVAILABLE';
    ctx.strokeStyle = isAvailable ? '#10b981' : '#64748b';
    ctx.lineWidth = 3;
    ctx.stroke();

    const label =
      entry.state === 'AVAILABLE'
        ? 'HEALTH RELIC'
        : entry.state === 'UNSPAWNED'
          ? `RELIC  ${formatCountdown(entry.respawnSec)}`
          : `RESPAWN  ${formatCountdown(entry.respawnSec)}`;

    ctx.fillStyle = isAvailable ? '#6ee7b7' : '#cbd5e1';
    ctx.font = 'bold 19px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, isAvailable ? h / 2 : 30);

    if (!isAvailable) {
      const barX = padX + 16;
      const barY = 48;
      const barW = boxW - 32;
      const barH = 12;

      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, barH, 6);
      ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
      ctx.fill();

      const fillW = Math.max(0, Math.min(barW, barW * progress));
      if (fillW > 2) {
        ctx.beginPath();
        ctx.roundRect(barX, barY, fillW, barH, 6);
        ctx.fillStyle = '#10b981';
        ctx.fill();
      }
    }

    ctx.restore();
    entry.bannerTexture.update();
  }

  private disposeEntry(entry: RelicVisualEntry): void {
    entry.padMesh.dispose();
    entry.padMat.dispose();
    entry.groundMesh.dispose();
    entry.groundMat.dispose(true, true);
    entry.groundTexture.dispose();
    entry.orbMesh.dispose();
    entry.orbMat.dispose();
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
