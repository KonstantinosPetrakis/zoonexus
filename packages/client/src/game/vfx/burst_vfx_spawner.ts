import { Color3, Mesh, MeshBuilder, Scene, ShaderMaterial, StandardMaterial, Vector3 } from '@babylonjs/core';
import { VfxAssetCache } from './vfx_asset_cache';
import { VfxParticlePool } from './vfx_particle_pool';
import {
  resolveItemBurstPreset,
  SpellVfxPalette,
  SUMMONER_VFX_PALETTES,
  VfxTextureId,
} from './vfx_presets';
import { ActiveDelayedAoEVfx, ActiveSimpleBurstVfx } from './vfx_types';

export interface BurstVfxContext {
  scene: Scene;
  nextId: () => number;
  burstVfx: ActiveSimpleBurstVfx[];
  delayedAoEs: Map<number, ActiveDelayedAoEVfx>;
  assetCache?: VfxAssetCache;
  particlePool?: VfxParticlePool;
  effectsEnabled: boolean;
  spawnDelayedAoE?: (id: number, position: Vector3, radius: number, duration: number, spellId?: string) => void;
  spawnDetonationPillar?: (position: Vector3, radius: number, spellId?: string) => void;
}

export function createSolidFallbackMaterial(
  scene: Scene,
  name: string,
  color: Color3,
  alpha: number
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = color;
  mat.emissiveColor = color;
  mat.alpha = alpha;
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  return mat;
}

function spawnGroundMaskBurst(
  ctx: BurstVfxContext,
  options: {
    namePrefix: string;
    position: Vector3;
    yOffset: number;
    diameter: number;
    textureId: VfxTextureId;
    color: Color3;
    alpha: number;
    duration: number;
    startScale: number;
    endScale: number;
    spinSpeed?: number;
    riseMeters?: number;
    renderingGroupId?: number;
  }
): void {
  const id = ctx.nextId();
  const cache = ctx.assetCache;
  const mat = cache
    ? cache.getFrozenMaskMaterial(options.textureId, options.color, true)
    : createSolidFallbackMaterial(ctx.scene, `${options.namePrefix}_mat_${id}`, options.color, options.alpha * 0.75);

  const disc = cache
    ? cache.meshPool.acquire('unit_ground', {
        name: `${options.namePrefix}_${id}`,
        renderingGroupId: options.renderingGroupId ?? 2,
      })
    : MeshBuilder.CreateGround(`${options.namePrefix}_${id}`, { width: 1, height: 1 }, ctx.scene);
  const baseY = options.position.y + options.yOffset;
  disc.position.set(options.position.x, baseY, options.position.z);
  const initialScale = options.diameter * options.startScale;
  disc.scaling.set(initialScale, 1, initialScale);
  disc.material = mat;
  disc.isPickable = false;
  disc.renderingGroupId = options.renderingGroupId ?? 2;
  disc.visibility = options.alpha;

  const spin = options.spinSpeed ?? 0;
  const rise = options.riseMeters ?? 0;
  ctx.burstVfx.push({
    mesh: disc,
    material: mat,
    elapsed: 0,
    duration: options.duration,
    onUpdate: (progress, mesh) => {
      const easeOut = 1 - Math.pow(1 - progress, 2);
      const s = options.diameter * (options.startScale + (options.endScale - options.startScale) * easeOut);
      mesh.scaling.set(s, 1, s);
      if (rise !== 0) {
        mesh.position.y = baseY + rise * progress;
      }
      if (spin !== 0) {
        mesh.rotation.y = spin * progress;
      }
      mesh.visibility = options.alpha * (1 - progress);
    },
    release: () => {
      if (cache) {
        cache.meshPool.release('unit_ground', disc);
      } else {
        disc.dispose();
        mat.dispose(true, false);
      }
    },
  });
}

