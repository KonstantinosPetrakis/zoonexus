import { EntitySnapshot } from '@zoonexus/shared';
import { AudioManager } from './audio_manager';
import type { PlaybackHandle, SpatialPoint2D } from './audio_types';
import {
  isElixirItem,
  isPotionItem,
  isPowerStackItem,
  isTearEvolutionTransition,
  isTearStackItem,
  resolveMonsterDeathSound,
} from './combat_item_audio_mapper';
import { buildTrackedEntity, TrackedEntity } from './tracked_world_audio_state';
import type { WorldSpellEventAudio } from './world_spell_event_audio';

const MAX_ENTITY_LOOKBACK = 2000;

export class WorldEntityDiffAudio {
  private readonly trackedEntities = new Map<number, TrackedEntity>();
  private readonly wellLoopHandles = new Map<number, PlaybackHandle>();
  private readonly immolateLoopHandles = new Map<number, PlaybackHandle>();
  private readonly recallHandles = new Map<number, PlaybackHandle>();

  private lastLocalFountainSoundAtMs = -Infinity;
  private lastShopActionType: 'buy' | 'sell' | 'undo' | null = null;
  private lastShopActionAtMs = -Infinity;

  constructor(
    private readonly audio: AudioManager,
    private readonly spellAudio: WorldSpellEventAudio,
    private readonly nowMs: () => number
  ) {}

  public markLocalShopIntent(action: 'buy' | 'sell' | 'undo'): void {
    this.lastShopActionType = action;
    this.lastShopActionAtMs = this.nowMs();
  }

  public resetBaseline(allSnaps: readonly EntitySnapshot[]): void {
    this.dispose();
    for (const snap of allSnaps) {
      if (snap.entityType !== 'projectile') {
        this.trackedEntities.set(snap.id, buildTrackedEntity(snap));
      }
    }
  }

  public dispose(): void {
    for (const h of this.wellLoopHandles.values()) h.stop(0.15);
    for (const h of this.immolateLoopHandles.values()) h.stop(0.15);
    for (const h of this.recallHandles.values()) h.stop(0.1);
    this.wellLoopHandles.clear();
    this.immolateLoopHandles.clear();
    this.recallHandles.clear();
    this.trackedEntities.clear();
  }

  public processEntities(
    entityMap: ReadonlyMap<number, EntitySnapshot>,
    localEntityId: number | null,
    localTeam: 'blue' | 'red'
  ): void {
    for (const snap of entityMap.values()) {
      const prev = this.trackedEntities.get(snap.id);
      if (
        prev &&
        snap.entityType === 'minion' &&
        !snap.statusEffects &&
        !(snap.shield && snap.shield.current > 0) &&
        prev.badges.size === 0 &&
        prev.shieldCurrent <= 0 &&
        !prev.isImmolateBurning
      ) {
        const isDeadNow = Boolean(snap.isDead);
        if (!prev.isDead && isDeadNow && !snap.isFogged) {
          this.audio.play('sfx_minion_death', {
            worldPos: { x: snap.position.x, z: snap.position.z },
          });
        }
        prev.isDead = isDeadNow;
        prev.isFogged = Boolean(snap.isFogged);
        prev.x = snap.position.x;
        prev.z = snap.position.z;
        continue;
      }

      const next = buildTrackedEntity(snap);
      if (!prev) {
        this.handleEntityAppeared(next, localEntityId);
        this.trackedEntities.set(snap.id, next);
        continue;
      }

      this.diffEntityState(prev, next, snap, localEntityId, localTeam);
      this.trackedEntities.set(snap.id, next);
    }
    this.cleanupMissingEntities(entityMap);
  }

  private handleEntityAppeared(next: TrackedEntity, localEntityId: number | null): void {
    const pos: SpatialPoint2D = { x: next.x, z: next.z };
    if (next.entityType === 'pickup' && !next.isFogged) {
      this.audio.play('sfx_lily_p_sprout', { worldPos: pos });
      return;
    }
    if (next.entityType === 'trap' && next.deployableKind === 'burrow_trap' && !next.isFogged) {
      if (next.ownerEntityId === localEntityId || !next.isArmed) {
        this.audio.play('sfx_lily_w_plant', { worldPos: pos });
      }
    }
  }

