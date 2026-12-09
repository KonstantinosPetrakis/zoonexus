import {
  EntityAnimationEvent,
  EntitySnapshot,
  hasStatusBadge,
  MeleeHitEffect,
  SpellVisualEvent,
} from '@zoonexus/shared';
import { CHAMPION_EMOTE_VO_BY_ID } from './audio_catalog';
import { AudioManager } from './audio_manager';
import type { AudioClipId, PlaybackHandle, SpatialPoint2D } from './audio_types';
import {
  resolveChainLightningClip,
  resolveItemBehaviorClip,
  resolveMonsterAttackSound,
  resolveProjectileVolleyClip,
} from './combat_item_audio_mapper';
import { buildTrackedProjectile, TrackedProjectile } from './tracked_world_audio_state';

export class WorldSpellEventAudio {
  private readonly trackedProjectiles = new Map<number, TrackedProjectile>();
  private readonly zoneLoopHandles = new Map<number, { handle: PlaybackHandle; spellId: string; casterId?: number }>();
  private readonly ignatiusRChannelHandles = new Map<number, PlaybackHandle>();
  private readonly ignatiusRZoneCasters = new Map<number, number>();
  private readonly emoteLoopHandles = new Map<number, PlaybackHandle>();
  private readonly explodedProjectileIds = new Set<number>();
  private readonly recentLilyECasters = new Map<number, number>();

  constructor(
    private readonly audio: AudioManager,
    private readonly nowMs: () => number
  ) {}

  public resetBaseline(
    allSnaps: readonly EntitySnapshot[],
    entityMap: ReadonlyMap<number, EntitySnapshot>
  ): void {
    this.dispose();
    for (const snap of allSnaps) {
      if (snap.entityType === 'projectile') {
        this.trackedProjectiles.set(snap.id, buildTrackedProjectile(snap, entityMap));
      }
    }
  }

  public dispose(): void {
    for (const entry of this.zoneLoopHandles.values()) entry.handle.stop(0.15);
    for (const h of this.ignatiusRChannelHandles.values()) h.stop(0.12);
    for (const h of this.emoteLoopHandles.values()) h.stop(0.1);
    this.zoneLoopHandles.clear();
    this.ignatiusRChannelHandles.clear();
    this.ignatiusRZoneCasters.clear();
    this.emoteLoopHandles.clear();
    this.trackedProjectiles.clear();
    this.explodedProjectileIds.clear();
    this.recentLilyECasters.clear();
  }

  public stopIgnatiusRAudio(entityId: number): void {
    const h = this.ignatiusRChannelHandles.get(entityId);
    if (h) {
      h.stop(0.12);
      this.ignatiusRChannelHandles.delete(entityId);
    }
  }

  public stopEmoteLoop(entityId: number): void {
    const h = this.emoteLoopHandles.get(entityId);
    if (h) {
      h.stop(0.12);
      this.emoteLoopHandles.delete(entityId);
    }
  }

  public updateEmoteLoop(
    entityId: number,
    moved: boolean,
    shouldStop: boolean,
    pos: SpatialPoint2D
  ): void {
    const emoteHandle = this.emoteLoopHandles.get(entityId);
    if (!emoteHandle) return;
    if (moved || shouldStop) {
      this.stopEmoteLoop(entityId);
    } else {
      emoteHandle.setWorldPos(pos);
    }
  }

  public collectLilyEHealCasters(events?: readonly SpellVisualEvent[]): Set<number> {
    const casters = new Set<number>();
    if (!events) return casters;
    for (const evt of events) {
      if (evt.type === 'self_buff_burst' && evt.spellId === 'lily_e') {
        casters.add(evt.entityId);
      }
    }
    return casters;
  }

