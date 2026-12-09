import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
} from '@babylonjs/core';

interface RecallSlot {
  active: boolean;
  entityId: number;
  groundMesh: Mesh;
  texture: DynamicTexture;
  material: StandardMaterial;
  pillarMesh: Mesh;
  elapsed: number;
  duration: number;
  lastRingRedrawElapsed: number;
  team: 'blue' | 'red' | 'neutral';
  isLocal: boolean;
  isEnemy: boolean;
  status: 'active' | 'completing' | 'canceling';
  transitionStart?: number;
}

const INITIAL_RECALL_SLOTS = 2;
const MAX_RECALL_SLOTS = 6;
const RECALL_RING_REDRAW_INTERVAL_SEC = 1 / 30;

export class RecallRenderer {
  private scene: Scene;
  private slots: RecallSlot[] = [];
  private activeRecalls = new Map<number, RecallSlot>();
  private readonly allyPillarMat: StandardMaterial;
  private readonly enemyPillarMat: StandardMaterial;
  private materialsFrozen = false;

  constructor(scene: Scene) {
    this.scene = scene;

    this.allyPillarMat = new StandardMaterial('recall_pillar_ally_mat', scene);
    this.allyPillarMat.diffuseColor = new Color3(0.1, 0.7, 1.0);
    this.allyPillarMat.emissiveColor = new Color3(0.05, 0.45, 0.85);
    this.allyPillarMat.alpha = 0.99;
    this.allyPillarMat.disableLighting = true;
    this.allyPillarMat.backFaceCulling = false;

    this.enemyPillarMat = new StandardMaterial('recall_pillar_enemy_mat', scene);
    this.enemyPillarMat.diffuseColor = new Color3(0.9, 0.2, 0.2);
    this.enemyPillarMat.emissiveColor = new Color3(0.8, 0.1, 0.1);
    this.enemyPillarMat.alpha = 0.99;
    this.enemyPillarMat.disableLighting = true;
    this.enemyPillarMat.backFaceCulling = false;

    for (let i = 0; i < INITIAL_RECALL_SLOTS; i++) {
      this.slots.push(this.createSlot(i));
    }
  }

  public freezeMaterials(): void {
    this.materialsFrozen = true;
    if (!this.allyPillarMat.isFrozen) this.allyPillarMat.freeze();
    if (!this.enemyPillarMat.isFrozen) this.enemyPillarMat.freeze();
    for (const slot of this.slots) {
      if (!slot.material.isFrozen) slot.material.freeze();
    }
  }

  private createSlot(index: number): RecallSlot {
    const size = 512;
    const texture = new DynamicTexture(`recall_tex_slot_${index}`, size, this.scene, true);
    texture.hasAlpha = true;
    // Upload initial blank texture so scene.isReady() never stalls waiting for the first recall.
    texture.update();

    const material = new StandardMaterial(`recall_ground_mat_slot_${index}`, this.scene);
    material.diffuseTexture = texture;
    material.useAlphaFromDiffuseTexture = true;
    material.emissiveColor = new Color3(1, 1, 1);
    material.disableLighting = true;
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.zOffset = -3;
    material.alpha = 0.99;
    if (this.materialsFrozen) {
      material.freeze();
    }

    const groundMesh = MeshBuilder.CreateGround(
      `recall_ground_slot_${index}`,
      { width: 3.6, height: 3.6 },
      this.scene
    );
    groundMesh.material = material;
    groundMesh.isPickable = false;
    groundMesh.alwaysSelectAsActiveMesh = true;
    groundMesh.setEnabled(false);

    const pillarMesh = MeshBuilder.CreateCylinder(
      `recall_pillar_slot_${index}`,
      { height: 3.0, diameterTop: 3.4, diameterBottom: 2.8, tessellation: 32 },
      this.scene
    );
    pillarMesh.material = this.allyPillarMat;
    pillarMesh.isPickable = false;
    pillarMesh.alwaysSelectAsActiveMesh = true;
    pillarMesh.setEnabled(false);

    return {
      active: false,
      entityId: -1,
      groundMesh,
      texture,
      material,
      pillarMesh,
      elapsed: 0,
      duration: 8.0,
      lastRingRedrawElapsed: -1,
      team: 'blue',
      isLocal: false,
      isEnemy: false,
      status: 'active',
    };
  }

