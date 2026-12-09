import {
  DamagePopupPacket,
  EntitySnapshot,
  hasStatusBadge,
  SnapshotPacket,
} from '@zoonexus/shared';
import { AudioManager } from './audio_manager';
import type { SpatialPoint2D } from './audio_types';
import { WorldEntityDiffAudio } from './world_entity_diff_audio';
import { WorldSpellEventAudio } from './world_spell_event_audio';

export class WorldAudioTracker {
  private readonly spellAudio: WorldSpellEventAudio;
  private readonly entityDiffAudio: WorldEntityDiffAudio;

  private baselineInitialized = false;
  private lastFlameBurnSoundAtMs = -Infinity;

  constructor(
    private readonly audio: AudioManager,
    private readonly nowMs: () => number = () => Date.now()
  ) {
    this.spellAudio = new WorldSpellEventAudio(audio, this.nowMs);
    this.entityDiffAudio = new WorldEntityDiffAudio(audio, this.spellAudio, this.nowMs);
  }

  public markLocalShopIntent(action: 'buy' | 'sell' | 'undo'): void {
    this.entityDiffAudio.markLocalShopIntent(action);
  }

  public notifyLocalSpellBlocked(): void {
    this.audio.play('sfx_ui_error_blocked');
  }

  public notifyLocalBushTransition(entered: boolean): void {
    if (entered) {
      this.audio.play('sfx_brush_crop_rustle');
    }
  }

  public processSnapshot(
    snapshot: SnapshotPacket,
    localEntityId: number | null,
    localTeam: 'blue' | 'red',
    isJumpOrReconnect: boolean
  ): void {
    const entityMap = new Map<number, EntitySnapshot>();
    const projectileSnapshots: EntitySnapshot[] = [];

    for (const snap of snapshot.entities) {
      if (snap.entityType === 'projectile') {
        projectileSnapshots.push(snap);
      } else {
        entityMap.set(snap.id, snap);
      }
    }

    if (!this.baselineInitialized || isJumpOrReconnect) {
      this.spellAudio.resetBaseline(snapshot.entities, entityMap);
      this.entityDiffAudio.resetBaseline(snapshot.entities);
      this.baselineInitialized = true;
      return;
    }

    const lilyESuppressed = this.spellAudio.collectLilyEHealCasters(snapshot.spellEvents);

    if (snapshot.spellEvents) {
      for (const evt of snapshot.spellEvents) {
        this.spellAudio.handleSpellEvent(evt, entityMap, localEntityId, lilyESuppressed);
      }
    }

    if (snapshot.meleeHits) {
      for (const hit of snapshot.meleeHits) {
        this.spellAudio.handleMeleeHit(hit, entityMap);
      }
    }

    if (snapshot.animationEvents) {
      for (const evt of snapshot.animationEvents) {
        this.spellAudio.handleAnimationEvent(evt, entityMap);
      }
    }

    this.spellAudio.processProjectiles(projectileSnapshots, entityMap, localEntityId);
    this.entityDiffAudio.processEntities(entityMap, localEntityId, localTeam);
  }

  public handleDamagePopup(
    popup: DamagePopupPacket,
    entities: ReadonlyMap<number, EntitySnapshot>
  ): void {
    const target = entities.get(popup.targetId);
    if (target?.isFogged) return;
    const pos: SpatialPoint2D = { x: popup.position.x, z: popup.position.z };

    if (popup.isCritical) {
      this.audio.play('sfx_combat_crit', { worldPos: pos });
    }
    if (popup.sourceId !== undefined && popup.damageType === 'magic') {
      const source = entities.get(popup.sourceId);
      if (source && !source.isFogged && source.championId === 'ignatius') {
        const now = this.nowMs();
        if (hasStatusBadge(target?.statusEffects, 'burning') && now - this.lastFlameBurnSoundAtMs >= 260) {
          this.lastFlameBurnSoundAtMs = now;
          this.audio.play('sfx_ignatius_q_burn', { worldPos: pos });
        }
      }
    }
  }

  public dispose(): void {
    this.spellAudio.dispose();
    this.entityDiffAudio.dispose();
  }
}
