import { AbstractMesh, Camera, Ray, Scene } from '@babylonjs/core';
import {
  clampToMapBounds,
  distance2D,
  getEntityWorldMetrics,
  MapDefinition,
  Vector2D,
} from '@zoonexus/shared';
import { hasSmiteChampionUpgrade, isValidUnitTargetForMode, PendingCastSpec } from './cast_targeting_helpers';
import { EntityRenderState, resolveEntitySubType } from './entity_types';
import type { GroundPoint, InputControllerDeps } from './input_controller';

function isGroundColliderMesh(mesh: AbstractMesh): boolean {
  const name = mesh.name;
  return (
    name === 'map_ground_texture' ||
    name.startsWith('platform_') ||
    name.startsWith('ramp_')
  );
}

export class TargetingPicker {
  private groundColliders: AbstractMesh[] | null = null;
  private readonly pickRay = Ray.Zero();

  constructor(private readonly deps: InputControllerDeps) {}

  private getGroundColliders(scene: Scene): AbstractMesh[] {
    if (this.groundColliders) return this.groundColliders;
    const found: AbstractMesh[] = [];
    for (let i = 0; i < scene.meshes.length; i++) {
      const mesh = scene.meshes[i]!;
      if (mesh.isPickable && !mesh.isDisposed() && isGroundColliderMesh(mesh)) {
        found.push(mesh);
      }
    }
    this.groundColliders = found;
    return found;
  }

  public pickGroundPosition(): GroundPoint | null {
    const { scene, camera, entities, mapData, state, heroYOffset } = this.deps;
    const colliders = this.getGroundColliders(scene);
    if (colliders.length > 0 && typeof scene.createPickingRayToRef === 'function') {
      scene.createPickingRayToRef(scene.pointerX, scene.pointerY, null, this.pickRay, camera);
      let bestDist = Infinity;
      let hitX = 0;
      let hitY = 0;
      let hitZ = 0;
      for (let i = 0; i < colliders.length; i++) {
        const mesh = colliders[i]!;
        if (!mesh.isPickable || mesh.isDisposed()) continue;
        const info = this.pickRay.intersectsMesh(mesh, false);
        if (info.hit && info.pickedPoint && info.distance < bestDist) {
          bestDist = info.distance;
          hitX = info.pickedPoint.x;
          hitY = info.pickedPoint.y;
          hitZ = info.pickedPoint.z;
        }
      }
      if (bestDist < Infinity) {
        return { x: hitX, y: hitY, z: hitZ };
      }
      return this.raycastGroundPlane(scene, camera, entities, mapData, state.localEntityId, heroYOffset);
    }

    const pickResult = scene.pick(
      scene.pointerX,
      scene.pointerY,
      (mesh) =>
        mesh.isPickable &&
        !mesh.metadata?.isShop &&
        !mesh.metadata?.isCombatTarget &&
        !mesh.metadata?.entityId &&
        !mesh.name.startsWith('hb_') &&
        !mesh.name.startsWith('champion_') &&
        !mesh.name.startsWith('entity_') &&
        !mesh.name.startsWith('minion_') &&
        !mesh.name.startsWith('monster_') &&
        !mesh.name.startsWith('altar_') &&
        !mesh.name.startsWith('relic_')
    );

    if (pickResult.hit && pickResult.pickedPoint) {
      return {
        x: pickResult.pickedPoint.x,
        y: pickResult.pickedPoint.y,
        z: pickResult.pickedPoint.z,
      };
    }

    return this.raycastGroundPlane(scene, camera, entities, mapData, state.localEntityId, heroYOffset);
  }

  private raycastGroundPlane(
    scene: Scene,
    camera: Camera,
    entities: Map<number, EntityRenderState>,
    mapData: MapDefinition,
    localEntityId: number | null,
    heroYOffset: number
  ): GroundPoint | null {
    const ray = scene.createPickingRay(scene.pointerX, scene.pointerY, null, camera);
    if (ray.direction.y === 0) return null;

    const localMesh = localEntityId !== null ? entities.get(localEntityId)?.mesh : null;
    const groundY = localMesh ? localMesh.position.y - heroYOffset : 0;
    const t = (groundY - ray.origin.y) / ray.direction.y;
    if (!Number.isFinite(t) || t <= 0 || t >= 500) return null;

    const rawPt: Vector2D = {
      x: ray.origin.x + t * ray.direction.x,
      z: ray.origin.z + t * ray.direction.z,
    };
    const bounded = clampToMapBounds(rawPt, mapData, 0.5);
    return { x: bounded.x, y: groundY, z: bounded.z };
  }

  public isEnemyAttackTarget(target: EntityRenderState): boolean {
    return (
      target.entityType !== 'altar' &&
      target.entityType !== 'relic' &&
      target.entityType !== 'projectile' &&
      target.entityType !== 'trap' &&
      target.entityType !== 'pickup' &&
      !target.untargetable &&
      !target.isFogged &&
      target.team !== this.deps.localTeam &&
      !target.isDead &&
      (target.isActive === undefined || target.isActive === true)
    );
  }

  public getEntityMetrics(target: EntityRenderState) {
    const category = target.entityType ?? 'champion';
    return {
      category,
      metrics: getEntityWorldMetrics(category, resolveEntitySubType(target)),
    };
  }

