import { AbstractMesh, Mesh, Scene, Vector3 } from '@babylonjs/core';
import {
  computeElevation,
  DamageType,
  EntityAnimationTrigger,
  getEntityWorldMetrics,
  HARVEST_VALLEY_MAP,
  SpellVisualEvent,
} from '@zoonexus/shared';
import { EntityAnimationController } from '@client/game/animation/entity_animation_controller';
import { UnitModelLoader } from '@client/game/animation/unit_model_loader';
import { resolveUnitModelSpec, UnitAnimState } from '@client/game/animation/unit_model_registry';
import { EntityMeshFactory } from '@client/game/entity_mesh_factory';
import { EntityRenderState } from '@client/game/entity_types';
import { FloatingTextRenderer } from '@client/game/floating_text_renderer';
import { HealthBarRenderer } from '@client/game/health_bar_renderer';
import { ProjectileRenderer } from '@client/game/projectile_renderer';
import { SlashEffectSystem } from '@client/game/slash_effect';
import { SpellVfxRenderer } from '@client/game/spell_vfx_renderer';

export interface SpawnActorOptions {
  id: number;
  entityType: 'champion' | 'minion' | 'monster';
  team: 'blue' | 'red' | 'neutral';
  x: number;
  z: number;
  yawRad: number;
  championId?: string;
  minionType?: 'melee' | 'ranged' | 'siege';
  monsterType?: string;
  level?: number;
  maxHealth: number;
  currentHealth?: number;
  maxMana?: number;
  currentMana?: number;
  displayName?: string;
  showHealthBar?: boolean;
}

export interface PromoActor extends EntityRenderState {
  visualHeight: number;
  level: number;
  health: { current: number; max: number };
  mana?: { current: number; max: number };
  displayName?: string;
  showHealthBar: boolean;
}

export interface ScriptedProjectile {
  id: number;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
  startSec: number;
  durationSec: number;
  arcHeight?: number;
  team: 'blue' | 'red' | 'neutral';
  spellId?: string;
  sourceEntityId?: number;
  sourceChampionId?: string;
  minionType?: 'melee' | 'ranged' | 'siege';
  monsterType?: string;
  targetEntityId?: number;
  isEmpowered?: boolean;
}

export interface EngineSubsystems {
  scene: Scene;
  unitModelLoader: UnitModelLoader;
  entityMeshFactory: EntityMeshFactory;
  animationController: EntityAnimationController;
  projectileRenderer: ProjectileRenderer;
  slashEffectSystem: SlashEffectSystem;
  spellVfxRenderer: SpellVfxRenderer;
  healthBarRenderer: HealthBarRenderer;
  floatingTextRenderer: FloatingTextRenderer;
  objectiveMeshes: Map<string, Mesh[]>;
  updateActorShadows?: (meshes: readonly AbstractMesh[], extraSigA?: number, extraSigB?: number) => void;
}

export class SceneActorRig {
  public readonly entities = new Map<number, PromoActor>();
  private readonly firedProjectiles = new Set<number>();
  private readonly impactedProjectiles = new Set<number>();
  private readonly activeProjectileIds = new Set<number>();

  constructor(private readonly sys: EngineSubsystems) {}

  public spawnActor(opts: SpawnActorOptions): PromoActor {
    const subType = opts.minionType ?? opts.monsterType;
    const metrics = getEntityWorldMetrics(opts.entityType, subType);
    const groundY = computeElevation(opts.x, opts.z, HARVEST_VALLEY_MAP);
    const centerY = groundY + metrics.visualHeight / 2;

    const meshRes = this.sys.entityMeshFactory.createMesh(
      {
        id: opts.id,
        entityType: opts.entityType,
        team: opts.team,
        championId: opts.championId,
        minionType: opts.minionType,
        monsterType: opts.monsterType,
        position: { x: opts.x, yVisual: groundY, z: opts.z },
        health: { current: opts.currentHealth ?? opts.maxHealth, max: opts.maxHealth },
      },
      this.sys.objectiveMeshes
    );

    meshRes.mesh.position.set(opts.x, centerY, opts.z);
    meshRes.mesh.rotation.y = opts.yawRad;

    const spec = resolveUnitModelSpec(opts.entityType, {
      championId: opts.championId,
      minionType: opts.minionType,
      monsterType: opts.monsterType,
    });
    if (meshRes.modelInstance && spec) {
      this.sys.animationController.registerEntity(opts.id, {
        clipsByName: meshRes.modelInstance.clipsByName,
        spec,
      });
    }

    const actor: PromoActor = {
      id: opts.id,
      mesh: meshRes.mesh,
      meshes: meshRes.meshes,
      team: opts.team,
      targetPos: { x: opts.x, y: groundY, z: opts.z },
      isLocal: false,
      entityType: opts.entityType,
      championId: opts.championId,
      minionType: opts.minionType,
      monsterType: opts.monsterType,
      muzzleNode: meshRes.modelInstance?.muzzleNode,
      socketNodes: meshRes.modelInstance?.socketNodes,
      wheelNodes: meshRes.modelInstance?.wheelNodes,
      disposeVisual: () => {
        this.sys.animationController.removeEntity(opts.id);
        this.sys.spellVfxRenderer.removeEntity(opts.id);
        this.sys.healthBarRenderer.removeBar(opts.id);
        if (meshRes.modelInstance) {
          meshRes.modelInstance.dispose();
        }
        meshRes.mesh.dispose(false, false);
      },
      visualHeight: metrics.visualHeight,
      level: opts.level ?? 11,
      health: { current: opts.currentHealth ?? opts.maxHealth, max: opts.maxHealth },
      mana:
        opts.maxMana !== undefined
          ? { current: opts.currentMana ?? opts.maxMana, max: opts.maxMana }
          : undefined,
      displayName: opts.displayName,
      showHealthBar: Boolean(opts.showHealthBar),
    };

    this.entities.set(opts.id, actor);
    this.syncShadowActors();
    return actor;
  }