  public handleSpellEvent(
    evt: SpellVisualEvent,
    entityMap: ReadonlyMap<number, EntitySnapshot>,
    localEntityId: number | null,
    lilyESuppressed: ReadonlySet<number>
  ): void {
    switch (evt.type) {
      case 'flash_blink':
        this.audio.play('sfx_sum_flash', { worldPos: evt.destination });
        break;
      case 'ignite_applied':
        this.playAtEntity(evt.targetId, entityMap, 'sfx_sum_ignite');
        break;
      case 'smite_impact':
        this.audio.play('sfx_sum_smite', { worldPos: evt.position });
        break;
      case 'heal_cast':
        if (!lilyESuppressed.has(evt.casterId)) {
          this.audio.play('sfx_sum_heal', { worldPos: evt.casterPos });
        }
        break;
      case 'barrier_activated':
        this.playAtEntity(evt.entityId, entityMap, 'sfx_sum_barrier');
        break;
      case 'exhaust_applied':
        this.playAtEntity(evt.targetId, entityMap, 'sfx_sum_exhaust');
        break;
      case 'ghost_activated':
        this.playAtEntity(evt.entityId, entityMap, 'sfx_sum_ghost');
        break;
      case 'cleanse_activated':
        if (evt.position) {
          this.audio.play('sfx_sum_cleanse', { worldPos: evt.position });
        } else {
          this.playAtEntity(evt.entityId, entityMap, 'sfx_sum_cleanse');
        }
        break;
      case 'fountain_laser':
        this.audio.play('sfx_fountain_laser', { worldPos: evt.targetPos });
        break;
      case 'item_active_vfx': {
        const clip = resolveItemBehaviorClip(evt.behaviorId, evt.isActive);
        if (clip) this.audio.play(clip, { worldPos: evt.position });
        break;
      }
      case 'item_chain_lightning': {
        const pt = evt.points[0];
        if (pt) this.audio.play(resolveChainLightningClip(evt), { worldPos: pt });
        break;
      }
      case 'item_projectile_volley':
        this.audio.play(resolveProjectileVolleyClip(evt), { worldPos: evt.origin });
        break;
      case 'ground_aoe_start':
        if (evt.spellId === 'kikicha_w') {
          this.audio.play('sfx_kikicha_w_telegraph', { worldPos: evt.position });
        } else if (evt.spellId === 'bramblehorn_shockwave') {
          this.audio.play('sfx_boss_bramblehorn_shockwave_windup', { worldPos: evt.position });
        } else if (evt.spellId === 'lily_r') {
          this.audio.play('sfx_lily_r_incoming', { worldPos: evt.position });
        }
        break;
      case 'ground_aoe_detonate':
        if (evt.spellId === 'kikicha_w') {
          this.audio.play('sfx_kikicha_w_detonate', { worldPos: evt.position });
        } else if (evt.spellId === 'bramblehorn_shockwave') {
          this.audio.play('sfx_boss_bramblehorn_shockwave_slam', { worldPos: evt.position });
        }
        break;
      case 'dash_impact':
        if (evt.spellId === 'kikicha_r') {
          this.audio.play('sfx_kikicha_r_impact', { worldPos: evt.position });
        } else if (evt.spellId === 'bramblehorn_shockwave') {
          this.audio.play('sfx_boss_bramblehorn_shockwave_slam', { worldPos: evt.position });
        }
        break;
      case 'curseclaw_activated':
        this.playAtEntity(evt.entityId, entityMap, 'sfx_kikicha_e_cast');
        break;
      case 'charm_applied':
        this.playAtEntity(evt.targetId, entityMap, 'sfx_kikicha_p_charm');
        break;
      case 'trap_triggered':
        if (evt.spellId === 'lily_w') {
          this.audio.play('sfx_lily_w_trigger', { worldPos: evt.position });
        }
        break;
      case 'pickup_collected':
        if (evt.spellId === 'lily_p') {
          this.audio.play('sfx_lily_p_collect', { worldPos: evt.position });
        }
        break;
      case 'projectile_explode':
        this.explodedProjectileIds.add(
          evt.position ? this.findNearestProjectileId(evt.position, evt.spellId) : -1
        );
        if (evt.spellId === 'kikicha_q') {
          this.audio.play('sfx_kikicha_q_hit', { worldPos: evt.position });
        } else if (evt.spellId === 'lily_q') {
          this.audio.play('sfx_lily_q_hit', { worldPos: evt.position });
        } else if (evt.spellId === 'lily_r') {
          this.audio.play('sfx_lily_r_impact', { worldPos: evt.position });
        }
        break;
      case 'self_buff_burst':
        if (evt.spellId === 'lily_e') {
          this.recentLilyECasters.set(evt.entityId, this.nowMs());
          this.audio.play('sfx_lily_e_hop_land', { worldPos: evt.position });
        } else if (evt.spellId === 'ignatius_w') {
          this.audio.play('sfx_ignatius_w_cast', { worldPos: evt.position });
        } else if (evt.spellId === 'ignatius_r') {
          this.audio.play('sfx_ignatius_r_surge', { worldPos: evt.position });
        }
        break;
      case 'cone_blast':
        if (evt.spellId === 'ignatius_q' && evt.id !== undefined) {
          this.stopZoneLoop(evt.id);
          const handle = this.audio.play('sfx_ignatius_q_loop', {
            loop: true,
            worldPos: evt.origin,
          });
          if (handle) {
            this.zoneLoopHandles.set(evt.id, { handle, spellId: evt.spellId, casterId: evt.casterId });
          }
          this.audio.play('sfx_ignatius_q_burst', { worldPos: evt.origin });
        }
        break;
      case 'zone_start':
        if (evt.spellId === 'ignatius_w') {
          this.stopZoneLoop(evt.id);
          const handle = this.audio.play('sfx_ignatius_w_zone_loop', {
            loop: true,
            worldPos: evt.position,
          });
          if (handle) {
            this.zoneLoopHandles.set(evt.id, { handle, spellId: evt.spellId, casterId: evt.casterId });
          }
        } else if (evt.spellId === 'ignatius_r') {
          this.ignatiusRZoneCasters.set(evt.id, evt.casterId);
          this.audio.play('sfx_ignatius_r_aura', { worldPos: evt.position });
        }
        break;
      case 'zone_end': {
        this.stopZoneLoop(evt.id);
        if (evt.spellId === 'ignatius_r') {
          const casterId = this.ignatiusRZoneCasters.get(evt.id);
          this.ignatiusRZoneCasters.delete(evt.id);
          if (casterId !== undefined) {
            this.stopIgnatiusRAudio(casterId);
          }
        } else if (evt.spellId === 'ignatius_q') {
          const fallbackPos = localEntityId !== null ? entityMap.get(localEntityId)?.position : undefined;
          this.audio.play('sfx_ignatius_q_end', { worldPos: fallbackPos });
        }
        break;
      }
      case 'tether_update':
        if (evt.spellId === 'ignatius_e') {
          if (evt.phase === 'reach') {
            this.audio.play('sfx_ignatius_e_reach', { worldPos: evt.targetPos });
          } else if (evt.phase === 'latch') {
            this.audio.play('sfx_ignatius_e_latch', { worldPos: evt.targetPos });
          } else if (evt.phase === 'pull') {
            this.audio.play('sfx_ignatius_e_pull', { worldPos: evt.targetPos });
          }
        }
        break;
      case 'projectile_flight': {
        this.playProjectileCastSound({
          id: evt.id,
          spellId: evt.spellId,
          sourceEntityId: evt.sourceEntityId,
          sourceChampionId: evt.sourceChampionId,
          minionType: evt.minionType,
          monsterType: evt.monsterType,
          team: evt.team,
          x: evt.startPos.x,
          z: evt.startPos.z,
          sourceWasTurret: entityMap.get(evt.sourceEntityId ?? -1)?.entityType === 'objective',
        }, entityMap);
        break;
      }
    }
  }

