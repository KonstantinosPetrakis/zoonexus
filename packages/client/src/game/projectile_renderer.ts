import {
  Color3,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { computeYawFromDelta } from './animation/dash_jump_arc';
import { EntityRenderState } from './entity_types';
import { ProjectileModelSpec, resolveProjectileModelSpec } from './vfx/projectile_model_registry';
import { VfxAssetCache } from './vfx/vfx_asset_cache';
import { VfxParticlePool } from './vfx/vfx_particle_pool';
import { PROJECTILE_IMPACT_PRESETS, PROJECTILE_TRAIL_PRESETS } from './vfx/vfx_presets';
import { VfxRibbonTrail } from './vfx/vfx_ribbon_trail';

interface ProjectileVisual {
  node: TransformNode;
  targetPos: Vector3;
  targetEntityId?: number;
  spec: ProjectileModelSpec | null;
  setEmpowered?: (empowered: boolean) => void;
  disposeModel: () => void;
  trail: VfxRibbonTrail | null;
  ageSec: number;
}

interface CompletingProjectileVisual {
  node: TransformNode;
  startPos: Vector3;
  endPos: Vector3;
  targetEntityId?: number;
  spec: ProjectileModelSpec | null;
  disposeModel: () => void;
  trail: VfxRibbonTrail | null;
  elapsed: number;
  durationSec: number;
}

export interface EphemeralProjectileFlightEvent {
  id: number;
  startPos: { x: number; yVisual: number; z: number };
  endPos: { x: number; yVisual: number; z: number };
  speed: number;
  spellId?: string;
  sourceEntityId?: number;
  sourceChampionId?: string;
  minionType?: 'melee' | 'ranged' | 'siege';
  monsterType?: string;
  isEmpowered?: boolean;
  team?: 'blue' | 'red' | 'neutral';
}

export interface ProjectileUpdateOptions {
  spellId?: string;
  sourceEntityId?: number;
  sourceChampionId?: string;
  minionType?: 'melee' | 'ranged' | 'siege';
  monsterType?: string;
  isEmpowered?: boolean;
  targetEntityId?: number;
  direction?: { x: number; z: number };
  entities?: ReadonlyMap<number, EntityRenderState>;
}

const DEFAULT_LERP_SPEED = 60;
const HIT_BURST_DISTANCE_THRESHOLD_METERS = 3.2;
const MIN_VISIBLE_FLIGHT_SEC = 0.11;
const MAX_COMPLETING_FLIGHT_SEC = 0.18;

export class ProjectileRenderer {
  private readonly projectiles = new Map<number, ProjectileVisual>();
  private completingProjectiles: CompletingProjectileVisual[] = [];
  private fadingTrails: VfxRibbonTrail[] = [];
  private readonly blueMat: StandardMaterial;
  private readonly redMat: StandardMaterial;
  private readonly purpleMat: StandardMaterial;
  private readonly ghostMat: StandardMaterial;
  private readonly fallbackSpherePool: Mesh[] = [];
  private readonly scratchHitPos = new Vector3();
  private effectsEnabled = true;

  constructor(
    private readonly scene: Scene,
    private readonly assetCache?: VfxAssetCache,
    private readonly particlePool?: VfxParticlePool
  ) {
    this.blueMat = new StandardMaterial('proj_blue_mat', scene);
    this.blueMat.diffuseColor = new Color3(0.3, 0.8, 1.0);
    this.blueMat.emissiveColor = new Color3(0.2, 0.7, 1.0);
    this.blueMat.disableLighting = true;
    this.blueMat.backFaceCulling = false;

    this.redMat = new StandardMaterial('proj_red_mat', scene);
    this.redMat.diffuseColor = new Color3(1.0, 0.3, 0.1);
    this.redMat.emissiveColor = new Color3(0.9, 0.2, 0.05);
    this.redMat.disableLighting = true;
    this.redMat.backFaceCulling = false;

    this.purpleMat = new StandardMaterial('proj_purple_mat', scene);
    this.purpleMat.diffuseColor = new Color3(0.7, 0.2, 1.0);
    this.purpleMat.emissiveColor = new Color3(0.85, 0.35, 1.0);
    this.purpleMat.disableLighting = true;
    this.purpleMat.backFaceCulling = false;

    this.ghostMat = new StandardMaterial('proj_spooky_ghost_mat', scene);
    this.ghostMat.diffuseColor = new Color3(0.45, 0.9, 1.0);
    this.ghostMat.emissiveColor = new Color3(0.25, 0.8, 1.0);
    this.ghostMat.alpha = 0.78;
    this.ghostMat.disableLighting = true;
    this.ghostMat.backFaceCulling = false;
  }

  public freezeMaterials(): void {
    for (const mat of [this.blueMat, this.redMat, this.purpleMat, this.ghostMat]) {
      if (!mat.isFrozen) {
        mat.freeze();
      }
    }
  }

  public setEffectsEnabled(enabled: boolean): void {
    this.effectsEnabled = enabled;
    if (!enabled) {
      for (const proj of this.projectiles.values()) {
        if (proj.trail) {
          proj.trail.dispose();
          proj.trail = null;
        }
      }
      for (const trail of this.fadingTrails) {
        trail.dispose();
      }
      this.fadingTrails = [];
    }
  }

  public updateProjectile(
    id: number,
    currentPos: { x: number; y: number; z: number },
    team?: 'blue' | 'red' | 'neutral',
    options?: string | ProjectileUpdateOptions
  ): void {
    const opts: ProjectileUpdateOptions =
      typeof options === 'string' ? { spellId: options } : (options ?? {});
    let proj = this.projectiles.get(id);

    if (!proj) {
      proj = this.spawnProjectileVisual(id, currentPos, team, opts);
      this.projectiles.set(id, proj);
      return;
    }

    proj.targetPos.set(currentPos.x, currentPos.y, currentPos.z);
    if (opts.targetEntityId !== undefined) {
      proj.targetEntityId = opts.targetEntityId;
    }
    if (proj.setEmpowered && opts.isEmpowered !== undefined) {
      proj.setEmpowered(opts.isEmpowered);
    }
  }

  private spawnProjectileVisual(
    id: number,
    currentPos: { x: number; y: number; z: number },
    team: 'blue' | 'red' | 'neutral' | undefined,
    opts: ProjectileUpdateOptions
  ): ProjectileVisual {
    const spec = resolveProjectileModelSpec({
      spellId: opts.spellId,
      sourceChampionId: opts.sourceChampionId,
      minionType: opts.minionType,
      monsterType: opts.monsterType,
      isEmpowered: opts.isEmpowered,
    });
    const spawnPos = new Vector3(currentPos.x, currentPos.y, currentPos.z);
    if (opts.sourceEntityId !== undefined && opts.entities) {
      const srcEnt = opts.entities.get(opts.sourceEntityId);
      if (srcEnt && !srcEnt.isFogged) {
        const socket =
          opts.spellId === 'ignatius_e' && srcEnt.socketNodes?.grasp_origin
            ? srcEnt.socketNodes.grasp_origin
            : srcEnt.muzzleNode;
        if (socket) {
          socket.computeWorldMatrix(true);
          spawnPos.copyFrom(socket.getAbsolutePosition());
        }
      }
    }

    let node: TransformNode;
    let setEmpowered: ((empowered: boolean) => void) | undefined;
    let disposeModel: () => void;

    if (spec && this.assetCache?.hasProjectileLoaded(spec.glbPath)) {
      const inst = this.assetCache.instantiateProjectile(
        spec,
        `proj_${id}`,
        Boolean(opts.isEmpowered),
        team
      );
      if (inst) {
        node = inst.rootNode;
        setEmpowered = inst.setEmpowered;
        disposeModel = inst.dispose;
      } else {
        const fallback = this.acquireFallbackSphere(id, team, opts.spellId);
        node = fallback.mesh;
        disposeModel = fallback.release;
      }
    } else {
      const fallback = this.acquireFallbackSphere(id, team, opts.spellId);
      node = fallback.mesh;
      disposeModel = fallback.release;
    }

    node.position.copyFrom(spawnPos);
    if (opts.direction) {
      const dirYaw = computeYawFromDelta(opts.direction.x, opts.direction.z);
      if (dirYaw !== undefined) {
        node.rotation.y = dirYaw;
      }
    } else if (opts.targetEntityId !== undefined && opts.entities) {
      const tgt = opts.entities.get(opts.targetEntityId);
      if (tgt) {
        const yaw = computeYawFromDelta(
          tgt.mesh.position.x - spawnPos.x,
          tgt.mesh.position.z - spawnPos.z
        );
        if (yaw !== undefined) {
          node.rotation.y = yaw;
        }
      }
    }

    let trail: VfxRibbonTrail | null = null;
    const trailPresetId =
      spec?.trailPresetId ??
      (opts.spellId && PROJECTILE_TRAIL_PRESETS[opts.spellId] ? opts.spellId : undefined);
    if (this.effectsEnabled && trailPresetId && this.assetCache) {
      const trailPreset = PROJECTILE_TRAIL_PRESETS[trailPresetId];
      if (trailPreset) {
        trail = VfxRibbonTrail.acquire(
          this.scene,
          this.assetCache,
          trailPreset,
          spawnPos,
          `proj_trail_${id}`
        );
      }
    }

    return {
      node,
      targetPos: new Vector3(currentPos.x, currentPos.y, currentPos.z),
      targetEntityId: opts.targetEntityId,
      spec,
      setEmpowered,
      disposeModel,
      trail,
      ageSec: 0,
    };
  }

  public spawnEphemeralFlight(
    evt: EphemeralProjectileFlightEvent,
    entities?: ReadonlyMap<number, EntityRenderState>
  ): void {
    const endPos = new Vector3(evt.endPos.x, evt.endPos.yVisual, evt.endPos.z);
    const visual = this.spawnProjectileVisual(
      evt.id,
      { x: evt.startPos.x, y: evt.startPos.yVisual, z: evt.startPos.z },
      evt.team,
      {
        spellId: evt.spellId,
        sourceEntityId: evt.sourceEntityId,
        sourceChampionId: evt.sourceChampionId,
        minionType: evt.minionType,
        monsterType: evt.monsterType,
        isEmpowered: evt.isEmpowered,
        direction: { x: endPos.x - evt.startPos.x, z: endPos.z - evt.startPos.z },
        entities,
      }
    );

    const startPos = visual.node.position.clone();
    const dx = endPos.x - startPos.x;
    const dz = endPos.z - startPos.z;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist < 0.75) {
      const dirX = horizDist > 1e-4 ? dx / horizDist : 0;
      const dirZ = horizDist > 1e-4 ? dz / horizDist : 1;
      startPos.x = endPos.x - dirX * 1.1;
      startPos.z = endPos.z - dirZ * 1.1;
      visual.node.position.copyFrom(startPos);
      const yaw = computeYawFromDelta(dirX, dirZ);
      if (yaw !== undefined) visual.node.rotation.y = yaw;
    }

    const dist = Vector3.Distance(startPos, endPos);
    const speed = Math.max(1, evt.speed || 20);
    const durationSec = Math.min(MAX_COMPLETING_FLIGHT_SEC, Math.max(MIN_VISIBLE_FLIGHT_SEC, dist / speed));

    this.completingProjectiles.push({
      node: visual.node,
      startPos,
      endPos,
      spec: visual.spec,
      disposeModel: visual.disposeModel,
      trail: visual.trail,
      elapsed: 0,
      durationSec,
    });
  }

  private acquireFallbackSphere(
    id: number,
    team?: 'blue' | 'red' | 'neutral',
    spellId?: string
  ): { mesh: Mesh; release: () => void } {
    const isRunaan = spellId === 'runaans_bolt';
    const isGhost = spellId === 'item_spooky_ghost';
    const isSpell = Boolean(spellId) && !isRunaan;
    const diameter = isRunaan ? 0.26 : isGhost ? 0.56 : isSpell ? 0.65 : 0.4;
    const mat = isGhost
      ? this.ghostMat
      : isSpell
        ? this.purpleMat
        : team === 'red'
          ? this.redMat
          : this.blueMat;

    if (this.assetCache) {
      const mesh = this.assetCache.meshPool.acquire('unit_sphere', {
        name: `proj_mesh_${id}`,
        renderingGroupId: 1,
      });
      mesh.material = mat;
      mesh.scaling.set(diameter, diameter, diameter);
      return {
        mesh,
        release: () => this.assetCache!.meshPool.release('unit_sphere', mesh),
      };
    }

    let mesh = this.fallbackSpherePool.pop();
    if (!mesh || mesh.isDisposed()) {
      mesh = MeshBuilder.CreateSphere(`proj_mesh_${id}`, { diameter: 1, segments: 12 }, this.scene);
      mesh.isPickable = false;
      mesh.receiveShadows = false;
      mesh.alwaysSelectAsActiveMesh = true;
    } else {
      mesh.name = `proj_mesh_${id}`;
      mesh.setEnabled(true);
    }
    mesh.parent = null;
    mesh.rotationQuaternion = null;
    mesh.rotation.set(0, 0, 0);
    mesh.scaling.set(diameter, diameter, diameter);
    mesh.material = mat;

    const meshRef = mesh;
    return {
      mesh: meshRef,
      release: () => {
        if (this.scene.isDisposed || meshRef.isDisposed()) return;
        meshRef.parent = null;
        meshRef.name = '__vfx_pool_proj_sphere';
        meshRef.setEnabled(false);
        if (this.fallbackSpherePool.length < 16) {
          this.fallbackSpherePool.push(meshRef);
        } else {
          meshRef.dispose(false, false);
        }
      },
    };
  }

  public removeProjectile(id: number): void {
    const proj = this.projectiles.get(id);
    if (!proj) return;
    if (proj.trail) {
      proj.trail.startFadeOut();
      this.fadingTrails.push(proj.trail);
    }
    proj.disposeModel();
    this.projectiles.delete(id);
  }

  public update(dt: number): void {
    const lerpSpeed = Math.min(1, dt * DEFAULT_LERP_SPEED);
    for (const proj of this.projectiles.values()) {
      proj.ageSec += dt;
      const dx = proj.targetPos.x - proj.node.position.x;
      const dy = proj.targetPos.y - proj.node.position.y;
      const dz = proj.targetPos.z - proj.node.position.z;

      const yaw = computeYawFromDelta(dx, dz);
      if (yaw !== undefined) {
        proj.node.rotation.y = yaw;
      }

      proj.node.position.x += dx * lerpSpeed;
      proj.node.position.y += dy * lerpSpeed;
      proj.node.position.z += dz * lerpSpeed;

      proj.trail?.addPoint(proj.node.position);
    }

    if (this.completingProjectiles.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.completingProjectiles.length; i++) {
        const comp = this.completingProjectiles[i]!;
        comp.elapsed += dt;
        const t = Math.min(1, comp.elapsed / comp.durationSec);
        Vector3.LerpToRef(comp.startPos, comp.endPos, t, comp.node.position);
        const yaw = computeYawFromDelta(
          comp.endPos.x - comp.startPos.x,
          comp.endPos.z - comp.startPos.z
        );
        if (yaw !== undefined) {
          comp.node.rotation.y = yaw;
        }
        comp.trail?.addPoint(comp.node.position);

        if (t >= 1) {
          this.trySpawnImpactBurst(
            { node: comp.node, spec: comp.spec, targetEntityId: comp.targetEntityId },
            undefined
          );
          if (comp.trail) {
            comp.trail.startFadeOut();
            this.fadingTrails.push(comp.trail);
          }
          comp.disposeModel();
        } else {
          this.completingProjectiles[writeIdx++] = comp;
        }
      }
      this.completingProjectiles.length = writeIdx;
    }

    if (this.fadingTrails.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.fadingTrails.length; i++) {
        const trail = this.fadingTrails[i]!;
        if (trail.stepFade(dt)) {
          this.fadingTrails[writeIdx++] = trail;
        } else {
          trail.dispose();
        }
      }
      this.fadingTrails.length = writeIdx;
    }
  }

  public syncActiveProjectiles(
    activeIds: Set<number>,
    entities?: ReadonlyMap<number, EntityRenderState>
  ): void {
    for (const [id, proj] of this.projectiles.entries()) {
      if (activeIds.has(id)) continue;

      const remainingDist = Vector3.Distance(proj.node.position, proj.targetPos);
      if (remainingDist > 0.3 || proj.ageSec < 0.08) {
        const startPos = proj.node.position.clone();
        const endPos = proj.targetPos.clone();
        const durationSec = Math.max(0.08, Math.min(0.14, remainingDist / 25));
        this.completingProjectiles.push({
          node: proj.node,
          startPos,
          endPos,
          targetEntityId: proj.targetEntityId,
          spec: proj.spec,
          disposeModel: proj.disposeModel,
          trail: proj.trail,
          elapsed: 0,
          durationSec,
        });
        this.projectiles.delete(id);
        continue;
      }

      this.trySpawnImpactBurst(proj, entities);
      if (proj.trail) {
        proj.trail.startFadeOut();
        this.fadingTrails.push(proj.trail);
      }
      proj.disposeModel();
      this.projectiles.delete(id);
    }
  }

  private trySpawnImpactBurst(
    proj: Pick<ProjectileVisual, 'node' | 'spec' | 'targetEntityId'>,
    entities?: ReadonlyMap<number, EntityRenderState>
  ): void {
    if (!this.effectsEnabled || !this.particlePool || !proj.spec?.impactPresetId) return;
    const preset = PROJECTILE_IMPACT_PRESETS[proj.spec.impactPresetId];
    if (!preset) return;

    const targetEnt = proj.targetEntityId !== undefined ? entities?.get(proj.targetEntityId) : undefined;
    const hitPos = targetEnt
      ? this.scratchHitPos.set(targetEnt.mesh.position.x, proj.node.position.y, targetEnt.mesh.position.z)
      : proj.node.position;
    if (Vector3.Distance(proj.node.position, hitPos) > HIT_BURST_DISTANCE_THRESHOLD_METERS) {
      return;
    }

    this.particlePool.spawnRadialBurst({
      position: hitPos,
      textureId: 'vfx_particle_spark_shard',
      count: preset.sparkCount,
      colorCore: preset.colorCore,
      colorEdge: preset.colorEdge,
      minSize: preset.sparkMinSize,
      maxSize: preset.sparkMaxSize,
      minSpeed: 3.5,
      maxSpeed: 8.5,
      minLifeSec: preset.durationSec * 0.65,
      maxLifeSec: preset.durationSec,
      emitRadius: 0.15,
      gravityY: -1.5,
    });
  }

  public dispose(): void {
    for (const proj of this.projectiles.values()) {
      proj.trail?.dispose();
      proj.disposeModel();
    }
    this.projectiles.clear();
    for (const comp of this.completingProjectiles) {
      comp.trail?.dispose();
      comp.disposeModel();
    }
    this.completingProjectiles = [];
    for (const trail of this.fadingTrails) {
      trail.dispose();
    }
    this.fadingTrails = [];
    for (const mesh of this.fallbackSpherePool) {
      mesh.dispose(false, false);
    }
    this.fallbackSpherePool.length = 0;
    this.blueMat.dispose();
    this.redMat.dispose();
    this.purpleMat.dispose();
    this.ghostMat.dispose();
  }
}