  private acquireSlot(): RecallSlot {
    for (const slot of this.slots) {
      if (!slot.active) return slot;
    }
    if (this.slots.length < MAX_RECALL_SLOTS) {
      const slot = this.createSlot(this.slots.length);
      this.slots.push(slot);
      return slot;
    }
    const oldest = this.slots[0]!;
    if (oldest.active) {
      this.activeRecalls.delete(oldest.entityId);
    }
    return oldest;
  }

  public syncRecall(
    entityId: number,
    position: { x: number; yVisual?: number; z: number },
    elapsed: number,
    duration: number,
    team: 'blue' | 'red' | 'neutral' = 'blue',
    isLocal = false,
    isEnemy = team === 'red' && !isLocal
  ): void {
    let recall = this.activeRecalls.get(entityId);
    const posY = position.yVisual ?? 0;

    if (!recall) {
      recall = this.acquireSlot();
      recall.active = true;
      recall.entityId = entityId;
      recall.lastRingRedrawElapsed = -1;
      recall.status = 'active';
      recall.transitionStart = undefined;

      recall.groundMesh.position.set(position.x, posY + 0.05, position.z);
      recall.groundMesh.scaling.set(1, 1, 1);
      recall.groundMesh.visibility = 1.0;
      recall.groundMesh.setEnabled(true);

      recall.pillarMesh.position.set(position.x, posY + 1.5, position.z);
      recall.pillarMesh.scaling.set(1, 1, 1);
      recall.pillarMesh.material = isEnemy ? this.enemyPillarMat : this.allyPillarMat;
      recall.pillarMesh.visibility = 0.25;
      recall.pillarMesh.setEnabled(true);

      this.activeRecalls.set(entityId, recall);
    }

    // Smoothly synchronize server authoritative progress
    recall.elapsed = elapsed;
    recall.duration = duration > 0 ? duration : 8.0;
    recall.team = team;
    recall.isLocal = isLocal;
    recall.isEnemy = isEnemy;
  }

  public stopRecall(entityId: number): void {
    const recall = this.activeRecalls.get(entityId);
    if (!recall || recall.status !== 'active') return;

    const progress = recall.elapsed / Math.max(0.1, recall.duration);
    if (progress >= 0.96) {
      recall.status = 'completing';
      recall.transitionStart = performance.now();
    } else {
      recall.status = 'canceling';
      recall.transitionStart = performance.now();
    }
  }

  public removeRecall(entityId: number): void {
    const recall = this.activeRecalls.get(entityId);
    if (!recall) return;
    this.releaseSlot(recall);
    this.activeRecalls.delete(entityId);
  }

  private releaseSlot(recall: RecallSlot): void {
    recall.active = false;
    recall.entityId = -1;
    recall.groundMesh.visibility = 1.0;
    recall.groundMesh.setEnabled(false);
    recall.pillarMesh.visibility = 0.25;
    recall.pillarMesh.setEnabled(false);
  }

  public syncActiveRecalls(activeRecallingIds: Set<number>): void {
    for (const [id, recall] of this.activeRecalls.entries()) {
      if (recall.status === 'active' && !activeRecallingIds.has(id)) {
        this.stopRecall(id);
      }
    }
  }

  public update(dt: number): void {
    const now = performance.now();

    for (const [entityId, recall] of this.activeRecalls.entries()) {
      if (recall.status === 'active') {
        recall.elapsed += dt;
        if (
          recall.lastRingRedrawElapsed < 0 ||
          recall.elapsed - recall.lastRingRedrawElapsed >= RECALL_RING_REDRAW_INTERVAL_SEC
        ) {
          recall.lastRingRedrawElapsed = recall.elapsed;
          this.renderGroundRing(recall);
        }
        this.updatePillar(recall);
      } else if (recall.status === 'completing') {
        const elapsedSinceTransition = now - (recall.transitionStart ?? now);
        const durationMs = 280;

        if (elapsedSinceTransition >= durationMs) {
          this.removeRecall(entityId);
          continue;
        }

        const t = elapsedSinceTransition / durationMs;
        const scale = 1.0 + t * 0.8;
        recall.groundMesh.scaling.set(scale, 1, scale);
        recall.pillarMesh.scaling.set(scale, 1 + t * 0.5, scale);
        recall.pillarMesh.visibility = Math.max(0, 0.6 * (1 - t));
        recall.groundMesh.visibility = Math.max(0, 1 - t);
      } else if (recall.status === 'canceling') {
        const elapsedSinceTransition = now - (recall.transitionStart ?? now);
        const durationMs = 180;

        if (elapsedSinceTransition >= durationMs) {
          this.removeRecall(entityId);
          continue;
        }

        const t = elapsedSinceTransition / durationMs;
        recall.groundMesh.visibility = Math.max(0, 1 - t);
        recall.pillarMesh.visibility = Math.max(0, 0.25 * (1 - t));
      }
    }
  }