  public setActorPose(
    entityId: number,
    x: number,
    z: number,
    yawRad: number,
    isMoving: boolean,
    speedRatio = 1
  ): void {
    const actor = this.entities.get(entityId);
    if (!actor) return;
    const groundY = computeElevation(x, z, HARVEST_VALLEY_MAP);
    actor.targetPos.x = x;
    actor.targetPos.y = groundY;
    actor.targetPos.z = z;
    actor.mesh.position.set(x, groundY + actor.visualHeight / 2, z);
    actor.mesh.rotation.y = yawRad;
    this.sys.animationController.setLocomotion(entityId, isMoving, speedRatio, true);
  }

  public setLocomotionOverride(entityId: number, state: UnitAnimState | undefined): void {
    this.sys.animationController.setLocomotionOverride(entityId, state);
  }

  public triggerAnimation(
    entityId: number,
    trigger: EntityAnimationTrigger,
    options?: { durationSec?: number; windupSec?: number }
  ): void {
    this.sys.animationController.trigger(entityId, trigger, options);
  }

  public setActorHealth(entityId: number, current: number, manaCurrent?: number): void {
    const actor = this.entities.get(entityId);
    if (!actor) return;
    actor.health.current = Math.max(0, Math.min(actor.health.max, current));
    if (actor.mana && manaCurrent !== undefined) {
      actor.mana.current = Math.max(0, Math.min(actor.mana.max, manaCurrent));
    }
  }

  public spawnSlash(attackerId: number, targetId: number, range = 2.0): void {
    const attacker = this.entities.get(attackerId);
    const target = this.entities.get(targetId);
    if (!attacker || !target) return;
    this.sys.slashEffectSystem.spawnSlash(
      { x: attacker.mesh.position.x, yVisual: attacker.targetPos.y, z: attacker.mesh.position.z },
      { x: target.mesh.position.x, yVisual: target.targetPos.y, z: target.mesh.position.z },
      attacker.team,
      range
    );
  }

  public spawnFloatingDamage(
    targetId: number,
    amount: number,
    damageType: DamageType,
    isCrit = false
  ): void {
    const target = this.entities.get(targetId);
    if (!target) return;
    const pos = new Vector3(target.mesh.position.x, target.targetPos.y + target.visualHeight * 0.75, target.mesh.position.z);
    this.sys.floatingTextRenderer.spawnDamage(pos, amount, damageType, isCrit);
  }

  public dispatchSpellVfx(evt: SpellVisualEvent, groundEntityId?: number): void {
    const groundActor = groundEntityId !== undefined ? this.entities.get(groundEntityId) : undefined;
    const groundVec = groundActor
      ? new Vector3(groundActor.mesh.position.x, groundActor.targetPos.y + 0.05, groundActor.mesh.position.z)
      : undefined;
    this.sys.spellVfxRenderer.handleEvent(evt, groundVec, this.entities);
  }

  public setDashTrail(entityId: number, active: boolean): void {
    const actor = this.entities.get(entityId);
    if (!actor) return;
    this.sys.spellVfxRenderer.updateDashTrail(
      entityId,
      new Vector3(actor.mesh.position.x, actor.targetPos.y + 0.85, actor.mesh.position.z),
      active
    );
  }