  private diffEntityState(
    prev: TrackedEntity,
    next: TrackedEntity,
    snap: EntitySnapshot,
    localEntityId: number | null,
    localTeam: 'blue' | 'red'
  ): void {
    const pos: SpatialPoint2D = { x: next.x, z: next.z };
    const isLocal = localEntityId !== null && next.id === localEntityId;

    if ((next.entityType ?? 'champion') === 'champion') {
      const moved = Math.hypot(next.x - prev.x, next.z - prev.z) > 0.12;
      this.spellAudio.updateEmoteLoop(
        next.id,
        moved,
        next.isDead || next.isRecalling || next.castSlot !== undefined || next.isFogged,
        pos
      );
    }

    if (!prev.isDead && next.isDead) {
      this.stopImmolateLoop(next.id);
      this.stopRecallLoop(next.id, false);
      this.spellAudio.stopIgnatiusRAudio(next.id);
      if (isLocal) {
        this.audio.play('sfx_player_death');
      } else if (!next.isFogged) {
        if (next.entityType === 'minion') {
          this.audio.play('sfx_minion_death', { worldPos: pos });
        } else if (next.entityType === 'monster') {
          const d = resolveMonsterDeathSound(next.monsterType);
          if (d) this.audio.play(d.clip, { worldPos: pos, playbackRate: d.pitchRate });
        }
      }
      if (next.entityType === 'objective') {
        this.playObjectiveExplode(next.objectiveId, pos);
      }
    } else if (prev.isDead && !next.isDead) {
      if (isLocal) {
        this.audio.play('sfx_player_respawn');
      } else if (next.entityType === 'objective' && next.objectiveId?.includes('inhibitor')) {
        this.audio.play('sfx_obj_inhibitor_respawn', { worldPos: pos });
      }
    }

    if (next.entityType === 'objective' && !next.isDead) {
      if (
        !next.isFogged &&
        prev.healthCurrent !== undefined &&
        next.healthCurrent !== undefined &&
        next.healthCurrent < prev.healthCurrent &&
        next.objectiveId?.includes('turret')
      ) {
        this.audio.play('sfx_turret_damaged', { worldPos: pos });
      }
      if (
        !isLocal &&
        localEntityId !== null &&
        next.team &&
        next.team !== localTeam &&
        next.objectiveId?.includes('turret') &&
        next.targetEntityId === localEntityId &&
        prev.targetEntityId !== localEntityId
      ) {
        this.audio.play('sfx_turret_aggro_alert');
      }
    }

    if (next.entityType === 'altar') {
      if (
        (prev.altarState === 'LOCKED_PRE_MATCH' || prev.altarState === 'LOCKED_POST_CAPTURE') &&
        next.altarState === 'UNLOCKED'
      ) {
        this.audio.play('sfx_well_unlock', { worldPos: pos });
      }
      if (next.controllingTeam && next.controllingTeam !== 'neutral' && prev.controllingTeam !== next.controllingTeam) {
        this.audio.play('sfx_well_captured', { worldPos: pos });
      }
      if (!next.isFogged && next.altarState === 'CAPTURING') {
        if (!this.wellLoopHandles.has(next.id)) {
          const handle = this.audio.play('sfx_well_capture_loop', { loop: true, worldPos: pos });
          if (handle) this.wellLoopHandles.set(next.id, handle);
        } else {
          this.wellLoopHandles.get(next.id)?.setWorldPos(pos);
        }
        const becameContested =
          next.altarCapturingTeam === null &&
          (prev.altarState !== 'CAPTURING' || prev.altarCapturingTeam !== null);
        const enemyStartedSteal =
          next.controllingTeam === localTeam &&
          Boolean(next.altarCapturingTeam) &&
          next.altarCapturingTeam !== localTeam &&
          prev.altarCapturingTeam !== next.altarCapturingTeam;
        if (becameContested || enemyStartedSteal) {
          this.audio.play('sfx_well_contest', { worldPos: pos });
        }
      } else {
        this.stopWellLoop(next.id);
      }
    }

    if (next.entityType === 'relic' && !next.isFogged) {
      if (prev.relicState !== 'AVAILABLE' && next.relicState === 'AVAILABLE') {
        this.audio.play('sfx_relic_spawn', { worldPos: pos });
      } else if (prev.relicState === 'AVAILABLE' && next.relicState === 'ON_COOLDOWN') {
        this.audio.play('sfx_relic_pickup', { worldPos: pos });
      }
    }

    if (
      next.entityType === 'trap' &&
      next.deployableKind === 'burrow_trap' &&
      localEntityId !== null &&
      next.ownerEntityId === localEntityId &&
      !prev.isArmed &&
      next.isArmed
    ) {
      this.audio.play('sfx_lily_w_arm', { worldPos: pos });
    }

    if (
      next.entityType === 'monster' &&
      !next.isFogged &&
      !next.isDead &&
      next.monsterType !== 'vilemaw'
    ) {
      const patienceDropped =
        prev.patiencePct !== undefined &&
        next.patiencePct !== undefined &&
        prev.patiencePct > 0.01 &&
        next.patiencePct <= 0.01;
      const idleHpJump =
        next.targetEntityId === undefined &&
        prev.healthCurrent !== undefined &&
        next.healthCurrent !== undefined &&
        next.healthMax !== undefined &&
        next.healthMax > 0 &&
        next.healthCurrent - prev.healthCurrent >= next.healthMax * 0.14;
      if (patienceDropped || idleHpJump) {
        this.audio.play('sfx_mob_camp_reset', { worldPos: pos });
      }
    }

    if (next.isFogged || next.isDead) {
      this.stopImmolateLoop(next.id);
      this.spellAudio.stopIgnatiusRAudio(next.id);
      if (next.isFogged) this.stopRecallLoop(next.id, false);
      return;
    }

    if (!prev.isRecalling && next.isRecalling) {
      this.stopRecallLoop(next.id, false);
      const handle = this.audio.play('sfx_recall_channel', { worldPos: pos });
      if (handle) this.recallHandles.set(next.id, handle);
    } else if (prev.isRecalling && !next.isRecalling) {
      const completed =
        prev.recallDuration > 0 && prev.recallElapsed >= prev.recallDuration - 0.18;
      this.stopRecallLoop(next.id, !completed);
      this.audio.play(completed ? 'sfx_recall_complete' : 'sfx_recall_cancel', { worldPos: pos });
    } else if (next.isRecalling) {
      this.recallHandles.get(next.id)?.setWorldPos(pos);
    }

    if (prev.shieldCurrent > 0 && next.shieldCurrent <= 0) {
      this.audio.play('sfx_shield_break', { worldPos: pos });
    }

    if (next.championId === 'ignatius' && prev.castSlot === 'R' && next.castSlot !== 'R') {
      const completed = prev.castDuration > 0 && prev.castElapsed >= prev.castDuration - 0.12;
      if (!completed) {
        this.spellAudio.stopIgnatiusRAudio(next.id);
        this.audio.play('sfx_ignatius_r_cancel', { worldPos: pos });
      }
    }

    if (next.entityType === 'champion' && !isLocal && !prev.isInBush && next.isInBush) {
      this.audio.play('sfx_brush_crop_rustle', { worldPos: pos });
    }

    this.diffBadges(prev, next, pos);

    if (isLocal) {
      this.diffLocalChampion(prev, next, snap);
    }
  }

