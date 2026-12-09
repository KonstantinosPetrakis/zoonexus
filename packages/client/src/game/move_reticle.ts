import { Color3, DynamicTexture, Mesh, MeshBuilder, Scene, StandardMaterial } from '@babylonjs/core';

export const MOVE_RETICLE_Y_OFFSET = 0.06;
const INITIAL_RETICLE_POOL = 4;
const MAX_RETICLE_POOL = 12;

function createReticlePlane(scene: Scene, name: string): Mesh {
  const plane = MeshBuilder.CreatePlane(name, { size: 2.16 }, scene);
  plane.rotation.x = Math.PI / 2;
  plane.isPickable = false;
  plane.alwaysSelectAsActiveMesh = true;
  return plane;
}

export class MoveReticleSystem {
  private material: StandardMaterial;
  private attackMaterial: StandardMaterial;
  private activeReticles: { mesh: Mesh; createdAt: number; duration: number }[] = [];
  private meshPool: Mesh[] = [];

  constructor(scene: Scene) {
    this.material = this.buildMaterial(scene, false);
    this.attackMaterial = this.buildMaterial(scene, true);
    for (let i = 0; i < INITIAL_RETICLE_POOL; i++) {
      const plane = createReticlePlane(scene, `__vfx_pool_reticle_${i}`);
      plane.setEnabled(false);
      this.meshPool.push(plane);
    }
  }

  public freezeMaterials(): void {
    if (!this.material.isFrozen) this.material.freeze();
    if (!this.attackMaterial.isFrozen) this.attackMaterial.freeze();
  }

  private buildMaterial(scene: Scene, isAttack: boolean): StandardMaterial {
    const size = 256;
    const dynamicTexture = new DynamicTexture(
      isAttack ? 'league_attack_reticle_tex' : 'league_reticle_tex',
      size,
      scene,
      true
    );
    dynamicTexture.hasAlpha = true;
    const ctx = dynamicTexture.getContext();

    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;

    // 4 Chevrons pointing inward towards center (League of Legends style move reticle)
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((i * Math.PI) / 2);

      // Glow aura
      ctx.shadowColor = isAttack ? '#ff2222' : '#00ff88';
      ctx.shadowBlur = 16;

      // Radiant gradient (Red for attack, Emerald for move)
      const grad = ctx.createLinearGradient(0, 16, 0, 75);
      if (isAttack) {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.25, '#f87171');
        grad.addColorStop(0.7, '#dc2626');
        grad.addColorStop(1, '#7f1d1d');
      } else {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.25, '#7ef8a8');
        grad.addColorStop(0.7, '#10b981');
        grad.addColorStop(1, '#065f46');
      }

      ctx.fillStyle = grad;
      ctx.beginPath();
      // Inward pointed tip
      ctx.moveTo(0, 18);
      // Outer right wing curve
      ctx.quadraticCurveTo(28, 46, 34, 66);
      // Inner bottom notch
      ctx.quadraticCurveTo(14, 52, 0, 42);
      // Inner bottom notch to left wing
      ctx.quadraticCurveTo(-14, 52, -34, 66);
      // Outer left wing back to tip
      ctx.quadraticCurveTo(-28, 46, 0, 18);
      ctx.closePath();
      ctx.fill();

      // Sharp white highlight stroke
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.shadowBlur = 4;
      ctx.stroke();

      ctx.restore();
    }

    // Glowing center diamond
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = isAttack ? '#ff4d4d' : '#48ff91';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(6, 0);
    ctx.lineTo(0, 6);
    ctx.lineTo(-6, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    dynamicTexture.update();

    const mat = new StandardMaterial(isAttack ? 'league_attack_reticle_mat' : 'league_reticle_mat', scene);
    mat.diffuseTexture = dynamicTexture;
    mat.useAlphaFromDiffuseTexture = true;
    mat.emissiveColor = new Color3(1, 1, 1);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.zOffset = -2;

    return mat;
  }

  public spawn(pos: { x: number; y: number; z: number }, scene: Scene, isAttack = false): void {
    let plane = this.meshPool?.pop();
    if (!plane || plane.isDisposed()) {
      plane = createReticlePlane(scene, `reticle_${performance.now()}`);
    } else {
      plane.setEnabled(true);
    }

    plane.position.set(pos.x, pos.y + MOVE_RETICLE_Y_OFFSET, pos.z);
    plane.material = isAttack ? this.attackMaterial : this.material;

    // Start slightly enlarged for the inward snap pulse
    plane.scaling.set(1.4, 1.4, 1.4);
    plane.visibility = 1.0;

    this.activeReticles.push({
      mesh: plane,
      createdAt: performance.now(),
      duration: 450, // 450ms
    });
  }

  public update(): void {
    const now = performance.now();
    for (let i = this.activeReticles.length - 1; i >= 0; i--) {
      const item = this.activeReticles[i]!;
      const elapsed = now - item.createdAt;

      if (elapsed >= item.duration) {
        item.mesh.setEnabled(false);
        item.mesh.visibility = 1.0;
        if (this.meshPool && this.meshPool.length < MAX_RETICLE_POOL) {
          this.meshPool.push(item.mesh);
        } else {
          item.mesh.dispose();
        }
        this.activeReticles.splice(i, 1);
        continue;
      }

      const t = elapsed / item.duration;

      // League-style animation curve:
      // 0.0 to 0.28: Rapid punchy inward contraction (1.4 -> 0.82)
      // 0.28 to 1.0: Gentle settle + smooth exponential alpha fadeout
      if (t < 0.28) {
        const p = t / 0.28;
        const ease = 1 - Math.pow(1 - p, 3);
        const scale = 1.4 - (1.4 - 0.82) * ease;
        item.mesh.scaling.set(scale, scale, scale);
        item.mesh.visibility = 1.0;
      } else {
        const p = (t - 0.28) / 0.72;
        const scale = 0.82 + p * 0.08;
        item.mesh.scaling.set(scale, scale, scale);
        item.mesh.visibility = Math.max(0, 1.0 - Math.pow(p, 1.5));
      }
    }
  }

  public dispose(): void {
    for (const r of this.activeReticles) {
      r.mesh.dispose();
    }
    this.activeReticles = [];
    for (const m of this.meshPool) {
      m.dispose();
    }
    this.meshPool = [];
    this.material.dispose(true, true);
    this.attackMaterial.dispose(true, true);
  }
}