function spawnFresnelDomeBurst(
  ctx: BurstVfxContext,
  namePrefix: string,
  position: Vector3,
  maxDiameter: number,
  duration: number,
  palette: SpellVfxPalette
): void {
  const cache = ctx.assetCache;
  if (!ctx.effectsEnabled || !cache) return;
  const noiseTex = cache.getTexture('vfx_noise_turbulence_tile');
  if (!noiseTex) return;

  const id = ctx.nextId();
  const dome = cache.meshPool.acquire('unit_hemisphere', {
    name: `${namePrefix}_dome_${id}`,
    renderingGroupId: 2,
  });
  dome.position.set(position.x, position.y + 0.03, position.z);

  const mat = cache.shaderPool.acquireDome(noiseTex, palette, 0.9);
  dome.material = mat;

  ctx.burstVfx.push({
    mesh: dome,
    material: mat,
    elapsed: 0,
    duration,
    onUpdate: (progress, mesh, m) => {
      const easeOut = 1 - Math.pow(1 - progress, 2);
      const scale = Math.max(0.25, maxDiameter * (0.35 + 0.65 * easeOut));
      mesh.scaling.set(scale, scale * 0.85, scale);
      if (m instanceof ShaderMaterial) {
        m.setFloat('uTime', progress * duration * 2.5);
        m.setFloat('uAlpha', 0.9 * (1 - progress));
      }
    },
    release: () => {
      cache.meshPool.release('unit_hemisphere', dome);
      cache.shaderPool.release('dome', mat);
    },
  });
}

export function spawnFlashBurstVfx(ctx: BurstVfxContext, origin: Vector3, destination: Vector3): void {
  const pal = SUMMONER_VFX_PALETTES.flash;

  spawnGroundMaskBurst(ctx, {
    namePrefix: 'flash_orig',
    position: origin,
    yOffset: 0.08,
    diameter: 2.6,
    textureId: 'vfx_shockwave_ring_soft',
    color: pal.mid,
    alpha: 0.95,
    duration: 0.36,
    startScale: 0.45,
    endScale: 1.15,
  });
  spawnGroundMaskBurst(ctx, {
    namePrefix: 'flash_orig_rune',
    position: origin,
    yOffset: 0.06,
    diameter: 2.2,
    textureId: 'vfx_ring_arcane_outer',
    color: pal.core,
    alpha: 0.88,
    duration: 0.34,
    startScale: 0.9,
    endScale: 0.35,
    spinSpeed: 2.2,
  });

  spawnGroundMaskBurst(ctx, {
    namePrefix: 'flash_dest',
    position: destination,
    yOffset: 0.09,
    diameter: 2.8,
    textureId: 'vfx_ring_arcane_outer',
    color: pal.core,
    alpha: 0.95,
    duration: 0.38,
    startScale: 0.4,
    endScale: 1.1,
    spinSpeed: -2.0,
  });
  spawnGroundMaskBurst(ctx, {
    namePrefix: 'flash_dest_wave',
    position: destination,
    yOffset: 0.07,
    diameter: 2.6,
    textureId: 'vfx_shockwave_ring_soft',
    color: pal.mid,
    alpha: 0.9,
    duration: 0.32,
    startScale: 0.35,
    endScale: 1.2,
  });

  if (ctx.effectsEnabled && ctx.particlePool) {
    for (const [pos, count] of [
      [origin, 16] as const,
      [destination, 22] as const,
    ]) {
      ctx.particlePool.spawnRadialBurst({
        position: new Vector3(pos.x, pos.y + 0.55, pos.z),
        textureId: 'vfx_particle_spark_shard',
        count,
        colorCore: pal.core,
        colorEdge: pal.mid,
        minSize: 0.2,
        maxSize: 0.48,
        minSpeed: 3.8,
        maxSpeed: 9.2,
        minLifeSec: 0.2,
        maxLifeSec: 0.4,
        emitRadius: 0.35,
        gravityY: -1.6,
        directionUpBias: 0.55,
      });
      ctx.particlePool.spawnRadialBurst({
        position: new Vector3(pos.x, pos.y + 0.45, pos.z),
        textureId: 'vfx_particle_soft_glow',
        count: Math.round(count * 0.55),
        colorCore: pal.core,
        colorEdge: pal.glow,
        minSize: 0.35,
        maxSize: 0.78,
        minSpeed: 1.8,
        maxSpeed: 4.5,
        minLifeSec: 0.18,
        maxLifeSec: 0.34,
        emitRadius: 0.3,
        gravityY: 0.8,
      });
    }
  }
}