  public handleMeleeHit(
    hit: MeleeHitEffect,
    entityMap: ReadonlyMap<number, EntitySnapshot>
  ): void {
    const attacker = entityMap.get(hit.attackerId);
    if (attacker?.isFogged) return;
    const pos: SpatialPoint2D = { x: hit.targetPos.x, z: hit.targetPos.z };

    if (attacker?.entityType === 'minion') {
      this.audio.play('sfx_minion_melee_atk', { worldPos: pos });
      return;
    }
    if (attacker?.entityType === 'monster') {
      const m = resolveMonsterAttackSound(attacker.monsterType);
      if (m) this.audio.play(m.clip, { worldPos: pos, playbackRate: m.pitchRate });
      return;
    }
    if (attacker?.championId === 'ignatius') {
      this.audio.play('sfx_ignatius_aa_hit', { worldPos: pos });
      return;
    }
    if (attacker?.championId === 'lily') {
      const eAt = this.recentLilyECasters.get(attacker.id) ?? -Infinity;
      const isEmpoweredBite = this.nowMs() - eAt <= 2200;
      this.audio.play(isEmpoweredBite ? 'sfx_lily_e_bite' : 'sfx_lily_aa_hit', { worldPos: pos });
      return;
    }
    if (attacker?.championId === 'kikicha') {
      const isCurse = hasStatusBadge(attacker.statusEffects, 'curseclaw');
      this.audio.play(isCurse ? 'sfx_kikicha_e_hit' : 'sfx_kikicha_aa_hit', { worldPos: pos });
    }
  }

