import {
  Color3,
  Mesh,
  MeshBuilder,
  Scene,
  ShaderMaterial,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { computeYawFromDelta } from '../animation/dash_jump_arc';
import { EntityRenderState } from '../entity_types';
import { createSolidFallbackMaterial } from './burst_vfx_spawner';
import { VFX_PROP_MODEL_REGISTRY } from './projectile_model_registry';
import { VfxAssetCache } from './vfx_asset_cache';
import { createFlameLinesConeMesh } from './vfx_mesh_pool';
import { VfxParticlePool } from './vfx_particle_pool';
import { SpellVfxPalette, VfxTextureId } from './vfx_presets';

const IGNATIUS_CRIMSON_FLAME_PALETTE: SpellVfxPalette = {
  core: new Color3(1.0, 0.52, 0.16),
  mid: new Color3(0.98, 0.12, 0.05),
  edge: new Color3(0.52, 0.02, 0.02),
  glow: new Color3(1.0, 0.18, 0.06),
};

const IGNATIUS_FLAME_LINES_PALETTE: SpellVfxPalette = {
  core: new Color3(1.0, 0.78, 0.28),
  mid: new Color3(1.0, 0.34, 0.06),
  edge: new Color3(0.72, 0.08, 0.02),
  glow: new Color3(1.0, 0.42, 0.08),
};

const QUAGMIRE_RING_COLOR = new Color3(1.0, 0.1, 0.04);
const DEFAULT_ZONE_RING_COLOR = new Color3(1.0, 0.16, 0.06);

interface TimedFxMesh {
  node: TransformNode;
  dispose: () => void;
  elapsed: number;
  duration: number;
  baseScale: number;
  maxScaleMult: number;
  baseAlpha?: number;
}

interface ActiveConeVisual {
  coneId: number;
  casterId: number;
  followCaster: boolean;
  root: TransformNode;
  range: number;
  halfAngleRad: number;
  shaderMat?: ShaderMaterial;
  elapsed: number;
  duration: number;
  particleCooldownSec: number;
  dispose: () => void;
}

interface ActiveZoneVisual {
  zoneId: number;
  casterId: number;
  followCaster: boolean;
  isQuagmire: boolean;
  radius: number;
  ringMesh: Mesh;
  swirlMesh?: Mesh;
  swirlMat?: ShaderMaterial;
  wallMesh?: Mesh;
  wallMat?: ShaderMaterial;
  propNode?: TransformNode;
  elapsed: number;
  duration: number;
  moteCooldownSec: number;
  release: () => void;
}

interface ActiveTetherVisual {
  casterId: number;
  beam: Mesh;
  origin: Vector3;
  target: Vector3;
  ttl: number;
  release: () => void;
}

function resolveSocketOrPosToRef(
  entity: EntityRenderState | undefined,
  socketName: string,
  fallback: { x: number; yVisual?: number; z: number },
  out: Vector3
): Vector3 {
  if (entity && !entity.isFogged) {
    const socket = entity.socketNodes?.[socketName] ?? entity.muzzleNode;
    if (socket) {
      socket.computeWorldMatrix(true);
      out.copyFrom(socket.getAbsolutePosition());
      return out;
    }
  }
  out.set(fallback.x, (fallback.yVisual ?? 0) + 0.9, fallback.z);
  return out;
}

/**
 * Renders champion-specific kinetic VFX for abilities that emit directional cones,
 * persistent ground zones, pull tethers, trap detonations, rocket blasts, and bursts.
 */
export class ChampionFxVfxManager {
  private readonly timedEffects: TimedFxMesh[] = [];
  private readonly activeCones = new Map<number, ActiveConeVisual>();
  private readonly activeZones = new Map<number, ActiveZoneVisual>();
  private readonly activeTethers = new Map<number, ActiveTetherVisual>();
  private readonly scratchEmitPos = new Vector3();
  private readonly scratchSparkPos = new Vector3();
  private readonly scratchDirMin = new Vector3();
  private readonly scratchDirMax = new Vector3();
  private readonly scratchTetherStart = new Vector3();
  private readonly scratchTetherEnd = new Vector3();
  private readonly scratchTetherMid = new Vector3();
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

  public setEffectsEnabled(enabled: boolean): void {
    this.effectsEnabled = enabled;
  }

  public spawnConeBlast(options: {
    coneId?: number;
    casterId: number;
    spellId: string;
    origin: { x: number; yVisual: number; z: number };
    direction: { x: number; z: number };
    range: number;
    angleDeg: number;
    durationSeconds?: number;
    followCaster?: boolean;
    entities?: ReadonlyMap<number, EntityRenderState>;
  }): void {
    const {
      coneId = this.nextId(),
      casterId,
      origin,
      direction,
      range,
      angleDeg,
      durationSeconds = 3.0,
      followCaster = true,
      entities,
    } = options;

    this.endCone(coneId);
    for (const [existingId, cone] of this.activeCones.entries()) {
      if (cone.casterId === casterId) {
        this.endCone(existingId);
      }
    }

    const caster = entities?.get(casterId);
    const muzzle = resolveSocketOrPosToRef(caster, 'projectile_origin', origin, this.scratchEmitPos);
    const yaw = computeYawFromDelta(direction.x, direction.z) ?? caster?.mesh.rotation.y ?? 0;
    const halfAngleRad = ((angleDeg * Math.PI) / 180) / 2;

    const root = new TransformNode(`cone_root_${coneId}`, this.scene);
    root.position.set(muzzle.x, origin.yVisual + 0.55, muzzle.z);
    root.rotation.y = yaw;

    const cache = this.assetCache;
    const acquiredCone = cache
      ? cache.meshPool.acquireFlameConeMesh(`cone_lines_${coneId}`, range, halfAngleRad)
      : {
          mesh: createFlameLinesConeMesh(`cone_lines_${coneId}`, this.scene, range, halfAngleRad),
          key: '',
        };
    const linesMesh = acquiredCone.mesh;
    linesMesh.parent = root;
    linesMesh.position.set(0, -0.35, 0);

    let shaderMat: ShaderMaterial | undefined;
    let ownedFallbackMat: StandardMaterial | undefined;
    const noiseTex = cache?.getTexture('vfx_noise_turbulence_tile');
    const streaksTex = cache?.getTexture('vfx_noise_streaks_vertical');
    if (this.effectsEnabled && cache && noiseTex && streaksTex) {
      shaderMat = cache.shaderPool.acquireFlameCone(
        noiseTex,
        streaksTex,
        IGNATIUS_FLAME_LINES_PALETTE,
        0.9
      );
      linesMesh.material = shaderMat;
    } else if (cache) {
      linesMesh.material = cache.getFrozenSolidMaterial(IGNATIUS_FLAME_LINES_PALETTE.mid);
      linesMesh.visibility = 0.52;
    } else {
      ownedFallbackMat = createSolidFallbackMaterial(
        this.scene,
        `cone_fallback_mat_${coneId}`,
        IGNATIUS_FLAME_LINES_PALETTE.mid,
        0.52
      );
      linesMesh.material = ownedFallbackMat;
    }

    const cone: ActiveConeVisual = {
      coneId,
      casterId,
      followCaster,
      root,
      range,
      halfAngleRad,
      shaderMat,
      elapsed: 0,
      duration: Math.max(0.1, durationSeconds),
      particleCooldownSec: 0,
      dispose: () => {
        if (cache) {
          cache.meshPool.releaseFlameConeMesh(linesMesh, acquiredCone.key);
          if (shaderMat) cache.shaderPool.release('flameCone', shaderMat);
        } else {
          linesMesh.dispose();
          shaderMat?.dispose();
          ownedFallbackMat?.dispose();
        }
        root.dispose();
      },
    };
    this.activeCones.set(coneId, cone);
    this.emitConeSparkles(cone, 6);
  }

  private emitConeSparkles(cone: ActiveConeVisual, sampleCount: number): void {
    if (!this.effectsEnabled || !this.particlePool) return;
    const span = Math.max(0.5, cone.range - 0.85);
    for (let i = 0; i < sampleCount; i++) {
      const randAngle = cone.root.rotation.y + (Math.random() - 0.5) * 2 * cone.halfAngleRad;
      const frac = (i + Math.random()) / sampleCount;
      const randDist = 0.5 + frac * span;
      const sx = Math.sin(randAngle);
      const cz = Math.cos(randAngle);
      this.scratchEmitPos.set(
        cone.root.position.x + sx * randDist,
        cone.root.position.y + 0.15,
        cone.root.position.z + cz * randDist
      );
      this.scratchDirMin.set(sx - 0.25, 0.12, cz - 0.25);
      this.scratchDirMax.set(sx + 0.25, 0.45, cz + 0.25);
      this.particlePool.emitMotes({
        textureId: 'vfx_particle_flame_ember',
        position: this.scratchEmitPos,
        count: 1,
        colorCore: IGNATIUS_FLAME_LINES_PALETTE.core,
        colorEdge: IGNATIUS_FLAME_LINES_PALETTE.mid,
        minSize: 0.28,
        maxSize: 0.65,
        minSpeed: 3.6,
        maxSpeed: 6.4,
        minLifeSec: 0.18,
        maxLifeSec: 0.36,
        emitRadius: 0.28,
        gravityY: 1.2,
        directionMin: this.scratchDirMin,
        directionMax: this.scratchDirMax,
      });
      if (i % 2 === 0) {
        this.scratchSparkPos.set(
          cone.root.position.x + sx * 0.45,
          cone.root.position.y + 0.2,
          cone.root.position.z + cz * 0.45
        );
        this.particlePool.emitMotes({
          textureId: 'vfx_particle_spark_shard',
          position: this.scratchSparkPos,
          count: 1,
          colorCore: IGNATIUS_FLAME_LINES_PALETTE.core,
          colorEdge: IGNATIUS_FLAME_LINES_PALETTE.mid,
          minSize: 0.22,
          maxSize: 0.45,
          minSpeed: 9.5,
          maxSpeed: 15.0,
          minLifeSec: 0.28,
          maxLifeSec: 0.46,
          emitRadius: 0.18,
          gravityY: 0.2,
          directionMin: this.scratchDirMin,
          directionMax: this.scratchDirMax,
        });
      }
    }
  }

  private endCone(coneId: number): void {
    const cone = this.activeCones.get(coneId);
    if (!cone) return;
    cone.dispose();
    this.activeCones.delete(coneId);
  }

  public startZone(options: {
    zoneId: number;
    casterId: number;
    spellId: string;
    position: { x: number; yVisual: number; z: number };
    radius: number;
    durationSeconds: number;
    followCaster: boolean;
  }): void {
    this.endZone(options.zoneId);

    const { zoneId, casterId, spellId, position, radius, durationSeconds, followCaster } = options;
    const cache = this.assetCache;
    const isQuagmire = spellId === 'ignatius_r';
    const ringColor = isQuagmire ? QUAGMIRE_RING_COLOR : DEFAULT_ZONE_RING_COLOR;
    const ringMat = this.createMaskOrFallback(
      `zone_ring_mat_${zoneId}`,
      isQuagmire ? 'vfx_rune_circle_swirl' : 'vfx_ring_arcane_outer',
      ringColor,
      0.45
    );

    const ringMesh = this.acquireGround(`zone_ring_${zoneId}`, radius * 2, 1);
    ringMesh.position.set(position.x, position.yVisual + 0.07, position.z);
    ringMesh.material = ringMat;
    ringMesh.visibility = 0.92;

    let swirlMesh: Mesh | undefined;
    let swirlMat: ShaderMaterial | undefined;
    let wallMesh: Mesh | undefined;
    let wallMat: ShaderMaterial | undefined;

    const noiseTex = cache?.getTexture('vfx_noise_turbulence_tile');
    if (this.effectsEnabled && cache && noiseTex) {
      swirlMat = cache.shaderPool.acquireSwirl(
        noiseTex,
        IGNATIUS_CRIMSON_FLAME_PALETTE,
        isQuagmire ? 0.85 : 0.62,
        isQuagmire ? 0.85 : 0.42
      );
      swirlMesh = this.acquireGround(`zone_swirl_${zoneId}`, radius * 2, 1);
      swirlMesh.position.set(position.x, position.yVisual + 0.09, position.z);
      swirlMesh.material = swirlMat;
    }

    const streaksTex = cache?.getTexture('vfx_noise_streaks_vertical');
    if (this.effectsEnabled && cache && streaksTex) {
      const wallHeight = isQuagmire ? 2.1 : 1.75;
      wallMat = cache.shaderPool.acquireColumn(
        streaksTex,
        IGNATIUS_CRIMSON_FLAME_PALETTE,
        isQuagmire ? 0.72 : 0.56
      );
      wallMesh = cache.meshPool.acquire('unit_cylinder_open', {
        name: `zone_wall_${zoneId}`,
        renderingGroupId: 1,
      });
      wallMesh.position.set(position.x, position.yVisual + wallHeight * 0.5, position.z);
      wallMesh.scaling.set(radius * 1.98, wallHeight, radius * 1.98);
      wallMesh.material = wallMat;
    }

    let propNode: TransformNode | undefined;
    let disposeProp: (() => void) | undefined;
    const propKey = isQuagmire ? 'fx_ignatius_infernal_quagmire' : 'fx_ignatius_lava_veil';
    const fxSpec = VFX_PROP_MODEL_REGISTRY[propKey];
    if (fxSpec && cache?.hasProjectileLoaded(fxSpec.glbPath)) {
      const inst = cache.instantiateProjectile(fxSpec, `zone_${zoneId}`, false);
      if (inst) {
        const scale = Math.max(0.5, radius);
        inst.rootNode.position.set(position.x, position.yVisual + 0.1, position.z);
        inst.rootNode.scaling.set(scale, scale * 0.42, scale);
        propNode = inst.rootNode;
        disposeProp = inst.dispose;
      }
    }

    this.activeZones.set(zoneId, {
      zoneId,
      casterId,
      followCaster,
      isQuagmire,
      radius,
      ringMesh,
      swirlMesh,
      swirlMat,
      wallMesh,
      wallMat,
      propNode,
      elapsed: 0,
      duration: Math.max(0.1, durationSeconds),
      moteCooldownSec: 0,
      release: () => {
        disposeProp?.();
        this.releaseGround(ringMesh);
        if (!cache) ringMat.dispose(true, false);
        if (swirlMesh) this.releaseGround(swirlMesh);
        if (swirlMat) cache?.shaderPool.release('swirl', swirlMat);
        if (wallMesh) cache?.meshPool.release('unit_cylinder_open', wallMesh);
        if (wallMat) cache?.shaderPool.release('column', wallMat);
      },
    });
  }

  public endZone(zoneId: number): void {
    if (this.activeCones.has(zoneId)) {
      this.endCone(zoneId);
      return;
    }
    const zone = this.activeZones.get(zoneId);
    if (!zone) return;
    zone.release();
    this.activeZones.delete(zoneId);
  }

  public updateTether(options: {
    casterId: number;
    origin: { x: number; yVisual: number; z: number };
    targetPos: { x: number; yVisual: number; z: number };
    active: boolean;
    entities?: ReadonlyMap<number, EntityRenderState>;
  }): void {
    const { casterId, origin, targetPos, active, entities } = options;
    if (!active) {
      this.removeTether(casterId);
      return;
    }

    const start = resolveSocketOrPosToRef(
      entities?.get(casterId),
      'grasp_origin',
      origin,
      this.scratchTetherStart
    );
    const end = this.scratchTetherEnd.set(targetPos.x, targetPos.yVisual + 0.85, targetPos.z);

    let tether = this.activeTethers.get(casterId);
    if (!tether) {
      const cache = this.assetCache;
      const mat = cache
        ? cache.getFrozenSolidMaterial(new Color3(1.0, 0.24, 0.06))
        : createSolidFallbackMaterial(
            this.scene,
            `tether_mat_${casterId}_${this.nextId()}`,
            new Color3(1.0, 0.24, 0.06),
            0.92
          );
      const beam = cache
        ? cache.meshPool.acquire('unit_cylinder_solid', {
            name: `tether_beam_${casterId}`,
            renderingGroupId: 1,
          })
        : MeshBuilder.CreateCylinder(
            `tether_beam_${casterId}`,
            { diameter: 1, height: 1, tessellation: 12 },
            this.scene
          );
      beam.material = mat;
      beam.isPickable = false;
      beam.visibility = 0.92;
      tether = {
        casterId,
        beam,
        origin: start.clone(),
        target: end.clone(),
        ttl: 0.22,
        release: () => {
          if (cache) {
            cache.meshPool.release('unit_cylinder_solid', beam);
          } else {
            beam.dispose();
            mat.dispose(true, false);
          }
        },
      };
      this.activeTethers.set(casterId, tether);
    } else {
      tether.origin.copyFrom(start);
      tether.target.copyFrom(end);
      tether.ttl = 0.22;
    }

    this.scratchTetherMid.set(
      (start.x + end.x) * 0.5,
      (start.y + end.y) * 0.5,
      (start.z + end.z) * 0.5
    );
    const dist = Math.max(0.1, Vector3.Distance(start, end));
    tether.beam.position.copyFrom(this.scratchTetherMid);
    tether.beam.scaling.set(0.56, dist, 0.56);
    tether.beam.lookAt(end);
    tether.beam.rotate(Vector3.Right(), Math.PI / 2);
  }

  public spawnRadialBurst(options: {
    position: { x: number; yVisual: number; z: number };
    radius: number;
    coreColor: Color3;
    edgeColor: Color3;
    durationSec: number;
    sparkCount: number;
  }): void {
    const id = this.nextId();
    const cache = this.assetCache;
    const { position, radius, coreColor, edgeColor, durationSec, sparkCount } = options;
    const mat = this.createMaskOrFallback(
      `burst_ring_mat_${id}`,
      'vfx_shockwave_ring_soft',
      edgeColor,
      0.55
    );

    const baseDiameter = Math.max(1.0, radius * 2);
    const ring = this.acquireGround(`burst_ring_${id}`, baseDiameter * 0.25, 1);
    ring.position.set(position.x, position.yVisual + 0.08, position.z);
    ring.material = mat;
    ring.visibility = 0.9;

    this.timedEffects.push({
      node: ring,
      dispose: () => {
        this.releaseGround(ring);
        if (!cache) mat.dispose(true, false);
      },
      elapsed: 0,
      duration: durationSec,
      baseScale: baseDiameter * 0.25,
      maxScaleMult: 4.2,
      baseAlpha: 0.9,
    });

    if (this.effectsEnabled && this.particlePool) {
      this.particlePool.spawnRadialBurst({
        textureId: 'vfx_particle_spark_shard',
        position: new Vector3(position.x, position.yVisual + 0.4, position.z),
        count: sparkCount,
        colorCore: coreColor,
        colorEdge: edgeColor,
        minSize: 0.22,
        maxSize: 0.52,
        minSpeed: 2.5,
        maxSpeed: Math.max(5.5, radius * 1.4),
        minLifeSec: 0.22,
        maxLifeSec: durationSec,
        emitRadius: Math.max(0.4, radius * 0.25),
        directionUpBias: 0.85,
      });
    }
  }

  public updateCasterPosition(entityId: number, groundPos: Vector3, yawRad?: number): void {
    for (const zone of this.activeZones.values()) {
      if (zone.followCaster && zone.casterId === entityId) {
        zone.ringMesh.position.set(groundPos.x, groundPos.y + 0.07, groundPos.z);
        zone.swirlMesh?.position.set(groundPos.x, groundPos.y + 0.09, groundPos.z);
        if (zone.wallMesh) {
          const wallHeight = zone.isQuagmire ? 2.1 : 1.75;
          zone.wallMesh.position.set(groundPos.x, groundPos.y + wallHeight * 0.5, groundPos.z);
        }
        zone.propNode?.position.set(groundPos.x, groundPos.y + 0.1, groundPos.z);
      }
    }
    for (const cone of this.activeCones.values()) {
      if (cone.followCaster && cone.casterId === entityId) {
        cone.root.position.set(groundPos.x, groundPos.y + 0.65, groundPos.z);
        if (yawRad !== undefined) {
          cone.root.rotation.y = yawRad;
        }
      }
    }
  }

  public update(dt: number): void {
    for (let i = this.timedEffects.length - 1; i >= 0; i--) {
      const fx = this.timedEffects[i]!;
      fx.elapsed += dt;
      const t = Math.min(1, fx.elapsed / fx.duration);
      const scale = fx.baseScale * (1 + (fx.maxScaleMult - 1) * t);
      fx.node.scaling.set(scale, fx.node.scaling.y === 1 ? 1 : scale, scale);
      if (fx.node instanceof Mesh && fx.baseAlpha !== undefined) {
        fx.node.visibility = fx.baseAlpha * (1 - t);
      }
      if (t >= 1) {
        fx.dispose();
        this.timedEffects.splice(i, 1);
      }
    }

    for (const [coneId, cone] of this.activeCones.entries()) {
      cone.elapsed += dt;
      cone.shaderMat?.setFloat('uTime', cone.elapsed);
      cone.particleCooldownSec -= dt;
      if (cone.particleCooldownSec <= 0) {
        cone.particleCooldownSec = 0.04;
        this.emitConeSparkles(cone, 3);
      }
      if (cone.elapsed >= cone.duration) {
        this.endCone(coneId);
      }
    }

    for (const [zoneId, zone] of this.activeZones.entries()) {
      zone.elapsed += dt;
      zone.ringMesh.rotation.y += dt * 0.9;
      zone.swirlMat?.setFloat('uTime', zone.elapsed);
      zone.wallMat?.setFloat('uTime', zone.elapsed);
      if (zone.propNode) {
        zone.propNode.rotation.y += dt * 0.55;
      }
      if (this.effectsEnabled && this.particlePool) {
        zone.moteCooldownSec -= dt;
        if (zone.moteCooldownSec <= 0) {
          zone.moteCooldownSec = zone.isQuagmire ? 0.06 : 0.09;
          this.particlePool.emitMotes({
            textureId: 'vfx_particle_flame_ember',
            position: zone.ringMesh.position,
            count: zone.isQuagmire ? 3 : 2,
            colorCore: IGNATIUS_CRIMSON_FLAME_PALETTE.core,
            colorEdge: IGNATIUS_CRIMSON_FLAME_PALETTE.mid,
            minSize: 0.24,
            maxSize: 0.56,
            minSpeed: 1.4,
            maxSpeed: 3.0,
            minLifeSec: 0.28,
            maxLifeSec: 0.56,
            emitRadius: zone.radius * 0.85,
            gravityY: 1.5,
            directionUpBias: 1.2,
          });
        }
      }
      if (zone.elapsed >= zone.duration) {
        this.endZone(zoneId);
      }
    }

    for (const [casterId, tether] of this.activeTethers.entries()) {
      tether.ttl -= dt;
      if (tether.ttl <= 0) {
        this.removeTether(casterId);
      }
    }
  }

  public removeEntity(entityId: number): void {
    this.removeTether(entityId);
    for (const [coneId, cone] of this.activeCones.entries()) {
      if (cone.casterId === entityId) {
        this.endCone(coneId);
      }
    }
    for (const [zoneId, zone] of this.activeZones.entries()) {
      if (zone.casterId === entityId) {
        this.endZone(zoneId);
      }
    }
  }

  private removeTether(casterId: number): void {
    const tether = this.activeTethers.get(casterId);
    if (!tether) return;
    tether.release();
    this.activeTethers.delete(casterId);
  }

  public dispose(): void {
    for (const fx of this.timedEffects) fx.dispose();
    this.timedEffects.length = 0;
    for (const coneId of Array.from(this.activeCones.keys())) this.endCone(coneId);
    for (const zoneId of Array.from(this.activeZones.keys())) this.endZone(zoneId);
    for (const casterId of Array.from(this.activeTethers.keys())) this.removeTether(casterId);
  }
}