export function spawnSmiteLightningVfx(ctx: BurstVfxContext, position: Vector3): void {
  const pal = SUMMONER_VFX_PALETTES.smite;
  const height = 9.5;
  const segments = 5;
  const boltPath: Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const jitter = i === 0 || i === segments ? 0 : 0.48;
    boltPath.push(
      new Vector3(
        position.x + (Math.random() - 0.5) * jitter,
        position.y + height * (1 - t),
        position.z + (Math.random() - 0.5) * jitter
      )
    );
  }

  const cache = ctx.assetCache;
  const boltMat = cache
    ? cache.getFrozenSolidMaterial(pal.core)
    : createSolidFallbackMaterial(ctx.scene, `smite_bolt_mat_${ctx.nextId()}`, pal.core, 0.98);
  const boltName = `smite_bolt_${ctx.nextId()}`;
  const acquiredBolt = cache
    ? cache.meshPool.acquireUpdatableTube(boltName, boltPath, 0.16, 8)
    : {
        mesh: MeshBuilder.CreateTube(boltName, { path: boltPath, radius: 0.16, tessellation: 8 }, ctx.scene),
        key: '',
      };
  const bolt = acquiredBolt.mesh;
  bolt.material = boltMat;
  bolt.isPickable = false;
  bolt.renderingGroupId = 2;
  bolt.visibility = 0.98;

  ctx.burstVfx.push({
    mesh: bolt,
    material: boltMat,
    elapsed: 0,
    duration: 0.28,
    onUpdate: (progress, mesh) => {
      mesh.visibility = 0.98 * (1 - progress);
    },
    release: () => {
      if (cache) {
        cache.meshPool.releaseUpdatableTube(bolt, acquiredBolt.key);
      } else {
        bolt.dispose();
        boltMat.dispose(true, false);
      }
    },
  });

  if (ctx.effectsEnabled && cache) {
    const streaksTex = cache.getTexture('vfx_noise_streaks_vertical');
    if (streaksTex) {
      const colId = ctx.nextId();
      const col = cache.meshPool.acquire('unit_cylinder_tapered', {
        name: `smite_col_${colId}`,
        renderingGroupId: 2,
      });
      col.position.set(position.x, position.y + height * 0.5, position.z);
      col.scaling.set(1.9, height, 1.9);
      const colMat = cache.shaderPool.acquireColumn(streaksTex, pal, 1.15);
      col.material = colMat;
      ctx.burstVfx.push({
        mesh: col,
        material: colMat,
        elapsed: 0,
        duration: 0.4,
        onUpdate: (progress, _m, m) => {
          if (m instanceof ShaderMaterial) {
            m.setFloat('uTime', progress * 0.8);
            m.setFloat('uProgress', progress);
            m.setFloat('uAlpha', Math.max(0, 1.15 * (1 - progress)));
          }
        },
        release: () => {
          cache.meshPool.release('unit_cylinder_tapered', col);
          cache.shaderPool.release('column', colMat);
        },
      });
    }
  }

  spawnGroundMaskBurst(ctx, {
    namePrefix: 'smite_crack',
    position,
    yOffset: 0.05,
    diameter: 2.8,
    textureId: 'vfx_crack_impact_radial',
    color: pal.mid,
    alpha: 0.92,
    duration: 0.58,
    startScale: 0.85,
    endScale: 1.08,
    renderingGroupId: 1,
  });
  spawnGroundMaskBurst(ctx, {
    namePrefix: 'smite_ring',
    position,
    yOffset: 0.08,
    diameter: 3.1,
    textureId: 'vfx_shockwave_ring_soft',
    color: pal.core,
    alpha: 0.95,
    duration: 0.34,
    startScale: 0.35,
    endScale: 1.15,
  });

  if (ctx.effectsEnabled && ctx.particlePool) {
    ctx.particlePool.spawnRadialBurst({
      position: new Vector3(position.x, position.y + 0.35, position.z),
      textureId: 'vfx_particle_spark_shard',
      count: 26,
      colorCore: pal.core,
      colorEdge: pal.mid,
      minSize: 0.24,
      maxSize: 0.56,
      minSpeed: 5.5,
      maxSpeed: 13.5,
      minLifeSec: 0.2,
      maxLifeSec: 0.4,
      emitRadius: 0.3,
      gravityY: -3.2,
      directionUpBias: 0.55,
    });
  }
}