  private diffBadges(prev: TrackedEntity, next: TrackedEntity, pos: SpatialPoint2D): void {
    if (next.isImmolateBurning) {
      if (!this.immolateLoopHandles.has(next.id)) {
        const handle = this.audio.play('sfx_item_immolate_aura', { loop: true, worldPos: pos });
        if (handle) this.immolateLoopHandles.set(next.id, handle);
      } else {
        this.immolateLoopHandles.get(next.id)?.setWorldPos(pos);
      }
    } else {
      this.stopImmolateLoop(next.id);
    }

    if (!prev.badges.has('spellblade') && next.badges.has('spellblade')) {
      this.audio.play('sfx_item_spellblade_prime', { worldPos: pos });
    }
    if (!prev.badges.has('spell_shield') && next.badges.has('spell_shield')) {
      this.audio.play('sfx_item_spell_shield_arm', { worldPos: pos });
    }
    if (!prev.badges.has('smothering_ash') && next.badges.has('smothering_ash')) {
      this.audio.play('sfx_ignatius_p_ash', { worldPos: pos });
    }
    if (!prev.badges.has('lava_veil_shield') && next.badges.has('lava_veil_shield')) {
      this.audio.play('sfx_ignatius_w_shield', { worldPos: pos });
    }
    if (!prev.badges.has('infernal_quagmire_buff') && next.badges.has('infernal_quagmire_buff')) {
      this.audio.play('sfx_ignatius_r_surge', { worldPos: pos });
    }
    if (!prev.badges.has('slow_frost') && next.badges.has('slow_frost')) {
      this.audio.play('sfx_item_frost_slow', { worldPos: pos });
    }
    if (
      (!prev.badges.has('burning') && next.badges.has('burning')) ||
      (!prev.badges.has('burn_bleed') && next.badges.has('burn_bleed'))
    ) {
      this.audio.play('sfx_item_burn_curse', { worldPos: pos });
    }
    if (prev.badges.has('primal_harvest') && !next.badges.has('primal_harvest') && !next.isDead) {
      this.audio.play('sfx_primal_harvest_expire', { worldPos: pos });
    }
  }