  public setCurseclawAura(entityId: number, active: boolean): void {
    const actor = this.entities.get(entityId);
    if (!actor) return;
    this.sys.spellVfxRenderer.updateCurseclawAuraForEntity(
      entityId,
      new Vector3(actor.mesh.position.x, actor.targetPos.y + 0.05, actor.mesh.position.z),
      active
    );
  }

  public stepProjectiles(projectiles: readonly ScriptedProjectile[], elapsedSec: number): void {
    this.activeProjectileIds.clear();
    for (const p of projectiles) {
      if (elapsedSec < p.startSec) continue;
      const endSec = p.startSec + p.durationSec;
      if (elapsedSec <= endSec) {
        const u = Math.max(0, Math.min(1, (elapsedSec - p.startSec) / Math.max(0.01, p.durationSec)));
        const x = p.startX + (p.endX - p.startX) * u;
        const z = p.startZ + (p.endZ - p.startZ) * u;
        const arc = p.arcHeight ? Math.sin(u * Math.PI) * p.arcHeight : 0;
        const y = p.startY + (p.endY - p.startY) * u + arc;

        if (!this.firedProjectiles.has(p.id)) {
          this.firedProjectiles.add(p.id);
        }
        this.activeProjectileIds.add(p.id);
        this.sys.projectileRenderer.updateProjectile(
          p.id,
          { x, y, z },
          p.team,
          {
            spellId: p.spellId,
            sourceEntityId: p.sourceEntityId,
            sourceChampionId: p.sourceChampionId,
            minionType: p.minionType,
            monsterType: p.monsterType,
            isEmpowered: p.isEmpowered,
            targetEntityId: p.targetEntityId,
            direction: { x: p.endX - p.startX, z: p.endZ - p.startZ },
            entities: this.entities,
          }
        );
      } else if (!this.impactedProjectiles.has(p.id)) {
        this.impactedProjectiles.add(p.id);
      }
    }
    this.sys.projectileRenderer.syncActiveProjectiles(this.activeProjectileIds, this.entities);
  }

  public flushRenderers(dtSec: number): void {
    for (const actor of this.entities.values()) {
      const groundY = actor.targetPos.y;
      const centerPos = new Vector3(actor.mesh.position.x, groundY + actor.visualHeight * 0.42, actor.mesh.position.z);
      const headPos = new Vector3(actor.mesh.position.x, groundY + actor.visualHeight * 0.84, actor.mesh.position.z);
      const groundPos = new Vector3(actor.mesh.position.x, groundY + 0.05, actor.mesh.position.z);

      this.sys.spellVfxRenderer.updateAttachedPositions(
        actor.id,
        headPos,
        centerPos,
        groundPos,
        actor.mesh.rotation.y
      );

      if (actor.showHealthBar && !actor.isDead) {
        this.sys.healthBarRenderer.updateBar({
          entityId: actor.id,
          position: new Vector3(actor.mesh.position.x, groundY + actor.visualHeight * 0.5, actor.mesh.position.z),
          health: actor.health,
          mana: actor.mana,
          level: actor.level,
          team: actor.team,
          entityType: actor.entityType,
          subType: actor.minionType ?? actor.monsterType,
          shield: actor.lastKnownShield,
          displayName: actor.displayName,
        });
      }
    }

    this.sys.animationController.step(dtSec, 1);
    this.sys.unitModelLoader.stepAndFlushVat(dtSec);
    this.sys.projectileRenderer.update(dtSec);
    this.sys.slashEffectSystem.update();
    this.sys.spellVfxRenderer.update(dtSec);
    this.sys.floatingTextRenderer.update(dtSec);

    if (this.sys.scene.activeCamera) {
      this.sys.healthBarRenderer.flush(this.sys.scene.activeCamera);
    }
  }

  public syncShadowActors(): void {
    if (!this.sys.updateActorShadows) return;
    const shadowMeshes: AbstractMesh[] = [...this.sys.unitModelLoader.getActiveVatShadowMeshes()];
    for (const actor of this.entities.values()) {
      if (actor.meshes && actor.meshes.length > 0) {
        for (const m of actor.meshes) shadowMeshes.push(m);
      } else {
        shadowMeshes.push(actor.mesh);
      }
    }
    this.sys.updateActorShadows(
      shadowMeshes,
      this.sys.unitModelLoader.getVatShadowSigCount(),
      this.sys.unitModelLoader.getVatShadowSigPosHash()
    );
  }

  public clear(): void {
    for (const pId of this.activeProjectileIds) {
      this.sys.projectileRenderer.removeProjectile(pId);
    }
    this.activeProjectileIds.clear();
    this.firedProjectiles.clear();
    this.impactedProjectiles.clear();

    for (const actor of Array.from(this.entities.values())) {
      actor.disposeVisual?.();
    }
    this.entities.clear();
    this.syncShadowActors();
  }
}