export function spawnHealMistVfx(ctx: BurstVfxContext, position: Vector3): void {
  const pal = SUMMONER_VFX_PALETTES.heal;

  spawnGroundMaskBurst(ctx, {
    namePrefix: 'heal_rune',
    position,
    yOffset: 0.07,
    diameter: 2.7,
    textureId: 'vfx_ring_arcane_outer',
    color: pal.mid,
    alpha: 0.88,
    duration: 0.65,
    startScale: 0.45,
    endScale: 1.15,
    spinSpeed: 1.8,
    riseMeters: 0.45,
  });
  spawnGroundMaskBurst(ctx, {
    namePrefix: 'heal_wave',
    position,
    yOffset: 0.06,
    diameter: 2.5,
    textureId: 'vfx_shockwave_ring_soft',
    color: pal.core,
    alpha: 0.82,
    duration: 0.52,
    startScale: 0.35,
    endScale: 1.2,
    riseMeters: 0.85,
  });

  if (ctx.effectsEnabled && ctx.particlePool) {
    ctx.particlePool.spawnRadialBurst({
      position: new Vector3(position.x, position.y + 0.35, position.z),
      textureId: 'vfx_particle_wisp_curl',
      count: 16,
      colorCore: pal.core,
      colorEdge: pal.mid,
      minSize: 0.22,
      maxSize: 0.48,
      minSpeed: 1.8,
      maxSpeed: 4.6,
      minLifeSec: 0.35,
      maxLifeSec: 0.65,
      emitRadius: 0.6,
      gravityY: 1.8,
      directionUpBias: 0.9,
    });
    ctx.particlePool.spawnRadialBurst({
      position: new Vector3(position.x, posYOrZero(position) + 0.3, position.z),
      textureId: 'vfx_particle_soft_glow',
      count: 14,
      colorCore: pal.core,
      colorEdge: pal.glow,
      minSize: 0.22,
      maxSize: 0.46,
      minSpeed: 1.4,
      maxSpeed: 3.4,
      minLifeSec: 0.4,
      maxLifeSec: 0.72,
      emitRadius: 0.7,
      gravityY: 1.4,
      directionUpBias: 1.0,
    });
  }
}

function posYOrZero(pos: Vector3): number {
  return Number.isFinite(pos.y) ? pos.y : 0;
}

export function spawnCleanseBurstVfx(ctx: BurstVfxContext, position: Vector3): void {
  const pal = SUMMONER_VFX_PALETTES.cleanse;

  spawnGroundMaskBurst(ctx, {
    namePrefix: 'cleanse_wave',
    position,
    yOffset: 0.14,
    diameter: 3.0,
    textureId: 'vfx_shockwave_ring_soft',
    color: pal.core,
    alpha: 0.95,
    duration: 0.45,
    startScale: 0.35,
    endScale: 1.25,
  });
  spawnGroundMaskBurst(ctx, {
    namePrefix: 'cleanse_rune',
    position,
    yOffset: 0.12,
    diameter: 2.6,
    textureId: 'vfx_ring_arcane_outer',
    color: pal.mid,
    alpha: 0.88,
    duration: 0.48,
    startScale: 0.5,
    endScale: 1.1,
    spinSpeed: -2.4,
  });
  spawnFresnelDomeBurst(ctx, 'cleanse', position, 2.5, 0.38, pal);

  if (ctx.effectsEnabled && ctx.particlePool) {
    ctx.particlePool.spawnRadialBurst({
      position: new Vector3(position.x, position.y + 0.55, position.z),
      textureId: 'vfx_particle_spark_shard',
      count: 20,
      colorCore: pal.core,
      colorEdge: pal.mid,
      minSize: 0.2,
      maxSize: 0.44,
      minSpeed: 4.5,
      maxSpeed: 9.8,
      minLifeSec: 0.22,
      maxLifeSec: 0.42,
      emitRadius: 0.35,
      gravityY: -1.0,
      directionUpBias: 0.55,
    });
  }
}

