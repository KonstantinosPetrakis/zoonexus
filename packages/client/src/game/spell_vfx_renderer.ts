import { Color3, Scene, Vector3 } from '@babylonjs/core';
import { SpellVisualEvent } from '@zoonexus/shared';
import { EntityRenderState } from './entity_types';
import { ChampionFxVfxManager } from './vfx/champion_fx_vfx_manager';
import { GroundAoEVfxManager } from './vfx/ground_aoe_vfx_manager';
import { SimpleBurstVfxManager } from './vfx/simple_burst_vfx_manager';
import { StatusAuraVfxManager } from './vfx/status_aura_vfx_manager';
import { VfxAssetCache } from './vfx/vfx_asset_cache';
import { VfxParticlePool } from './vfx/vfx_particle_pool';

export class SpellVfxRenderer {
  private nextVfxId = 1;
  private readonly groundAoE: GroundAoEVfxManager;
  private readonly simpleBurst: SimpleBurstVfxManager;
  private readonly statusAura: StatusAuraVfxManager;
  private readonly championFx: ChampionFxVfxManager;

  constructor(
    scene: Scene,
    assetCache?: VfxAssetCache,
    particlePool?: VfxParticlePool
  ) {
    const nextId = () => this.nextVfxId++;
    this.groundAoE = new GroundAoEVfxManager(scene, nextId, assetCache, particlePool);
    this.simpleBurst = new SimpleBurstVfxManager(
      scene,
      nextId,
      this.groundAoE,
      assetCache,
      particlePool
    );
    this.statusAura = new StatusAuraVfxManager(
      scene,
      nextId,
      (pos) => this.simpleBurst.spawnGhostFootstep(pos),
      (trail) => this.groundAoE.addFadingTrail(trail),
      assetCache,
      particlePool
    );
    this.championFx = new ChampionFxVfxManager(scene, nextId, assetCache, particlePool);
  }

  public setEffectsEnabled(enabled: boolean): void {
    this.statusAura.setEffectsEnabled(enabled);
    this.groundAoE.setEffectsEnabled(enabled);
    this.simpleBurst.setEffectsEnabled(enabled);
    this.championFx.setEffectsEnabled(enabled);
  }

  public updateDashTrail(entityId: number, worldPos: Vector3, isDashing: boolean): void {
    this.groundAoE.updateDashTrail(entityId, worldPos, isDashing);
  }

  public updateCurseclawAuraForEntity(entityId: number, groundPos: Vector3, isActive: boolean): void {
    this.statusAura.updateCurseclawAuraForEntity(entityId, groundPos, isActive);
  }

  public spawnCurseclawActivationBurst(position: Vector3): void {
    this.statusAura.spawnCurseclawActivationBurst(position);
  }

  public updateCharmHeart(entityId: number, position: Vector3, isCharmed: boolean): void {
    this.statusAura.updateCharmHeart(entityId, position, isCharmed);
  }

  public removeCharmHeart(entityId: number): void {
    this.statusAura.removeCharmHeart(entityId);
  }

  public updateIgnite(entityId: number, position: Vector3, isIgnited: boolean): void {
    this.statusAura.updateIgnite(entityId, position, isIgnited);
  }

  public removeIgnite(entityId: number): void {
    this.statusAura.removeIgnite(entityId);
  }

  public updateBarrier(entityId: number, position: Vector3, hasBarrier: boolean): void {
    this.statusAura.updateBarrier(entityId, position, hasBarrier);
  }

  public removeBarrier(entityId: number): void {
    this.statusAura.removeBarrier(entityId);
  }

  public updateStasis(
    entityId: number,
    groundPos: Vector3,
    centerPos: Vector3,
    isInStasis: boolean
  ): void {
    this.statusAura.updateStasis(entityId, groundPos, centerPos, isInStasis);
  }

  public updateExhaust(entityId: number, position: Vector3, isExhausted: boolean): void {
    this.statusAura.updateExhaust(entityId, position, isExhausted);
  }

  public removeExhaust(entityId: number): void {
    this.statusAura.removeExhaust(entityId);
  }

  public updateGhost(entityId: number, position: Vector3, isGhosted: boolean): void {
    this.statusAura.updateGhost(entityId, position, isGhosted);
  }

  public removeGhost(entityId: number): void {
    this.statusAura.removeGhost(entityId);
  }

  public updateAttachedPositions(
    entityId: number,
    headPos: Vector3,
    centerPos: Vector3,
    groundPos: Vector3,
    yawRad?: number
  ): void {
    this.statusAura.updateAttachedPositions(entityId, headPos, centerPos, groundPos);
    this.championFx.updateCasterPosition(entityId, groundPos, yawRad);
  }