  public handleAnimationEvent(
    evt: EntityAnimationEvent,
    entityMap: ReadonlyMap<number, EntitySnapshot>
  ): void {
    const ent = entityMap.get(evt.entityId);
    if (!ent || ent.isFogged) return;
    const pos: SpatialPoint2D = { x: ent.position.x, z: ent.position.z };

    if (evt.trigger === 'aggro' && ent.monsterType === 'vilemaw') {
      this.audio.play('sfx_boss_bramblehorn_aggro', { worldPos: pos });
      return;
    }
    if (evt.trigger === 'attack' && ent.championId === 'ignatius') {
      this.audio.play('sfx_ignatius_aa_cast', { worldPos: pos });
      return;
    }
    if (evt.trigger === 'cast_r') {
      if (ent.championId === 'kikicha') {
        this.audio.play('sfx_kikicha_r_dash', { worldPos: pos });
      } else if (ent.championId === 'ignatius') {
        this.stopIgnatiusRAudio(ent.id);
        const handle = this.audio.play('sfx_ignatius_r_channel', { worldPos: pos });
        if (handle) {
          this.ignatiusRChannelHandles.set(ent.id, handle);
        }
      }
      return;
    }
    if (evt.trigger === 'cast_e' && ent.championId === 'lily') {
      this.recentLilyECasters.set(ent.id, this.nowMs());
      return;
    }

    if (
      evt.trigger === 'emote_joke' ||
      evt.trigger === 'emote_taunt' ||
      evt.trigger === 'emote_dance' ||
      evt.trigger === 'emote_laugh'
    ) {
      const champId = ent.championId;
      if (!champId) return;
      const emoteKey = evt.trigger.replace('emote_', '') as 'joke' | 'taunt' | 'dance' | 'laugh';
      const clipId = CHAMPION_EMOTE_VO_BY_ID[champId]?.[emoteKey];
      if (!clipId) return;

      this.stopEmoteLoop(ent.id);
      const handle = this.audio.play(clipId, { worldPos: pos, bypassCooldown: true });
      if (handle && emoteKey === 'dance') {
        this.emoteLoopHandles.set(ent.id, handle);
      }
    }
  }

  public processProjectiles(
    projectiles: readonly EntitySnapshot[],
    entityMap: ReadonlyMap<number, EntitySnapshot>,
    localEntityId: number | null
  ): void {
    const currentIds = new Set<number>();

    for (const snap of projectiles) {
      currentIds.add(snap.id);
      const existing = this.trackedProjectiles.get(snap.id);
      if (!existing) {
        const tracked = buildTrackedProjectile(snap, entityMap);
        this.trackedProjectiles.set(snap.id, tracked);
        this.playProjectileCastSound(tracked, entityMap);
        if (snap.spellId === 'lily_r' && localEntityId !== null) {
          const localEnt = entityMap.get(localEntityId);
          if (localEnt && snap.team && localEnt.team && snap.team !== localEnt.team) {
            this.audio.play('sfx_lily_r_incoming', { worldPos: localEnt.position });
          }
        }
      } else {
        existing.x = snap.position.x;
        existing.z = snap.position.z;
      }
    }

    for (const [id, proj] of this.trackedProjectiles.entries()) {
      if (currentIds.has(id)) continue;
      this.trackedProjectiles.delete(id);
      if (this.explodedProjectileIds.delete(id)) continue;
      this.playProjectileDespawnHitSound(proj);
    }
    this.explodedProjectileIds.clear();
  }