export function spawnChainLightningVfx(
  ctx: BurstVfxContext,
  points: { x: number; yVisual: number; z: number }[],
  colorName: 'blue' | 'purple' | 'gold'
): void {
  if (points.length < 2) return;
  const color =
    colorName === 'purple'
      ? new Color3(0.76, 0.28, 1.0)
      : colorName === 'gold'
        ? new Color3(1.0, 0.82, 0.25)
        : new Color3(0.35, 0.86, 1.0);
  const coreColor = new Color3(0.95, 0.98, 1.0);
  const origin = points[0]!;

  for (let i = 1; i < points.length; i++) {
    const dst = points[i]!;
    const arcPath: Vector3[] = [];
    const steps = 4;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const jitter = s === 0 || s === steps ? 0 : 0.45;
      arcPath.push(
        new Vector3(
          origin.x + (dst.x - origin.x) * t + (Math.random() - 0.5) * jitter,
          origin.yVisual + (dst.yVisual - origin.yVisual) * t + (s === 0 || s === steps ? 0 : 0.25 + Math.random() * 0.25),
          origin.z + (dst.z - origin.z) * t + (Math.random() - 0.5) * jitter
        )
      );
    }

    const cache = ctx.assetCache;
    const outerMat = cache
      ? cache.getFrozenSolidMaterial(color)
      : createSolidFallbackMaterial(ctx.scene, `lightning_mat_${ctx.nextId()}`, color, 0.92);
    const outerName = `lightning_tube_${ctx.nextId()}`;
    const acquiredOuter = cache
      ? cache.meshPool.acquireUpdatableTube(outerName, arcPath, 0.09, 6)
      : {
          mesh: MeshBuilder.CreateTube(outerName, { path: arcPath, radius: 0.09, tessellation: 6 }, ctx.scene),
          key: '',
        };
    const outerTube = acquiredOuter.mesh;
    outerTube.material = outerMat;
    outerTube.isPickable = false;
    outerTube.renderingGroupId = 2;
    outerTube.visibility = 0.92;

    ctx.burstVfx.push({
      mesh: outerTube,
      material: outerMat,
      elapsed: 0,
      duration: 0.28,
      onUpdate: (progress, mesh) => {
        mesh.visibility = 0.92 * (1 - progress);
      },
      release: () => {
        if (cache) {
          cache.meshPool.releaseUpdatableTube(outerTube, acquiredOuter.key);
        } else {
          outerTube.dispose();
          outerMat.dispose(true, false);
        }
      },
    });

    const coreMat = cache
      ? cache.getFrozenSolidMaterial(coreColor)
      : createSolidFallbackMaterial(ctx.scene, `lightning_core_mat_${ctx.nextId()}`, coreColor, 0.96);
    const coreName = `lightning_core_${ctx.nextId()}`;
    const acquiredCore = cache
      ? cache.meshPool.acquireUpdatableTube(coreName, arcPath, 0.035, 6)
      : {
          mesh: MeshBuilder.CreateTube(coreName, { path: arcPath, radius: 0.035, tessellation: 6 }, ctx.scene),
          key: '',
        };
    const coreTube = acquiredCore.mesh;
    coreTube.material = coreMat;
    coreTube.isPickable = false;
    coreTube.renderingGroupId = 2;
    coreTube.visibility = 0.96;

    ctx.burstVfx.push({
      mesh: coreTube,
      material: coreMat,
      elapsed: 0,
      duration: 0.24,
      onUpdate: (progress, mesh) => {
        mesh.visibility = 0.96 * (1 - progress);
      },
      release: () => {
        if (cache) {
          cache.meshPool.releaseUpdatableTube(coreTube, acquiredCore.key);
        } else {
          coreTube.dispose();
          coreMat.dispose(true, false);
        }
      },
    });

    if (ctx.effectsEnabled && ctx.particlePool) {
      ctx.particlePool.spawnRadialBurst({
        position: new Vector3(dst.x, dst.yVisual, dst.z),
        textureId: 'vfx_particle_spark_shard',
        count: 10,
        colorCore: coreColor,
        colorEdge: color,
        minSize: 0.16,
        maxSize: 0.34,
        minSpeed: 3.2,
        maxSpeed: 7.4,
        minLifeSec: 0.16,
        maxLifeSec: 0.3,
        emitRadius: 0.2,
        gravityY: -1.8,
      });
    }
  }
}