  public updateItemAndStatusAuras(
    entityId: number,
    groundPos: Vector3,
    centerPos: Vector3,
    effects?: {
      activePotionItemId?: string;
      activeElixirItemId?: string;
      hasSpellShield?: boolean;
      extraAuraKeys?: readonly string[];
    }
  ): void {
    this.statusAura.updateItemAndStatusAuras(entityId, groundPos, centerPos, effects);
  }

  public spawnFlashBurst(origin: Vector3, destination: Vector3): void {
    this.simpleBurst.spawnFlashBurst(origin, destination);
  }

  public spawnSmiteLightning(position: Vector3): void {
    this.simpleBurst.spawnSmiteLightning(position);
  }

  public spawnHealMist(position: Vector3): void {
    this.simpleBurst.spawnHealMist(position);
  }

  public spawnCleanseBurst(position: Vector3): void {
    this.simpleBurst.spawnCleanseBurst(position);
  }

  public handleEvent(
    evt: SpellVisualEvent,
    entityGroundPos?: Vector3,
    entities?: ReadonlyMap<number, EntityRenderState>
  ): void {
    if (evt.type === 'ground_aoe_start') {
      this.groundAoE.spawnDelayedAoEIndicator(
        evt.id,
        new Vector3(evt.position.x, evt.position.yVisual ?? 0, evt.position.z),
        evt.radius,
        evt.delaySeconds,
        evt.spellId
      );
    } else if (evt.type === 'ground_aoe_detonate') {
      this.groundAoE.spawnDetonationPillar(
        new Vector3(evt.position.x, evt.position.yVisual ?? 0, evt.position.z),
        evt.radius,
        evt.spellId
      );
    } else if (evt.type === 'dash_impact') {
      this.groundAoE.spawnDashImpact(
        new Vector3(evt.position.x, evt.position.yVisual ?? 0, evt.position.z),
        evt.radius,
        evt.spellId
      );
    } else if (evt.type === 'curseclaw_activated') {
      if (entityGroundPos) {
        this.statusAura.spawnCurseclawActivationBurst(entityGroundPos);
      }
    } else if (evt.type === 'flash_blink') {
      this.simpleBurst.spawnFlashBurst(
        new Vector3(evt.origin.x, evt.origin.yVisual ?? 0, evt.origin.z),
        new Vector3(evt.destination.x, evt.destination.yVisual ?? 0, evt.destination.z)
      );
    } else if (evt.type === 'smite_impact') {
      this.simpleBurst.spawnSmiteLightning(
        new Vector3(evt.position.x, evt.position.yVisual ?? 0, evt.position.z)
      );
    } else if (evt.type === 'heal_cast') {
      this.simpleBurst.spawnHealMist(
        new Vector3(evt.casterPos.x, evt.casterPos.yVisual ?? 0, evt.casterPos.z)
      );
      if (evt.targetPos) {
        this.simpleBurst.spawnHealMist(
          new Vector3(evt.targetPos.x, evt.targetPos.yVisual ?? 0, evt.targetPos.z)
        );
      }
    } else if (evt.type === 'cleanse_activated') {
      const pos = evt.position ?? entityGroundPos;
      if (pos) {
        this.simpleBurst.spawnCleanseBurst(
          new Vector3(pos.x, 'yVisual' in pos ? pos.yVisual : pos.y, pos.z)
        );
      }
    } else if (evt.type === 'item_active_vfx') {
      this.simpleBurst.spawnItemActiveBurst(
        new Vector3(evt.position.x, evt.position.yVisual ?? 0, evt.position.z),
        evt.radius ?? 2.5,
        evt.behaviorId,
        evt.duration ?? 0.65
      );
    } else if (evt.type === 'item_chain_lightning') {
      this.simpleBurst.spawnChainLightning(evt.points, evt.color ?? 'blue');
    } else if (evt.type === 'item_projectile_volley') {
      this.simpleBurst.spawnProjectileVolley(evt.origin, evt.targets, evt.style);
    } else if (evt.type === 'fountain_laser') {
      this.simpleBurst.spawnFountainLaser(
        new Vector3(evt.sourcePos.x, evt.sourcePos.yVisual ?? 0, evt.sourcePos.z),
        new Vector3(evt.targetPos.x, evt.targetPos.yVisual ?? 0, evt.targetPos.z),
        evt.team
      );
    } else if (evt.type === 'cone_blast') {
      this.championFx.spawnConeBlast({
        coneId: evt.id,
        casterId: evt.casterId,
        spellId: evt.spellId,
        origin: evt.origin,
        direction: evt.direction,
        range: evt.range,
        angleDeg: evt.angleDeg,
        durationSeconds: evt.duration,
        followCaster: evt.followCaster,
        entities,
      });
    } else if (evt.type === 'zone_start') {
      this.championFx.startZone({
        zoneId: evt.id,
        casterId: evt.casterId,
        spellId: evt.spellId,
        position: evt.position,
        radius: evt.radius,
        durationSeconds: evt.duration,
        followCaster: Boolean(evt.followCaster),
      });
    } else if (evt.type === 'zone_end') {
      this.championFx.endZone(evt.id);
    } else if (evt.type === 'tether_update') {
      const caster = entities?.get(evt.casterId);
      const originPos = caster
        ? {
            x: caster.mesh.position.x,
            yVisual: caster.mesh.position.y,
            z: caster.mesh.position.z,
          }
        : evt.targetPos;
      this.championFx.updateTether({
        casterId: evt.casterId,
        origin: originPos,
        targetPos: evt.targetPos,
        active: evt.phase !== 'end',
        entities,
      });
    } else if (evt.type === 'trap_triggered') {
      this.championFx.spawnRadialBurst({
        position: evt.position,
        radius: 2.2,
        coreColor: new Color3(0.75, 1.0, 0.38),
        edgeColor: new Color3(0.3, 0.85, 0.22),
        durationSec: 0.45,
        sparkCount: 16,
      });
    } else if (evt.type === 'projectile_explode') {
      this.championFx.spawnRadialBurst({
        position: evt.position,
        radius: evt.radius,
        coreColor: new Color3(1.0, 0.78, 0.22),
        edgeColor: new Color3(0.98, 0.32, 0.08),
        durationSec: 0.6,
        sparkCount: 28,
      });
    } else if (evt.type === 'pickup_collected') {
      this.championFx.spawnRadialBurst({
        position: evt.position,
        radius: 1.6,
        coreColor: new Color3(1.0, 0.84, 0.3),
        edgeColor: new Color3(0.45, 0.95, 0.28),
        durationSec: 0.38,
        sparkCount: 14,
      });
    } else if (evt.type === 'self_buff_burst') {
      const isFire = evt.spellId === 'ignatius_w' || evt.spellId === 'ignatius_r';
      this.championFx.spawnRadialBurst({
        position: evt.position,
        radius: isFire ? 2.4 : 1.8,
        coreColor: isFire ? new Color3(1.0, 0.48, 0.16) : new Color3(1.0, 0.78, 0.28),
        edgeColor: isFire ? new Color3(0.98, 0.1, 0.05) : new Color3(0.42, 0.96, 0.45),
        durationSec: 0.45,
        sparkCount: isFire ? 22 : 16,
      });
    }
  }