  public getForgivingPickRadius(target: EntityRenderState): number {
    const { category, metrics } = this.getEntityMetrics(target);
    if (category === 'objective') return Math.max(metrics.hitboxRadius * 1.15, 2.2);
    if (category === 'monster') return Math.max(metrics.visualRadius * 1.3, metrics.hitboxRadius * 1.5, 1.35);
    if (category === 'minion') return Math.max(metrics.visualRadius * 1.5, metrics.hitboxRadius * 1.6, 0.95);
    return Math.max(metrics.hitboxRadius * 1.25, metrics.visualRadius * 1.35, 1.2);
  }

  public getAttackReticleGroundPosition(target: EntityRenderState): GroundPoint {
    const { metrics } = this.getEntityMetrics(target);
    const pos = target.entityType === 'objective' ? target.targetPos : target.mesh.position;
    const floorOffset = target.monsterType === 'vilemaw' ? 0.12 : 0;
    return {
      x: pos.x,
      y: pos.y - metrics.visualHeight / 2 + floorOffset,
      z: pos.z,
    };
  }

  public pickBestCombatEntity(
    isEligible: (target: EntityRenderState) => boolean
  ): EntityRenderState | null {
    const { scene, camera, entities } = this.deps;
    const ray = scene.createPickingRay(scene.pointerX, scene.pointerY, null, camera);
    const ox = ray.origin.x;
    const oy = ray.origin.y;
    const oz = ray.origin.z;
    const dx = ray.direction.x;
    const dy = ray.direction.y;
    const dz = ray.direction.z;
    const dirLenSq = dx * dx + dy * dy + dz * dz;
    if (dirLenSq <= 1e-8) return null;
    const invDirLenSq = 1 / dirLenSq;

    let bestTarget: EntityRenderState | null = null;
    let bestNormScore = 1;
    for (const candidate of entities.values()) {
      if (!isEligible(candidate)) continue;
      const pos = candidate.entityType === 'objective' ? candidate.targetPos : candidate.mesh.position;
      const { category, metrics } = this.getEntityMetrics(candidate);
      const halfH = Math.max(0.5, metrics.visualHeight * 0.5);
      // Closest point along ray to vertical segment [pos.y - halfH, pos.y + halfH]
      const vx = pos.x - ox;
      const vz = pos.z - oz;
      const tBase = (vx * dx + (pos.y - oy) * dy + vz * dz) * invDirLenSq;
      if (tBase <= 0) continue;
      const rayY = oy + dy * tBase;
      const clampedY = Math.max(pos.y - halfH, Math.min(pos.y + halfH, rayY));
      const vy = clampedY - oy;
      const t = (vx * dx + vy * dy + vz * dz) * invDirLenSq;
      if (t <= 0) continue;
      const px = vx - dx * t;
      const py = vy - dy * t;
      const pz = vz - dz * t;
      const radius =
        category === 'objective'
          ? Math.max(metrics.hitboxRadius * 1.15, 2.2)
          : category === 'monster'
            ? Math.max(metrics.visualRadius * 1.3, metrics.hitboxRadius * 1.5, 1.35)
            : category === 'minion'
              ? Math.max(metrics.visualRadius * 1.5, metrics.hitboxRadius * 1.6, 0.95)
              : Math.max(metrics.hitboxRadius * 1.25, metrics.visualRadius * 1.35, 1.2);
      const distSq = px * px + py * py + pz * pz;
      if (distSq > radius * radius) continue;
      const normScore = Math.sqrt(distSq) / radius;
      if (normScore < bestNormScore) {
        bestNormScore = normScore;
        bestTarget = candidate;
      }
    }

    return bestTarget;
  }

  public pickCombatTarget(): EntityRenderState | null {
    return this.pickBestCombatEntity((target) => this.isEnemyAttackTarget(target));
  }

  public pickCastUnitTarget(spec: PendingCastSpec): EntityRenderState | null {
    const { localTeam, state } = this.deps;
    const opts = {
      canHitStructures: spec.canHitStructures,
      canSmiteChampions: hasSmiteChampionUpgrade(state.localInventory),
    };
    return this.pickBestCombatEntity(
      (target) => !target.isFogged && isValidUnitTargetForMode(target, spec.targetMode, localTeam, opts)
    );
  }

  public isPointerOnAlliedShop(): boolean {
    const { scene, camera, localTeam, mapData } = this.deps;
    const shopLm = mapData.landmarks.find((lm) => lm.id === `${localTeam}_shop`);
    if (shopLm) {
      const ray = scene.createPickingRay(scene.pointerX, scene.pointerY, null, camera);
      if (Math.abs(ray.direction.y) > 1e-4) {
        const t = (shopLm.height - ray.origin.y) / ray.direction.y;
        if (t > 0 && t < 500) {
          const hx = ray.origin.x + t * ray.direction.x;
          const hz = ray.origin.z + t * ray.direction.z;
          const dx = hx - shopLm.position.x;
          const dz = hz - shopLm.position.z;
          const pad = shopLm.radius + 4.5;
          if (dx * dx + dz * dz > pad * pad) return false;
          if (dx * dx + dz * dz <= shopLm.radius * shopLm.radius) return true;
        }
      }
    }

    const pickResult = scene.pick(
      scene.pointerX,
      scene.pointerY,
      (mesh) => mesh.metadata?.isShop === true && mesh.isPickable
    );
    if (pickResult.hit && pickResult.pickedMesh?.metadata?.shopTeam === localTeam) return true;

    if (!shopLm) return false;
    const groundPt = this.pickGroundPosition();
    return Boolean(groundPt && distance2D(groundPt, shopLm.position) <= shopLm.radius);
  }
}