export function spawnProjectileVolleyVfx(
  ctx: BurstVfxContext,
  origin: { x: number; yVisual: number; z: number },
  targets: { x: number; yVisual: number; z: number }[],
  style: 'ice_bolt' | 'fire_bolt'
): void {
  const isIce = style === 'ice_bolt';
  const color = isIce ? new Color3(0.08, 0.48, 1.0) : new Color3(1.0, 0.36, 0.04);
  const coreColor = isIce ? new Color3(0.32, 0.76, 1.0) : new Color3(1.0, 0.78, 0.22);
  const originPos = new Vector3(origin.x, origin.yVisual, origin.z);

  spawnGroundMaskBurst(ctx, {
    namePrefix: `volley_launch_${style}`,
    position: originPos,
    yOffset: 0.1,
    diameter: 2.2,
    textureId: isIce ? 'vfx_frost_crystal_ring' : 'vfx_shockwave_ring_soft',
    color,
    alpha: 0.85,
    duration: 0.3,
    startScale: 0.45,
    endScale: 1.15,
  });

  const cache = ctx.assetCache;
  const startY = origin.yVisual + 0.9;
  for (const target of targets) {
    const mat = cache
      ? cache.getFrozenSolidMaterial(coreColor)
      : createSolidFallbackMaterial(ctx.scene, `volley_mat_${ctx.nextId()}`, coreColor, 0.94);
    const boltName = `volley_bolt_${ctx.nextId()}`;
    const bolt = cache
      ? cache.meshPool.acquire('unit_bolt_cone', { name: boltName, renderingGroupId: 2 })
      : MeshBuilder.CreateCylinder(
          boltName,
          { diameterBottom: 0.14, diameterTop: 0.38, height: 0.85, tessellation: 10 },
          ctx.scene
        );
    bolt.material = mat;
    bolt.isPickable = false;
    bolt.renderingGroupId = 2;
    bolt.visibility = 0.94;
    bolt.position.set(origin.x, startY, origin.z);
    const dx = target.x - origin.x;
    const dz = target.z - origin.z;
    bolt.rotation.x = Math.PI / 2;
    bolt.rotation.y = Math.atan2(dx, dz);

    let spawnedArrival = false;
    ctx.burstVfx.push({
      mesh: bolt,
      material: mat,
      elapsed: 0,
      duration: 0.26,
      onUpdate: (progress, mesh) => {
        mesh.position.x = origin.x + dx * progress;
        mesh.position.y = startY + (target.yVisual + 0.6 - startY) * progress;
        mesh.position.z = origin.z + dz * progress;
        mesh.visibility = 0.94 * (1 - progress * 0.45);
        if (progress >= 0.88 && !spawnedArrival) {
          spawnedArrival = true;
          if (ctx.effectsEnabled && ctx.particlePool) {
            ctx.particlePool.spawnRadialBurst({
              position: new Vector3(target.x, target.yVisual + 0.5, target.z),
              textureId: isIce ? 'vfx_particle_frost_shard' : 'vfx_particle_flame_ember',
              count: 8,
              colorCore: coreColor,
              colorEdge: color,
              minSize: 0.2,
              maxSize: 0.4,
              minSpeed: 2.2,
              maxSpeed: 5.5,
              minLifeSec: 0.18,
              maxLifeSec: 0.36,
              emitRadius: 0.25,
              gravityY: isIce ? -1.4 : 1.1,
            });
          }
        }
      },
      release: () => {
        if (cache) {
          cache.meshPool.release('unit_bolt_cone', bolt);
        } else {
          bolt.dispose();
          mat.dispose(true, false);
        }
      },
    });
  }
}

