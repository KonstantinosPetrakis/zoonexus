import {
  MeshBuilder,
  Scene,
  Vector3,
} from '@babylonjs/core';
import {
  BurstVfxContext,
  createSolidFallbackMaterial,
  spawnChainLightningVfx,
  spawnCleanseBurstVfx,
  spawnFlashBurstVfx,
  spawnFountainLaserVfx,
  spawnHealMistVfx,
  spawnItemActiveBurstVfx,
  spawnProjectileVolleyVfx,
  spawnSmiteLightningVfx,
} from './burst_vfx_spawner';
import { GroundAoEVfxManager } from './ground_aoe_vfx_manager';
import { VfxAssetCache } from './vfx_asset_cache';
import { VfxParticlePool } from './vfx_particle_pool';
import { SUMMONER_VFX_PALETTES } from './vfx_presets';
import { ActiveFootprintVfx, ActiveSimpleBurstVfx } from './vfx_types';

export class SimpleBurstVfxManager {
  private burstVfx: ActiveSimpleBurstVfx[] = [];
  private footprints: ActiveFootprintVfx[] = [];
  private effectsEnabled = true;

  constructor(
    private readonly scene: Scene,
    private readonly nextId: () => number,
    private readonly groundAoE: GroundAoEVfxManager,
    private readonly assetCache?: VfxAssetCache,
    private readonly particlePool?: VfxParticlePool
  ) {}

  public setEffectsEnabled(enabled: boolean): void {
    this.effectsEnabled = enabled;
  }

  public spawnGhostFootstep(position: Vector3): void {
    const pal = SUMMONER_VFX_PALETTES.ghost;
    const cache = this.assetCache;
    const footMat = cache
      ? cache.getFrozenMaskMaterial('vfx_particle_wisp_curl', pal.mid, true)
      : createSolidFallbackMaterial(this.scene, `foot_mat_${this.nextId()}`, pal.mid, 0.54);
    const footName = `foot_${this.nextId()}`;
    const foot = cache
      ? cache.meshPool.acquire('unit_ground', { name: footName, renderingGroupId: 1 })
      : MeshBuilder.CreateGround(footName, { width: 1, height: 1 }, this.scene);
    foot.scaling.set(0.65, 1, 0.65);
    foot.rotation.y = Math.random() * Math.PI * 2;
    foot.position.set(position.x, position.y + 0.04, position.z);
    foot.material = footMat;
    foot.isPickable = false;
    foot.renderingGroupId = 1;
    foot.visibility = 0.72;

    this.footprints.push({
      mesh: foot,
      material: footMat,
      elapsed: 0,
      duration: 0.95,
      release: () => {
        if (cache) {
          cache.meshPool.release('unit_ground', foot);
        } else {
          foot.dispose();
          footMat.dispose(true, false);
        }
      },
    });
  }

  private getBurstContext(): BurstVfxContext {
    return {
      scene: this.scene,
      nextId: this.nextId,
      burstVfx: this.burstVfx,
      delayedAoEs: this.groundAoE.delayedAoEs,
      assetCache: this.assetCache,
      particlePool: this.particlePool,
      effectsEnabled: this.effectsEnabled,
      spawnDelayedAoE: (id, pos, radius, duration, spellId) =>
        this.groundAoE.spawnDelayedAoEIndicator(id, pos, radius, duration, spellId),
      spawnDetonationPillar: (pos, radius, spellId) =>
        this.groundAoE.spawnDetonationPillar(pos, radius, spellId),
    };
  }

  public spawnFlashBurst(origin: Vector3, destination: Vector3): void {
    spawnFlashBurstVfx(this.getBurstContext(), origin, destination);
  }

  public spawnSmiteLightning(position: Vector3): void {
    spawnSmiteLightningVfx(this.getBurstContext(), position);
  }

  public spawnHealMist(position: Vector3): void {
    spawnHealMistVfx(this.getBurstContext(), position);
  }

  public spawnCleanseBurst(position: Vector3): void {
    spawnCleanseBurstVfx(this.getBurstContext(), position);
  }

  public spawnChainLightning(
    points: { x: number; yVisual: number; z: number }[],
    colorName: 'blue' | 'purple' | 'gold'
  ): void {
    spawnChainLightningVfx(this.getBurstContext(), points, colorName);
  }

  public spawnProjectileVolley(
    origin: { x: number; yVisual: number; z: number },
    targets: { x: number; yVisual: number; z: number }[],
    style: 'ice_bolt' | 'fire_bolt'
  ): void {
    spawnProjectileVolleyVfx(this.getBurstContext(), origin, targets, style);
  }

  public spawnFountainLaser(
    sourcePos: Vector3,
    targetPos: Vector3,
    team?: 'blue' | 'red' | 'neutral'
  ): void {
    spawnFountainLaserVfx(this.getBurstContext(), sourcePos, targetPos, team);
  }

  public spawnItemActiveBurst(
    position: Vector3,
    radius: number,
    behaviorId: string,
    duration: number
  ): void {
    spawnItemActiveBurstVfx(this.getBurstContext(), position, radius, behaviorId, duration);
  }

  public update(dt: number): void {
    if (this.burstVfx.length > 0) {
      const activeBursts: ActiveSimpleBurstVfx[] = [];
      for (const burst of this.burstVfx) {
        burst.elapsed += dt;
        const progress = Math.min(1, burst.elapsed / burst.duration);
        burst.onUpdate(progress, burst.mesh, burst.material);

        if (burst.elapsed < burst.duration) {
          activeBursts.push(burst);
        } else {
          burst.release();
        }
      }
      this.burstVfx = activeBursts;
    }

    if (this.footprints.length > 0) {
      const activeFootprints: ActiveFootprintVfx[] = [];
      for (const foot of this.footprints) {
        foot.elapsed += dt;
        const progress = Math.min(1, foot.elapsed / foot.duration);
        foot.mesh.visibility = 0.72 * (1 - progress);

        if (foot.elapsed < foot.duration) {
          activeFootprints.push(foot);
        } else {
          foot.release();
        }
      }
      this.footprints = activeFootprints;
    }
  }

  public dispose(): void {
    for (const burst of this.burstVfx) {
      burst.release();
    }
    this.burstVfx = [];

    for (const foot of this.footprints) {
      foot.release();
    }
    this.footprints = [];
  }
}