  private diffLocalChampion(prev: TrackedEntity, next: TrackedEntity, snap: EntitySnapshot): void {
    if (prev.level !== undefined && next.level !== undefined && next.level > prev.level) {
      this.audio.play('sfx_level_up');
    }

    for (const slot of ['Q', 'W', 'E', 'R'] as const) {
      if (next.spellRanks[slot] > prev.spellRanks[slot]) {
        this.audio.play('sfx_spell_upgrade');
        break;
      }
    }

    if (
      next.isOnFountain &&
      snap.health &&
      (snap.health.current < snap.health.max - 2 ||
        (snap.mana && snap.mana.current < snap.mana.max - 2))
    ) {
      const now = this.nowMs();
      if (now - this.lastLocalFountainSoundAtMs >= 1400) {
        this.lastLocalFountainSoundAtMs = now;
        this.audio.play('sfx_fountain_heal');
      }
    }

    if (next.activePotionId && next.activePotionId !== prev.activePotionId) {
      this.audio.play('sfx_item_potion');
    }
    if (next.activeElixirId && next.activeElixirId !== prev.activeElixirId) {
      this.audio.play('sfx_item_elixir');
    }

    this.diffLocalInventory(prev, next);
  }

  private diffLocalInventory(prev: TrackedEntity, next: TrackedEntity): void {
    let tearEvolved = false;
    let manaStacked = false;
    let powerStacked = false;
    let fountainRefilled = false;
    let itemsAddedOrChanged = false;
    let itemsRemoved = false;

    for (const [slotIdx, currSlot] of next.inventoryBySlot.entries()) {
      const oldSlot = prev.inventoryBySlot.get(slotIdx);
      if (!oldSlot) {
        itemsAddedOrChanged = true;
        continue;
      }
      if (oldSlot.itemId !== currSlot.itemId) {
        itemsAddedOrChanged = true;
        if (isTearEvolutionTransition(oldSlot.itemId, currSlot.itemId)) {
          tearEvolved = true;
        }
      }
      if (
        next.isOnFountain &&
        isPotionItem(currSlot.itemId) &&
        currSlot.charges !== undefined &&
        oldSlot.charges !== undefined &&
        currSlot.charges > oldSlot.charges
      ) {
        fountainRefilled = true;
      }
      if (
        currSlot.stacks !== undefined &&
        oldSlot.stacks !== undefined &&
        currSlot.stacks > oldSlot.stacks
      ) {
        if (isTearStackItem(currSlot.itemId)) manaStacked = true;
        else if (isPowerStackItem(currSlot.itemId) && !isElixirItem(currSlot.itemId)) powerStacked = true;
      }
    }

    for (const [slotIdx] of prev.inventoryBySlot.entries()) {
      if (!next.inventoryBySlot.has(slotIdx)) {
        itemsRemoved = true;
      }
    }

    if (tearEvolved) this.audio.play('sfx_item_tear_evolve');
    if (fountainRefilled) this.audio.play('sfx_item_fountain_refill');
    if (manaStacked) this.audio.play('sfx_item_mana_stack');
    if (powerStacked) this.audio.play('sfx_item_power_stack');

    const shopAge = this.nowMs() - this.lastShopActionAtMs;
    if (shopAge <= 1500 && this.lastShopActionType) {
      if (this.lastShopActionType === 'undo' && (itemsAddedOrChanged || itemsRemoved)) {
        this.audio.play('sfx_shop_undo');
        this.lastShopActionType = null;
      } else if (this.lastShopActionType === 'sell' && itemsRemoved) {
        this.audio.play('sfx_shop_sell');
        this.lastShopActionType = null;
      } else if (this.lastShopActionType === 'buy' && itemsAddedOrChanged) {
        this.audio.play('sfx_shop_buy');
        this.lastShopActionType = null;
      }
    }
  }