  private playProjectileCastSound(
    proj: TrackedProjectile,
    entityMap: ReadonlyMap<number, EntitySnapshot>
  ): void {
    const pos: SpatialPoint2D = { x: proj.x, z: proj.z };
    if (proj.spellId === 'kikicha_q') {
      this.audio.play('sfx_kikicha_q_cast', { worldPos: pos });
    } else if (proj.spellId === 'lily_q') {
      this.audio.play('sfx_lily_q_cast', { worldPos: pos });
    } else if (proj.spellId === 'lily_r') {
      this.audio.play('sfx_lily_r_cast', { worldPos: pos });
    } else if (proj.sourceChampionId === 'kikicha') {
      this.audio.play('sfx_kikicha_aa_cast', { worldPos: pos });
    } else if (proj.sourceChampionId === 'lily') {
      this.audio.play('sfx_lily_aa_cast', { worldPos: pos });
      const src = proj.sourceEntityId !== undefined ? entityMap.get(proj.sourceEntityId) : undefined;
      if (
        src &&
        (hasStatusBadge(src.statusEffects, 'fresh_harvest') ||
          hasStatusBadge(src.statusEffects, 'carrot_feast'))
      ) {
        this.audio.play('sfx_lily_p_attack_accent', { worldPos: pos });
      }
    } else if (proj.minionType === 'ranged') {
      this.audio.play('sfx_minion_ranged_cast', { worldPos: pos });
    } else if (proj.minionType === 'siege') {
      this.audio.play('sfx_minion_siege_fire', { worldPos: pos });
    } else if (proj.monsterType) {
      const m = resolveMonsterAttackSound(proj.monsterType);
      if (m) this.audio.play(m.clip, { worldPos: pos, playbackRate: m.pitchRate });
    } else if (proj.sourceWasTurret) {
      this.audio.play('sfx_turret_fire', { worldPos: pos });
    }
  }

  private playProjectileDespawnHitSound(proj: TrackedProjectile): void {
    const pos: SpatialPoint2D = { x: proj.x, z: proj.z };
    if (proj.spellId === 'kikicha_q') {
      this.audio.play('sfx_kikicha_q_hit', { worldPos: pos });
    } else if (proj.spellId === 'lily_q') {
      this.audio.play('sfx_lily_q_hit', { worldPos: pos });
    } else if (proj.spellId === 'lily_r') {
      this.audio.play('sfx_lily_r_impact', { worldPos: pos });
    } else if (proj.spellId === 'item_spooky_ghost') {
      this.audio.play('sfx_item_spooky_ghosts_hit', { worldPos: pos });
    } else if (proj.sourceChampionId === 'kikicha') {
      this.audio.play('sfx_kikicha_aa_hit', { worldPos: pos });
    } else if (proj.sourceChampionId === 'lily') {
      this.audio.play('sfx_lily_aa_hit', { worldPos: pos });
    } else if (proj.minionType === 'ranged') {
      this.audio.play('sfx_minion_ranged_hit', { worldPos: pos });
    } else if (proj.minionType === 'siege') {
      this.audio.play('sfx_minion_siege_hit', { worldPos: pos });
    } else if (proj.monsterType === 'big_wraith' || proj.monsterType === 'lesser_wraith') {
      this.audio.play('sfx_mob_crow_hit', {
        worldPos: pos,
        playbackRate: proj.monsterType === 'lesser_wraith' ? 1.15 : 1,
      });
    } else if (proj.sourceWasTurret) {
      this.audio.play('sfx_turret_hit', { worldPos: pos });
    }
  }

  private playAtEntity(
    entityId: number,
    entityMap: ReadonlyMap<number, EntitySnapshot>,
    clipId: AudioClipId
  ): void {
    const ent = entityMap.get(entityId);
    if (!ent || ent.isFogged) return;
    this.audio.play(clipId, { worldPos: ent.position });
  }

  private findNearestProjectileId(pos: SpatialPoint2D, spellId?: string): number {
    let bestId = -1;
    let bestDistSq = 16;
    for (const [id, proj] of this.trackedProjectiles.entries()) {
      if (spellId && proj.spellId && proj.spellId !== spellId) continue;
      const dx = proj.x - pos.x;
      const dz = proj.z - pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestId = id;
      }
    }
    return bestId;
  }

  private stopZoneLoop(zoneId: number): void {
    const entry = this.zoneLoopHandles.get(zoneId);
    if (entry) {
      entry.handle.stop(0.15);
      this.zoneLoopHandles.delete(zoneId);
    }
  }
}