export function spawnFountainLaserVfx(
  ctx: BurstVfxContext,
  sourcePos: Vector3,
  targetPos: Vector3,
  team?: 'blue' | 'red' | 'neutral'
): void {
  const id = ctx.nextId();
  const cache = ctx.assetCache;
  const beamColor = team === 'red' ? new Color3(1.0, 0.22, 0.32) : new Color3(0.2, 0.78, 1.0);
  const dist = Math.max(0.1, Vector3.Distance(sourcePos, targetPos));
  const midX = (sourcePos.x + targetPos.x) * 0.5;
  const midY = (sourcePos.y + targetPos.y) * 0.5;
  const midZ = (sourcePos.z + targetPos.z) * 0.5;

  const orientBeam = (mesh: Mesh, diameter: number): void => {
    mesh.position.set(midX, midY, midZ);
    mesh.scaling.set(diameter, dist, diameter);
    mesh.lookAt(targetPos);
    mesh.rotate(Vector3.Right(), Math.PI / 2);
  };

  const outerMat = cache
    ? cache.getFrozenSolidMaterial(beamColor)
    : createSolidFallbackMaterial(ctx.scene, `fountain_laser_outer_${id}`, beamColor, 0.85);
  const outerBeam = cache
    ? cache.meshPool.acquire('unit_cylinder_solid', { name: `fountain_laser_beam_${id}`, renderingGroupId: 2 })
    : MeshBuilder.CreateCylinder(
        `fountain_laser_beam_${id}`,
        { diameter: 1, height: 1, tessellation: 12 },
        ctx.scene
      );
  orientBeam(outerBeam, 0.44);
  outerBeam.material = outerMat;
  outerBeam.isPickable = false;
  outerBeam.visibility = 0.85;

  ctx.burstVfx.push({
    mesh: outerBeam,
    material: outerMat,
    elapsed: 0,
    duration: 0.45,
    onUpdate: (progress, mesh) => {
      mesh.visibility = 0.85 * (1 - progress * 0.85);
    },
    release: () => {
      if (cache) {
        cache.meshPool.release('unit_cylinder_solid', outerBeam);
      } else {
        outerBeam.dispose();
        outerMat.dispose(true, false);
      }
    },
  });

  const coreMat = cache
    ? cache.getFrozenSolidMaterial(new Color3(1, 1, 1))
    : createSolidFallbackMaterial(ctx.scene, `fountain_laser_core_${id}`, new Color3(1, 1, 1), 0.95);
  const coreBeam = cache
    ? cache.meshPool.acquire('unit_cylinder_solid', {
        name: `fountain_laser_core_beam_${id}`,
        renderingGroupId: 2,
      })
    : MeshBuilder.CreateCylinder(
        `fountain_laser_core_beam_${id}`,
        { diameter: 1, height: 1, tessellation: 12 },
        ctx.scene
      );
  orientBeam(coreBeam, 0.16);
  coreBeam.material = coreMat;
  coreBeam.isPickable = false;
  coreBeam.visibility = 0.95;

  ctx.burstVfx.push({
    mesh: coreBeam,
    material: coreMat,
    elapsed: 0,
    duration: 0.45,
    onUpdate: (progress, mesh) => {
      mesh.visibility = 0.95 * (1 - progress);
    },
    release: () => {
      if (cache) {
        cache.meshPool.release('unit_cylinder_solid', coreBeam);
      } else {
        coreBeam.dispose();
        coreMat.dispose(true, false);
      }
    },
  });

  spawnGroundMaskBurst(ctx, {
    namePrefix: 'fountain_laser_hit',
    position: targetPos,
    yOffset: 0.05,
    diameter: 2.2,
    textureId: 'vfx_shockwave_ring_soft',
    color: beamColor,
    alpha: 0.9,
    duration: 0.35,
    startScale: 0.5,
    endScale: 1.25,
  });
}

