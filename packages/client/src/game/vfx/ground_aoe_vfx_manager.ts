import {
  Color3,
  Mesh,
  MeshBuilder,
  Scene,
  ShaderMaterial,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import { createSolidFallbackMaterial } from './burst_vfx_spawner';
import { VfxAssetCache } from './vfx_asset_cache';
import { VfxParticlePool } from './vfx_particle_pool';
import {
  PROJECTILE_TRAIL_PRESETS,
  resolveDashImpactPreset,
  resolveDelayedAoEPreset,
  VfxTextureId,
} from './vfx_presets';
import { VfxRibbonTrail } from './vfx_ribbon_trail';
import {
  ActiveDashImpactVfx,
  ActiveDelayedAoEVfx,
  ActiveDetonationVfx,
} from './vfx_types';

export class GroundAoEVfxManager {
  public readonly delayedAoEs = new Map<number, ActiveDelayedAoEVfx>();
  private detonations: ActiveDetonationVfx[] = [];
  private dashImpacts: ActiveDashImpactVfx[] = [];
  private dashTrails = new Map<number, VfxRibbonTrail>();
  private fadingDashTrails: VfxRibbonTrail[] = [];
  private effectsEnabled = true;

  constructor(
    private readonly scene: Scene,
    private readonly nextId: () => number,
    private readonly assetCache?: VfxAssetCache,
    private readonly particlePool?: VfxParticlePool
  ) {}

  private acquireGround(name: string, diameter: number, renderingGroupId: number): Mesh {
    const mesh = this.assetCache
      ? this.assetCache.meshPool.acquire('unit_ground', { name, renderingGroupId })
      : MeshBuilder.CreateGround(name, { width: 1, height: 1 }, this.scene);
    mesh.isPickable = false;
    mesh.renderingGroupId = renderingGroupId;
    mesh.scaling.set(diameter, 1, diameter);
    return mesh;
  }

  private releaseGround(mesh: Mesh): void {
    if (this.assetCache) {
      this.assetCache.meshPool.release('unit_ground', mesh);
    } else {
      mesh.dispose();
    }
  }

  private createMaskOrFallback(
    name: string,
    textureId: VfxTextureId,
    color: Color3,
    fallbackAlpha: number
  ): StandardMaterial {
    return this.assetCache
      ? this.assetCache.getFrozenMaskMaterial(textureId, color, true)
      : createSolidFallbackMaterial(this.scene, name, color, fallbackAlpha);
  }

  private releaseMaskOrFallback(mat: StandardMaterial): void {
    if (!this.assetCache) {
      mat.dispose(true, false);
    }
  }

  public addFadingTrail(trail: VfxRibbonTrail): void {
    trail.startFadeOut();
    this.fadingDashTrails.push(trail);
  }

  public setEffectsEnabled(enabled: boolean): void {
    this.effectsEnabled = enabled;
    if (enabled) return;

    for (const trail of this.dashTrails.values()) {
      trail.dispose();
    }
    this.dashTrails.clear();
    for (const trail of this.fadingDashTrails) {
      trail.dispose();
    }
    this.fadingDashTrails = [];

    for (const aoe of this.delayedAoEs.values()) {
      if (aoe.runeDisc) {
        this.releaseGround(aoe.runeDisc);
        aoe.runeDisc = null;
      }
      if (aoe.runeMat) {
        this.releaseMaskOrFallback(aoe.runeMat);
        aoe.runeMat = null;
      }
      if (aoe.swirlDisc) {
        this.releaseGround(aoe.swirlDisc);
        aoe.swirlDisc = null;
      }
      if (aoe.swirlMat) {
        this.assetCache?.shaderPool.release('swirl', aoe.swirlMat);
        aoe.swirlMat = null;
      }
    }
  }

  public updateDashTrail(
    entityId: number,
    worldPos: Vector3,
    isDashing: boolean,
    trailPresetId = 'kikicha_r_dash'
  ): void {
    const existing = this.dashTrails.get(entityId);
    if (!this.effectsEnabled || !this.assetCache || !isDashing) {
      if (existing) {
        this.addFadingTrail(existing);
        this.dashTrails.delete(entityId);
      }
      return;
    }

    if (!existing) {
      const preset = PROJECTILE_TRAIL_PRESETS[trailPresetId] ?? PROJECTILE_TRAIL_PRESETS.kikicha_r_dash;
      if (!preset) return;
      const trail = VfxRibbonTrail.acquire(
        this.scene,
        this.assetCache,
        preset,
        worldPos,
        `dash_trail_${entityId}_${this.nextId()}`
      );
      this.dashTrails.set(entityId, trail);
      return;
    }

    existing.addPoint(worldPos);
  }

  public spawnDelayedAoEIndicator(
    id: number,
    position: Vector3,
    radius: number,
    duration: number,
    spellId?: string
  ): void {
    const preset = resolveDelayedAoEPreset(spellId);
    const diameter = radius * 2;

    const outerRing = this.acquireGround(`aoe_indicator_${id}`, diameter, 1);
    outerRing.position.set(position.x, position.y + 0.05, position.z);
    outerRing.visibility = 0.92;
    const outerMat = this.createMaskOrFallback(
      `aoe_outer_mat_${id}`,
      preset.outerRingTexture,
      preset.palette.mid,
      0.4
    );
    outerRing.material = outerMat;

    const progressDisc = this.acquireGround(`aoe_pulse_${id}`, diameter * 0.08, 1);
    progressDisc.position.set(position.x, position.y + 0.06, position.z);
    progressDisc.visibility = 0.78;
    const progressMat = this.createMaskOrFallback(
      `aoe_progress_mat_${id}`,
      preset.shockwaveTexture,
      preset.palette.core,
      0.55
    );
    progressDisc.material = progressMat;

    let runeDisc: Mesh | null = null;
    let runeMat: StandardMaterial | null = null;
    let swirlDisc: Mesh | null = null;
    let swirlMat: ShaderMaterial | null = null;

    if (this.effectsEnabled && this.assetCache) {
      runeDisc = this.acquireGround(`aoe_rune_${id}`, diameter * 0.92, 1);
      runeDisc.position.set(position.x, position.y + 0.055, position.z);
      runeDisc.visibility = 0.55;
      runeMat = this.assetCache.getFrozenMaskMaterial(preset.swirlRuneTexture, preset.palette.mid, true);
      runeDisc.material = runeMat;

      const noiseTex = this.assetCache.getTexture('vfx_noise_turbulence_tile');
      if (noiseTex) {
        swirlDisc = this.acquireGround(`aoe_swirl_${id}`, diameter * 0.94, 1);
        swirlDisc.position.set(position.x, position.y + 0.045, position.z);
        swirlMat = this.assetCache.shaderPool.acquireSwirl(noiseTex, preset.palette, 0.85, 0.32);
        swirlDisc.material = swirlMat;
      }
    }

    const aoeEntry: ActiveDelayedAoEVfx = {
      id,
      diameter,
      outerRing,
      outerMat,
      progressDisc,
      progressMat,
      runeDisc,
      runeMat,
      swirlDisc,
      swirlMat,
      elapsed: 0,
      wispCooldownSec: 0,
      totalDuration: Math.max(0.05, duration),
      targetRadius: radius,
      wispEmitIntervalSec: preset.wispEmitIntervalSec,
      palette: preset.palette,
      position: position.clone(),
      release: () => {
        this.releaseGround(aoeEntry.outerRing);
        this.releaseMaskOrFallback(aoeEntry.outerMat);
        this.releaseGround(aoeEntry.progressDisc);
        this.releaseMaskOrFallback(aoeEntry.progressMat);
        if (aoeEntry.runeDisc) this.releaseGround(aoeEntry.runeDisc);
        if (aoeEntry.runeMat) this.releaseMaskOrFallback(aoeEntry.runeMat);
        if (aoeEntry.swirlDisc) this.releaseGround(aoeEntry.swirlDisc);
        if (aoeEntry.swirlMat) this.assetCache?.shaderPool.release('swirl', aoeEntry.swirlMat);
      },
    };
    this.delayedAoEs.set(id, aoeEntry);
  }

  public spawnDetonationPillar(position: Vector3, radius: number, spellId?: string): void {
    const id = this.nextId();
    const preset = resolveDelayedAoEPreset(spellId);
    const maxDiameter = radius * 2;

    const shockwave = this.acquireGround(`aoe_det_ring_${id}`, maxDiameter * 0.45, 2);
    shockwave.position.set(position.x, position.y + 0.08, position.z);
    shockwave.visibility = 0.95;
    const shockwaveMat = this.createMaskOrFallback(
      `aoe_det_ring_mat_${id}`,
      preset.shockwaveTexture,
      preset.palette.core,
      0.85
    );
    shockwave.material = shockwaveMat;

    let column: Mesh | null = null;
    let columnMat: ShaderMaterial | null = null;
    const columnBaseScaleXZ = radius * 1.9;
    const columnBaseScaleY = preset.pillarHeightMeters;
    if (this.effectsEnabled && this.assetCache) {
      const streaksTex = this.assetCache.getTexture('vfx_noise_streaks_vertical');
      if (streaksTex) {
        const col = this.assetCache.meshPool.acquire('unit_cylinder_tapered', {
          name: `aoe_detonate_${id}`,
          renderingGroupId: 2,
        });
        col.position.set(position.x, position.y + preset.pillarHeightMeters / 2, position.z);
        col.scaling.set(columnBaseScaleXZ, columnBaseScaleY, columnBaseScaleXZ);
        const colMat = this.assetCache.shaderPool.acquireColumn(streaksTex, preset.palette, 1.0);
        col.material = colMat;
        column = col;
        columnMat = colMat;
      }

      this.particlePool?.spawnRadialBurst({
        position: new Vector3(position.x, position.y + 0.4, position.z),
        textureId: 'vfx_particle_spark_shard',
        count: preset.detonateSparkCount,
        colorCore: preset.palette.core,
        colorEdge: preset.palette.mid,
        minSize: 0.25,
        maxSize: 0.6,
        minSpeed: 5.5,
        maxSpeed: 12.0,
        minLifeSec: 0.22,
        maxLifeSec: 0.42,
        emitRadius: radius * 0.45,
        gravityY: -3.5,
        directionUpBias: 0.65,
      });
    }

    this.detonations.push({
      diameter: maxDiameter,
      columnBaseScaleXZ,
      columnBaseScaleY,
      shockwave,
      shockwaveMat,
      column,
      columnMat,
      elapsed: 0,
      duration: preset.detonationDurationSec,
      maxDiameter,
      release: () => {
        this.releaseGround(shockwave);
        this.releaseMaskOrFallback(shockwaveMat);
        if (column) this.assetCache?.meshPool.release('unit_cylinder_tapered', column);
        if (columnMat) this.assetCache?.shaderPool.release('column', columnMat);
      },
    });
  }

  public spawnDashImpact(position: Vector3, radius: number, spellId?: string): void {
    const id = this.nextId();
    const preset = resolveDashImpactPreset(spellId);
    const maxDiameter = radius * 2;

    const shockwave = this.acquireGround(`dash_impact_ring_${id}`, maxDiameter * 0.2, 2);
    shockwave.position.set(position.x, position.y + 0.08, position.z);
    shockwave.visibility = 0.95;
    const shockwaveMat = this.createMaskOrFallback(
      `dash_impact_ring_mat_${id}`,
      preset.shockwaveTexture,
      preset.palette.core,
      0.9
    );
    shockwave.material = shockwaveMat;

    let decal: Mesh | null = null;
    let decalMat: StandardMaterial | null = null;
    let dome: Mesh | null = null;
    let domeMat: ShaderMaterial | null = null;
    let pillar: Mesh | null = null;
    let pillarMat: ShaderMaterial | null = null;
    const pillarBaseScaleXZ = radius * 1.25;
    const pillarBaseScaleY = preset.pillarHeightMeters;

    if (this.effectsEnabled && this.assetCache) {
      decal = this.acquireGround(`dash_impact_decal_${id}`, maxDiameter * 1.05, 1);
      decal.position.set(position.x, position.y + 0.04, position.z);
      decal.visibility = 0.9;
      decalMat = this.assetCache.getFrozenMaskMaterial(preset.craterTexture, preset.palette.mid, true);
      decal.material = decalMat;

      const noiseTex = this.assetCache.getTexture('vfx_noise_turbulence_tile');
      if (noiseTex) {
        dome = this.assetCache.meshPool.acquire('unit_hemisphere', {
          name: `dash_impact_dome_${id}`,
          renderingGroupId: 2,
        });
        dome.position.set(position.x, position.y + 0.02, position.z);
        domeMat = this.assetCache.shaderPool.acquireDome(noiseTex, preset.palette, 0.9);
        dome.material = domeMat;
      }

      const streaksTex = this.assetCache.getTexture('vfx_noise_streaks_vertical');
      if (streaksTex) {
        pillar = this.assetCache.meshPool.acquire('unit_cylinder_tapered', {
          name: `dash_impact_pillar_${id}`,
          renderingGroupId: 2,
        });
        pillar.position.set(position.x, position.y + preset.pillarHeightMeters / 2, position.z);
        pillar.scaling.set(pillarBaseScaleXZ, pillarBaseScaleY, pillarBaseScaleXZ);
        pillarMat = this.assetCache.shaderPool.acquireColumn(streaksTex, preset.palette, 1.0);
        pillar.material = pillarMat;
      }

      this.particlePool?.spawnRadialBurst({
        position: new Vector3(position.x, position.y + 0.35, position.z),
        textureId: 'vfx_particle_spark_shard',
        count: preset.sparkCount,
        colorCore: preset.palette.core,
        colorEdge: preset.palette.mid,
        minSize: 0.25,
        maxSize: 0.65,
        minSpeed: 6.5,
        maxSpeed: 15.0,
        minLifeSec: 0.24,
        maxLifeSec: 0.48,
        emitRadius: 0.4,
        gravityY: -3.0,
        directionUpBias: 0.45,
      });

      this.particlePool?.spawnRadialBurst({
        position: new Vector3(position.x, position.y + 0.3, position.z),
        textureId: 'vfx_particle_soft_glow',
        count: 14,
        colorCore: preset.palette.core,
        colorEdge: preset.palette.glow,
        minSize: 0.45,
        maxSize: 1.0,
        minSpeed: 2.5,
        maxSpeed: 6.5,
        minLifeSec: 0.2,
        maxLifeSec: 0.38,
        emitRadius: 0.5,
        gravityY: 0.5,
      });
    }

    const impactShockwave = shockwave;
    const impactShockwaveMat = shockwaveMat;
    const impactDecal = decal;
    const impactDecalMat = decalMat;
    const impactDome = dome;
    const impactDomeMat = domeMat;
    const impactPillar = pillar;
    const impactPillarMat = pillarMat;
    this.dashImpacts.push({
      diameter: maxDiameter,
      pillarBaseScaleXZ,
      pillarBaseScaleY,
      shockwave,
      shockwaveMat,
      decal,
      decalMat,
      dome,
      domeMat,
      pillar,
      pillarMat,
      elapsed: 0,
      shockwaveDuration: preset.shockwaveDurationSec,
      domeDuration: preset.domeDurationSec,
      decalDuration: preset.decalDurationSec,
      maxDiameter,
      release: () => {
        this.releaseGround(impactShockwave);
        this.releaseMaskOrFallback(impactShockwaveMat);
        if (impactDecal) this.releaseGround(impactDecal);
        if (impactDecalMat) this.releaseMaskOrFallback(impactDecalMat);
        if (impactDome) this.assetCache?.meshPool.release('unit_hemisphere', impactDome);
        if (impactDomeMat) this.assetCache?.shaderPool.release('dome', impactDomeMat);
        if (impactPillar) this.assetCache?.meshPool.release('unit_cylinder_tapered', impactPillar);
        if (impactPillarMat) this.assetCache?.shaderPool.release('column', impactPillarMat);
      },
    });
  }

  public removeEntity(entityId: number): void {
    const trail = this.dashTrails.get(entityId);
    if (trail) {
      trail.dispose();
      this.dashTrails.delete(entityId);
    }
  }

  public update(dt: number): void {
    for (const [id, aoe] of this.delayedAoEs.entries()) {
      aoe.elapsed += dt;
      const progress = Math.min(1, aoe.elapsed / aoe.totalDuration);
      const fillScale = Math.max(0.08, progress) * aoe.diameter;
      aoe.progressDisc.scaling.set(fillScale, 1, fillScale);
      aoe.outerRing.visibility = 0.72 + Math.sin(aoe.elapsed * 10) * 0.14;
      aoe.progressDisc.visibility = 0.5 + 0.38 * progress;

      if (aoe.runeDisc) {
        aoe.runeDisc.rotation.y += dt * 1.4;
      }
      if (aoe.swirlMat) {
        aoe.swirlMat.setFloat('uTime', aoe.elapsed);
      }

      if (this.effectsEnabled && this.particlePool && aoe.wispEmitIntervalSec > 0) {
        aoe.wispCooldownSec -= dt;
        if (aoe.wispCooldownSec <= 0) {
          aoe.wispCooldownSec = aoe.wispEmitIntervalSec;
          this.particlePool.emitMotes({
            position: aoe.position,
            textureId: 'vfx_particle_wisp_curl',
            count: 2,
            colorCore: aoe.palette.core,
            colorEdge: aoe.palette.mid,
            minSize: 0.22,
            maxSize: 0.45,
            minSpeed: 1.2,
            maxSpeed: 2.8,
            minLifeSec: 0.28,
            maxLifeSec: 0.48,
            emitRadius: aoe.targetRadius * 0.65,
            gravityY: 1.2,
            directionUpBias: 0.85,
          });
        }
      }

      if (aoe.elapsed >= aoe.totalDuration) {
        aoe.release();
        this.delayedAoEs.delete(id);
      }
    }

    if (this.detonations.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.detonations.length; i++) {
        const det = this.detonations[i]!;
        det.elapsed += dt;
        const progress = Math.min(1, det.elapsed / det.duration);
        const shockScale = (0.45 + 0.65 * progress) * det.diameter;
        det.shockwave.scaling.set(shockScale, 1, shockScale);
        det.shockwave.visibility = 0.95 * (1 - progress);

        if (det.column && det.columnMat) {
          const colScaleXZ = det.columnBaseScaleXZ * (1.0 + progress * 0.22);
          const colScaleY = det.columnBaseScaleY * (1.0 + progress * 0.45);
          det.column.scaling.set(colScaleXZ, colScaleY, colScaleXZ);
          det.columnMat.setFloat('uTime', det.elapsed);
          det.columnMat.setFloat('uAlpha', 1.0 - progress);
        }

        if (det.elapsed < det.duration) {
          this.detonations[writeIdx++] = det;
        } else {
          det.release();
        }
      }
      this.detonations.length = writeIdx;
    }

    if (this.dashImpacts.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.dashImpacts.length; i++) {
        const impact = this.dashImpacts[i]!;
        impact.elapsed += dt;

        const swProgress = Math.min(1, impact.elapsed / impact.shockwaveDuration);
        const swScale = (0.2 + 0.9 * swProgress) * impact.diameter;
        impact.shockwave.scaling.set(swScale, 1, swScale);
        impact.shockwave.visibility = 0.95 * (1 - swProgress);

        if (impact.dome && impact.domeMat) {
          const domeProgress = Math.min(1, impact.elapsed / impact.domeDuration);
          const domeDiameter = impact.maxDiameter * (0.35 + 0.72 * domeProgress);
          impact.dome.scaling.set(domeDiameter, domeDiameter * 0.52, domeDiameter);
          impact.domeMat.setFloat('uTime', impact.elapsed);
          impact.domeMat.setFloat('uAlpha', (1 - domeProgress) * 0.9);
        }

        if (impact.pillar && impact.pillarMat) {
          const pillarProgress = Math.min(1, impact.elapsed / impact.domeDuration);
          const pScaleXZ = impact.pillarBaseScaleXZ * (1.0 + pillarProgress * 0.35);
          const pScaleY = impact.pillarBaseScaleY * (1.0 + pillarProgress * 0.55);
          impact.pillar.scaling.set(pScaleXZ, pScaleY, pScaleXZ);
          impact.pillarMat.setFloat('uTime', impact.elapsed);
          impact.pillarMat.setFloat('uAlpha', 1 - pillarProgress);
        }

        if (impact.decal) {
          const decalProgress = Math.min(1, impact.elapsed / impact.decalDuration);
          impact.decal.visibility = 0.9 * Math.max(0, 1 - Math.pow(decalProgress, 1.8));
        }

        if (impact.elapsed < impact.decalDuration) {
          this.dashImpacts[writeIdx++] = impact;
        } else {
          impact.release();
        }
      }
      this.dashImpacts.length = writeIdx;
    }

    if (this.fadingDashTrails.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.fadingDashTrails.length; i++) {
        const trail = this.fadingDashTrails[i]!;
        if (trail.stepFade(dt)) {
          this.fadingDashTrails[writeIdx++] = trail;
        } else {
          trail.dispose();
        }
      }
      this.fadingDashTrails.length = writeIdx;
    }
  }

  public dispose(): void {
    for (const trail of this.dashTrails.values()) {
      trail.dispose();
    }
    this.dashTrails.clear();
    for (const trail of this.fadingDashTrails) {
      trail.dispose();
    }
    this.fadingDashTrails = [];

    for (const aoe of this.delayedAoEs.values()) {
      aoe.release();
    }
    this.delayedAoEs.clear();

    for (const det of this.detonations) {
      det.release();
    }
    this.detonations = [];

    for (const impact of this.dashImpacts) {
      impact.release();
    }
    this.dashImpacts = [];
  }
}