  public spawnChainLightning(
    points: { x: number; yVisual: number; z: number }[],
    colorName: 'blue' | 'purple' | 'gold'
  ): void {
    this.simpleBurst.spawnChainLightning(points, colorName);
  }

  public spawnProjectileVolley(
    origin: { x: number; yVisual: number; z: number },
    targets: { x: number; yVisual: number; z: number }[],
    style: 'ice_bolt' | 'fire_bolt'
  ): void {
    this.simpleBurst.spawnProjectileVolley(origin, targets, style);
  }

  public spawnFountainLaser(
    sourcePos: Vector3,
    targetPos: Vector3,
    team?: 'blue' | 'red' | 'neutral'
  ): void {
    this.simpleBurst.spawnFountainLaser(sourcePos, targetPos, team);
  }

  public spawnItemActiveBurst(
    position: Vector3,
    radius: number,
    behaviorId: string,
    duration: number
  ): void {
    this.simpleBurst.spawnItemActiveBurst(position, radius, behaviorId, duration);
  }

  public spawnDelayedAoEIndicator(
    id: number,
    position: Vector3,
    radius: number,
    duration: number,
    spellId?: string
  ): void {
    this.groundAoE.spawnDelayedAoEIndicator(id, position, radius, duration, spellId);
  }

  public spawnDetonationPillar(position: Vector3, radius: number, spellId?: string): void {
    this.groundAoE.spawnDetonationPillar(position, radius, spellId);
  }

  public spawnDashImpact(position: Vector3, radius: number, spellId?: string): void {
    this.groundAoE.spawnDashImpact(position, radius, spellId);
  }

  public removeEntity(entityId: number): void {
    this.statusAura.removeEntity(entityId);
    this.groundAoE.removeEntity(entityId);
    this.championFx.removeEntity(entityId);
  }

  public freezeSharedMaterials(): void {
    this.statusAura.freezeSharedMaterials();
  }

  public update(dt: number): void {
    this.groundAoE.update(dt);
    this.simpleBurst.update(dt);
    this.statusAura.update(dt);
    this.championFx.update(dt);
  }

  public dispose(): void {
    this.groundAoE.dispose();
    this.simpleBurst.dispose();
    this.statusAura.dispose();
    this.championFx.dispose();
  }
}