  private playObjectiveExplode(objectiveId: string | undefined, pos: SpatialPoint2D): void {
    if (!objectiveId) return;
    if (objectiveId.includes('nexus')) {
      this.audio.play('sfx_obj_nexus_explode', { worldPos: pos });
    } else if (objectiveId.includes('inhibitor')) {
      this.audio.play('sfx_obj_inhibitor_explode', { worldPos: pos });
    } else if (objectiveId.includes('inner')) {
      this.audio.play('sfx_obj_inner_turret_explode', { worldPos: pos });
    } else if (objectiveId.includes('outer') || objectiveId.includes('turret')) {
      this.audio.play('sfx_obj_outer_turret_explode', { worldPos: pos });
    }
  }

  private stopWellLoop(entityId: number): void {
    const h = this.wellLoopHandles.get(entityId);
    if (h) {
      h.stop(0.2);
      this.wellLoopHandles.delete(entityId);
    }
  }

  private stopImmolateLoop(entityId: number): void {
    const h = this.immolateLoopHandles.get(entityId);
    if (h) {
      h.stop(0.2);
      this.immolateLoopHandles.delete(entityId);
    }
  }

  private stopRecallLoop(entityId: number, cancelFade: boolean): void {
    const h = this.recallHandles.get(entityId);
    if (h) {
      h.stop(cancelFade ? 0.12 : 0.05);
      this.recallHandles.delete(entityId);
    }
  }

  private cleanupMissingEntities(entityMap: ReadonlyMap<number, EntitySnapshot>): void {
    for (const [id, prev] of this.trackedEntities.entries()) {
      if (entityMap.has(id)) continue;
      this.stopWellLoop(id);
      this.stopImmolateLoop(id);
      this.spellAudio.stopEmoteLoop(id);
      this.spellAudio.stopIgnatiusRAudio(id);
      this.stopRecallLoop(id, false);
      if (this.trackedEntities.size > MAX_ENTITY_LOOKBACK || prev.entityType === 'pickup' || prev.entityType === 'trap') {
        this.trackedEntities.delete(id);
      }
    }
  }
}