export function spawnItemActiveBurstVfx(
  ctx: BurstVfxContext,
  position: Vector3,
  radius: number,
  behaviorId: string,
  duration: number
): void {
  if (behaviorId === 'active_redemption_start' && ctx.spawnDelayedAoE) {
    ctx.spawnDelayedAoE(ctx.nextId(), position, radius, duration, 'item_redemption');
    return;
  }

  if (behaviorId === 'active_redemption_detonate') {
    if (ctx.spawnDetonationPillar) {
      ctx.spawnDetonationPillar(position, radius, 'item_redemption');
    }
    if (ctx.effectsEnabled && ctx.particlePool) {
      const pal = SUMMONER_VFX_PALETTES.heal;
      ctx.particlePool.spawnRadialBurst({
        position: new Vector3(position.x, position.y + 0.5, position.z),
        textureId: 'vfx_particle_soft_glow',
        count: 20,
        colorCore: pal.core,
        colorEdge: pal.mid,
        minSize: 0.28,
        maxSize: 0.62,
        minSpeed: 2.2,
        maxSpeed: 5.5,
        minLifeSec: 0.35,
        maxLifeSec: 0.65,
        emitRadius: radius * 0.55,
        gravityY: 1.5,
        directionUpBias: 0.85,
      });
    }
    return;
  }

  const preset = resolveItemBurstPreset(behaviorId);
  const diameter = Math.max(1.8, radius * 2.0);
  const burstDuration = Math.max(0.28, duration);

  spawnGroundMaskBurst(ctx, {
    namePrefix: `item_wave_${behaviorId}`,
    position,
    yOffset: 0.08,
    diameter,
    textureId: preset.ringTexture,
    color: preset.palette.mid,
    alpha: 0.92,
    duration: burstDuration,
    startScale: 0.38,
    endScale: 1.05,
  });

  if (preset.secondaryTexture) {
    spawnGroundMaskBurst(ctx, {
      namePrefix: `item_rune_${behaviorId}`,
      position,
      yOffset: 0.06,
      diameter: diameter * 0.92,
      textureId: preset.secondaryTexture,
      color: preset.palette.core,
      alpha: 0.82,
      duration: burstDuration * 1.1,
      startScale: 0.55,
      endScale: 1.0,
      spinSpeed: preset.secondaryTexture === 'vfx_crack_impact_radial' ? 0 : 1.8,
      renderingGroupId: 1,
    });
  }

  if (preset.domeDurationSec) {
    spawnFresnelDomeBurst(
      ctx,
      `item_${behaviorId}`,
      position,
      Math.max(2.1, radius * 1.15),
      preset.domeDurationSec,
      preset.palette
    );
  }

  if (ctx.effectsEnabled && ctx.particlePool) {
    ctx.particlePool.spawnRadialBurst({
      position: new Vector3(position.x, position.y + 0.45, position.z),
      textureId: preset.particleTexture,
      count: preset.particleCount,
      colorCore: preset.palette.core,
      colorEdge: preset.palette.mid,
      minSize: preset.particleSizeMin,
      maxSize: preset.particleSizeMax,
      minSpeed: preset.particleSpeedMin,
      maxSpeed: preset.particleSpeedMax,
      minLifeSec: 0.2,
      maxLifeSec: Math.max(0.36, burstDuration * 0.8),
      emitRadius: Math.min(0.85, Math.max(0.25, radius * 0.28)),
      gravityY: preset.particleTexture === 'vfx_particle_flame_ember' ? 0.9 : -1.8,
      directionUpBias: 0.55,
    });
  }
}