  private renderGroundRing(recall: RecallSlot): void {
    const ctx = recall.texture.getContext();
    if (typeof CanvasRenderingContext2D === 'undefined' || !(ctx instanceof CanvasRenderingContext2D)) {
      return;
    }

    const size = 512;
    const cx = size / 2;
    const cy = size / 2;
    const radius = 205;

    ctx.clearRect(0, 0, size, size);

    const isEnemy = recall.isEnemy;
    const primaryColor = isEnemy ? '#ef4444' : '#38bdf8';
    const glowHaloColor = isEnemy ? 'rgba(248, 113, 113, 0.35)' : 'rgba(0, 229, 255, 0.35)';
    const fillColor = isEnemy ? 'rgba(239, 68, 68, 0.08)' : 'rgba(14, 165, 233, 0.08)';

    const progress = Math.min(1.0, Math.max(0, recall.elapsed / recall.duration));

    ctx.save();

    // 1. Base decorative circle and subtle inner glow
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();

    ctx.strokeStyle = isEnemy ? 'rgba(239, 68, 68, 0.25)' : 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 2. 12 Clockwise Runic Notches
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI) / 6;
      const x1 = cx + (radius - 10) * Math.cos(angle);
      const y1 = cy + (radius - 10) * Math.sin(angle);
      const x2 = cx + (radius + 2) * Math.cos(angle);
      const y2 = cy + (radius + 2) * Math.sin(angle);

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = isEnemy ? 'rgba(248, 113, 113, 0.45)' : 'rgba(186, 230, 253, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // 3. Sweeping Arc Progress Fill (from 12 o'clock clockwise, layered glow strokes instead of slow shadowBlur)
    if (progress > 0.005) {
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + progress * Math.PI * 2;

      ctx.beginPath();
      ctx.arc(cx, cy, radius, startAngle, endAngle, false);
      ctx.strokeStyle = glowHaloColor;
      ctx.lineWidth = 18;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, radius, startAngle, endAngle, false);
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Sharp white inner highlight stroke
      ctx.beginPath();
      ctx.arc(cx, cy, radius, startAngle, endAngle, false);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Leading progress diamond indicator
      const leadX = cx + radius * Math.cos(endAngle);
      const leadY = cy + radius * Math.sin(endAngle);

      ctx.save();
      ctx.translate(leadX, leadY);
      ctx.rotate(endAngle);
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(8, 0);
      ctx.lineTo(0, 8);
      ctx.lineTo(-8, 0);
      ctx.closePath();
      ctx.fillStyle = glowHaloColor;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(6, 0);
      ctx.lineTo(0, 6);
      ctx.lineTo(-6, 0);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    }

    // 4. Counter-rotating inner magical glyphs
    const innerRadius = 120;
    const spinAngle = -recall.elapsed * 0.75;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(spinAngle);

    ctx.beginPath();
    ctx.arc(0, 0, innerRadius, 0, Math.PI * 2);
    ctx.setLineDash([8, 14]);
    ctx.strokeStyle = isEnemy ? 'rgba(248, 113, 113, 0.4)' : 'rgba(125, 211, 252, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 4 Cardinal diamonds on the inner rotating ring
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const dx = innerRadius * Math.cos(a);
      const dy = innerRadius * Math.sin(a);

      ctx.beginPath();
      ctx.arc(dx, dy, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = isEnemy ? '#f87171' : '#bae6fd';
      ctx.fill();
    }

    ctx.restore();

    ctx.restore();
    recall.texture.update();
  }

  private updatePillar(recall: RecallSlot): void {
    const pulse = 0.2 + 0.08 * Math.sin(recall.elapsed * 5.0);
    // As recall nears 8s, pulse faster and brighten
    const isEnding = recall.elapsed >= recall.duration - 1.5;
    const finalIntensity = isEnding ? 0.15 * Math.sin(recall.elapsed * 12.0) : 0;
    recall.pillarMesh.visibility = Math.min(0.55, pulse + finalIntensity);
  }

  public dispose(): void {
    this.activeRecalls.clear();
    for (const slot of this.slots) {
      slot.groundMesh.dispose();
      slot.material.dispose(true, true);
      slot.texture.dispose();
      slot.pillarMesh.dispose();
    }
    this.slots = [];
    this.allyPillarMat.dispose();
    this.enemyPillarMat.dispose();
  }
}
