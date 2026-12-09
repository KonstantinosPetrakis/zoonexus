import {
  ALTAR_UNLOCK_TIME_SECONDS,
  ChampionScoreboardKda,
  ChatMessage,
  DamagePopupPacket,
  EntitySnapshot,
  HARVEST_VALLEY_CAMPS,
  MatchEndedPacket,
  MINION_WAVE_START_TIME_SECONDS,
  RewardPopupPacket,
  SnapshotPacket,
} from '@zoonexus/shared';
import { AnnouncerQueue } from './announcer_queue';
import { audioManager, AudioManager } from './audio_manager';
import type { SpatialPoint2D } from './audio_types';
import { musicController, MusicController } from './music_controller';
import { WorldAudioTracker } from './world_audio_tracker';

export interface GameAudioBridgeOptions {
  localTeam: 'blue' | 'red';
  localEntityId?: number;
  audio?: AudioManager;
  music?: MusicController;
  nowMs?: () => number;
}

interface TrackedKdaState {
  kills: number;
  deaths: number;
  team: 'blue' | 'red';
  isDead: boolean;
  killStreak: number;
  multiKillCount: number;
  lastKillAtMs: number;
}

interface TrackedObjectiveSummary {
  isDead: boolean;
  team?: 'blue' | 'red' | 'neutral';
  objectiveId?: string;
  healthCurrent?: number;
  respawnTimerRemainingMs?: number;
}

interface TrackedAltarOwner {
  controllingTeam?: 'blue' | 'red' | 'neutral';
}

const MULTIKILL_WINDOW_MS = 10_000;
const TIME_JUMP_SUPPRESS_SEC = 10;
const BASE_UNDER_ATTACK_COOLDOWN_MS = 20_000;
const MINIONS_WARNING_SECONDS = Math.max(10, MINION_WAVE_START_TIME_SECONDS - 30);

const BOSS_CAMP_DEF = Object.values(HARVEST_VALLEY_CAMPS).find(
  (c) => c.id === 'boss_vilemaw' || c.monsters.some((m) => m.type === 'vilemaw')
);

export class GameAudioBridge {
  private readonly localTeam: 'blue' | 'red';
  private localEntityId: number | null;
  private readonly audio: AudioManager;
  private readonly music: MusicController;
  private readonly announcer: AnnouncerQueue;
  private readonly worldTracker: WorldAudioTracker;
  private readonly nowMs: () => number;

  private readonly kdaByEntityId = new Map<number, TrackedKdaState>();
  private readonly objectivesById = new Map<number, TrackedObjectiveSummary>();
  private readonly altarsById = new Map<number, TrackedAltarOwner>();
  private readonly latestEntitiesById = new Map<number, EntitySnapshot>();

  private hasBaseline = false;
  private matchEnded = false;
  private firstBloodAwarded = false;
  private prevGameTimeSeconds = 0;
  private nextBossRespawnAtGameTime = BOSS_CAMP_DEF?.initialSpawnSeconds ?? 180;
  private bossAliveAnnounced = false;
  private lastBossSlainHandledAtMs = -Infinity;
  private lastBaseUnderAttackAtMs = -Infinity;

  constructor(options: GameAudioBridgeOptions) {
    this.localTeam = options.localTeam;
    this.localEntityId = options.localEntityId ?? null;
    this.audio = options.audio ?? audioManager;
    this.music = options.music ?? musicController;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.announcer = new AnnouncerQueue(this.audio, this.nowMs);
    this.worldTracker = new WorldAudioTracker(this.audio, this.nowMs);
  }

  public startMatchAudio(): void {
    this.music.enterMatch();
    this.audio.preloadClips([
      'ann_welcome',
      'ann_minions_30s',
      'ann_minions_spawn',
      'ann_first_blood',
      'ann_you_slain',
      'ann_you_slain_enemy',
      'sfx_move_click',
      'sfx_attack_click',
      'sfx_shop_open',
      'sfx_shop_close',
      'sfx_shop_buy',
      'sfx_gold_earn',
      'sfx_level_up',
      'sfx_spell_upgrade',
      'sfx_turret_fire',
      'sfx_turret_hit',
      'sfx_minion_melee_atk',
      'sfx_minion_death',
    ]);
  }

  public setLocalEntityId(entityId: number): void {
    this.localEntityId = entityId;
  }

  public setListenerPosition(pos: SpatialPoint2D): void {
    this.audio.setListenerPosition(pos);
  }

  public onLocalMoveClick(): void {
    this.audio.play('sfx_move_click');
  }

  public onLocalAttackClick(): void {
    this.audio.play('sfx_attack_click');
  }

  public onLocalUnitInspect(): void {
    this.audio.play('sfx_unit_inspect');
  }

  public onLocalCastBlocked(): void {
    this.worldTracker.notifyLocalSpellBlocked();
  }

  public onLocalBushChange(inBush: boolean): void {
    this.worldTracker.notifyLocalBushTransition(inBush);
  }

  public onShopOpenChange(isOpen: boolean): void {
    this.audio.play(isOpen ? 'sfx_shop_open' : 'sfx_shop_close');
  }

  public onShopIntent(action: 'buy' | 'sell' | 'undo'): void {
    this.worldTracker.markLocalShopIntent(action);
  }

  public onShopError(): void {
    this.audio.play('sfx_ui_error_blocked');
  }

  public onSnapshot(snapshot: SnapshotPacket): void {
    this.latestEntitiesById.clear();
    for (const ent of snapshot.entities) {
      this.latestEntitiesById.set(ent.id, ent);
      if (ent.isLocalPlayer) {
        this.localEntityId = ent.id;
      }
    }

    const currGameTime = snapshot.gameTimeSeconds ?? this.prevGameTimeSeconds;
    const isJump =
      !this.hasBaseline ||
      Math.abs(currGameTime - this.prevGameTimeSeconds) > TIME_JUMP_SUPPRESS_SEC;

    this.worldTracker.processSnapshot(snapshot, this.localEntityId, this.localTeam, isJump);

    if (this.matchEnded) {
      this.prevGameTimeSeconds = currGameTime;
      return;
    }

    if (isJump) {
      this.syncAnnouncerBaseline(snapshot, currGameTime);
      this.hasBaseline = true;
      this.prevGameTimeSeconds = currGameTime;
      return;
    }

    this.processTimeThresholds(this.prevGameTimeSeconds, currGameTime);
    this.processObjectivesAndAltars(snapshot.entities, currGameTime);
    this.processScoreboardAndKills(snapshot);

    this.prevGameTimeSeconds = currGameTime;
  }

  public onDamagePopup(popup: DamagePopupPacket): void {
    if (this.matchEnded) return;
    this.worldTracker.handleDamagePopup(popup, this.latestEntitiesById);
  }

  public onRewardPopup(popup: RewardPopupPacket): void {
    if (this.matchEnded) return;
    if (
      this.localEntityId !== null &&
      popup.entityId === this.localEntityId &&
      popup.gold !== undefined &&
      popup.gold > 0
    ) {
      this.audio.play('sfx_gold_earn');
    }
  }

  public onSystemChat(message: ChatMessage): void {
    if (this.matchEnded || message.senderName !== 'System') return;
    if (message.text.includes('VILEMAW HAS BEEN SLAIN BY ')) {
      const slayerMatch = /SLAIN BY (BLUE|RED)/i.exec(message.text);
      if (!slayerMatch) return;
      const slayerTeam = slayerMatch[1]!.toLowerCase() as 'blue' | 'red';
      this.triggerBossSlainAnnouncement(slayerTeam === this.localTeam, this.prevGameTimeSeconds);
    }
  }

  public onMatchEnded(payload: MatchEndedPacket): void {
    if (this.matchEnded) return;
    this.matchEnded = true;
    const isVictory = payload.winningTeam === this.localTeam;
    this.audio.play('sfx_obj_nexus_explode', { worldPos: payload.nexusPosition, bypassCooldown: true });
    this.worldTracker.dispose();
    this.music.playMatchEndStinger(isVictory);
    this.announcer.enqueue(isVictory ? 'ann_victory' : 'ann_defeat');
  }

  public dispose(): void {
    this.announcer.clear();
    this.worldTracker.dispose();
    this.latestEntitiesById.clear();
    this.kdaByEntityId.clear();
    this.objectivesById.clear();
    this.altarsById.clear();
    this.audio.setListenerPosition(null);
    this.audio.setMusicDucked(false);
    this.audio.stopAllSfx(0.15);
  }

  private syncAnnouncerBaseline(snapshot: SnapshotPacket, gameTime: number): void {
    this.kdaByEntityId.clear();
    this.objectivesById.clear();
    this.altarsById.clear();

    const champDeadById = new Map<number, boolean>();
    let totalKills = 0;
    let vilemawAlive = false;

    for (const ent of snapshot.entities) {
      if (ent.entityType === 'champion') {
        champDeadById.set(ent.id, Boolean(ent.isDead));
      } else if (ent.entityType === 'objective') {
        this.objectivesById.set(ent.id, {
          isDead: Boolean(ent.isDead),
          team: ent.team,
          objectiveId: ent.objectiveId,
          healthCurrent: ent.health?.current,
          respawnTimerRemainingMs: ent.respawnTimerRemainingMs,
        });
      } else if (ent.entityType === 'altar') {
        this.altarsById.set(ent.id, { controllingTeam: ent.controllingTeam });
      } else if (ent.entityType === 'monster' && ent.monsterType === 'vilemaw' && !ent.isDead) {
        vilemawAlive = true;
      }
    }

    if (snapshot.scoreboardKda) {
      for (const kda of snapshot.scoreboardKda) {
        totalKills += kda.kills;
        this.kdaByEntityId.set(kda.entityId, {
          kills: kda.kills,
          deaths: kda.deaths,
          team: kda.team,
          isDead: champDeadById.get(kda.entityId) ?? false,
          killStreak: 0,
          multiKillCount: 0,
          lastKillAtMs: -Infinity,
        });
      }
    }
    this.firstBloodAwarded = totalKills > 0;
    this.bossAliveAnnounced = vilemawAlive || gameTime >= (BOSS_CAMP_DEF?.initialSpawnSeconds ?? 180);
  }

  private processTimeThresholds(prevSec: number, currSec: number): void {
    if (prevSec < 5 && currSec >= 5) this.announcer.enqueue('ann_welcome');
    if (prevSec < MINIONS_WARNING_SECONDS && currSec >= MINIONS_WARNING_SECONDS) this.announcer.enqueue('ann_minions_30s');
    if (prevSec < MINION_WAVE_START_TIME_SECONDS && currSec >= MINION_WAVE_START_TIME_SECONDS) this.announcer.enqueue('ann_minions_spawn');
    if (prevSec < ALTAR_UNLOCK_TIME_SECONDS && currSec >= ALTAR_UNLOCK_TIME_SECONDS) this.announcer.enqueue('ann_wells_unlock');
    if (!this.bossAliveAnnounced && prevSec < this.nextBossRespawnAtGameTime && currSec >= this.nextBossRespawnAtGameTime) {
      this.bossAliveAnnounced = true;
      this.announcer.enqueue('ann_boss_spawn');
    }
  }

  private processObjectivesAndAltars(entities: readonly EntitySnapshot[], currGameTime: number): void {
    for (const ent of entities) {
      if (ent.entityType === 'objective') {
        const prev = this.objectivesById.get(ent.id);
        const isDead = Boolean(ent.isDead);
        if (prev) {
          const isAlly = ent.team === this.localTeam;
          const isTurret = Boolean(ent.objectiveId?.includes('turret'));
          const isInhib = Boolean(ent.objectiveId?.includes('inhibitor'));
          const isNexus = Boolean(ent.objectiveId?.includes('nexus'));

          if (!prev.isDead && isDead) {
            if (isTurret) this.announcer.enqueue(isAlly ? 'ann_turret_ally_down' : 'ann_turret_enemy_down');
            else if (isInhib) this.announcer.enqueue(isAlly ? 'ann_inhib_ally_down' : 'ann_inhib_enemy_down');
          } else if (prev.isDead && !isDead && isInhib) {
            this.announcer.enqueue(isAlly ? 'ann_inhib_respawned_ally' : 'ann_inhib_respawned_enemy');
          } else if (
            isDead &&
            isInhib &&
            prev.respawnTimerRemainingMs !== undefined &&
            ent.respawnTimerRemainingMs !== undefined &&
            prev.respawnTimerRemainingMs > 15_000 &&
            ent.respawnTimerRemainingMs <= 15_000 &&
            ent.respawnTimerRemainingMs > 0
          ) {
            this.announcer.enqueue(isAlly ? 'ann_inhib_respawning_ally' : 'ann_inhib_respawning_enemy');
          }

          if (
            isAlly &&
            (isInhib || isNexus) &&
            !isDead &&
            prev.healthCurrent !== undefined &&
            ent.health?.current !== undefined &&
            ent.health.current < prev.healthCurrent
          ) {
            const now = this.nowMs();
            if (now - this.lastBaseUnderAttackAtMs >= BASE_UNDER_ATTACK_COOLDOWN_MS) {
              this.lastBaseUnderAttackAtMs = now;
              this.announcer.enqueue('ann_base_under_attack');
            }
          }
        }
        this.objectivesById.set(ent.id, {
          isDead,
          team: ent.team,
          objectiveId: ent.objectiveId,
          healthCurrent: ent.health?.current,
          respawnTimerRemainingMs: ent.respawnTimerRemainingMs,
        });
      } else if (ent.entityType === 'altar') {
        const prev = this.altarsById.get(ent.id);
        if (
          prev &&
          ent.controllingTeam &&
          ent.controllingTeam !== 'neutral' &&
          prev.controllingTeam !== ent.controllingTeam
        ) {
          this.announcer.enqueue(
            ent.controllingTeam === this.localTeam ? 'ann_well_ally_cap' : 'ann_well_enemy_cap'
          );
        }
        this.altarsById.set(ent.id, { controllingTeam: ent.controllingTeam });
      } else if (ent.entityType === 'monster' && ent.monsterType === 'vilemaw' && ent.isDead) {
        this.triggerBossSlainAnnouncementFromVisible(entities, currGameTime);
      }
    }
  }

  private triggerBossSlainAnnouncementFromVisible(
    entities: readonly EntitySnapshot[],
    currGameTime: number
  ): void {
    const allyHasBuff = entities.some(
      (e) =>
        e.entityType === 'champion' &&
        e.team === this.localTeam &&
        e.statusEffects?.activeBadges?.some((b) => b.id === 'primal_harvest')
    );
    this.triggerBossSlainAnnouncement(allyHasBuff, currGameTime);
  }

  private triggerBossSlainAnnouncement(allySlain: boolean, currGameTime: number): void {
    const now = this.nowMs();
    if (now - this.lastBossSlainHandledAtMs < 4000) return;
    this.lastBossSlainHandledAtMs = now;
    this.bossAliveAnnounced = false;
    this.nextBossRespawnAtGameTime = currGameTime + (BOSS_CAMP_DEF?.respawnSeconds ?? 180);
    this.announcer.enqueue(allySlain ? 'ann_boss_ally_slain' : 'ann_boss_enemy_slain');
  }

  private processScoreboardAndKills(snapshot: SnapshotPacket): void {
    const kdaList = snapshot.scoreboardKda;
    if (!kdaList || kdaList.length === 0) return;

    const champDeadById = new Map<number, boolean>();
    for (const ent of snapshot.entities) {
      if (ent.entityType === 'champion') {
        champDeadById.set(ent.id, Boolean(ent.isDead));
      }
    }

    const killers: { entry: ChampionScoreboardKda; state: TrackedKdaState }[] = [];
    const victims: { entry: ChampionScoreboardKda; prevStreak: number }[] = [];
    let blueKillsDelta = 0;
    let redKillsDelta = 0;

    for (const kda of kdaList) {
      let tracked = this.kdaByEntityId.get(kda.entityId);
      const isDead = champDeadById.get(kda.entityId) ?? tracked?.isDead ?? false;
      if (!tracked) {
        tracked = {
          kills: kda.kills,
          deaths: kda.deaths,
          team: kda.team,
          isDead,
          killStreak: kda.kills,
          multiKillCount: 0,
          lastKillAtMs: -Infinity,
        };
        this.kdaByEntityId.set(kda.entityId, tracked);
        continue;
      }

      const killDelta = kda.kills - tracked.kills;
      const deathDelta = kda.deaths - tracked.deaths;

      if (killDelta > 0) {
        if (kda.team === 'blue') blueKillsDelta += killDelta;
        else redKillsDelta += killDelta;
        tracked.killStreak += killDelta;
        const now = this.nowMs();
        tracked.multiKillCount =
          now - tracked.lastKillAtMs <= MULTIKILL_WINDOW_MS
            ? tracked.multiKillCount + killDelta
            : killDelta;
        tracked.lastKillAtMs = now;
        killers.push({ entry: kda, state: tracked });
      }

      if (deathDelta > 0) {
        const prevStreak = tracked.killStreak;
        tracked.killStreak = 0;
        tracked.multiKillCount = 0;
        victims.push({ entry: kda, prevStreak });
      }

      tracked.kills = kda.kills;
      tracked.deaths = kda.deaths;
      tracked.isDead = isDead;
    }

    if (victims.length === 0 && killers.length === 0) return;
    const hadFirstBlood = !this.firstBloodAwarded && (blueKillsDelta > 0 || redKillsDelta > 0);
    if (hadFirstBlood) {
      this.firstBloodAwarded = true;
      this.announcer.enqueue('ann_first_blood');
    }

    for (const victim of victims) {
      const opposingKillsDelta =
        victim.entry.team === 'blue' ? redKillsDelta : blueKillsDelta;
      if (opposingKillsDelta <= 0) {
        this.announcer.enqueue('ann_executed');
        continue;
      }

      if (victim.prevStreak >= 3) {
        this.announcer.enqueue('ann_shutdown');
      }

      const localKilled = killers.some(
        (k) => this.localEntityId !== null && k.entry.entityId === this.localEntityId
      );
      if (this.localEntityId !== null && victim.entry.entityId === this.localEntityId) {
        this.announcer.enqueue('ann_you_slain');
      } else if (victim.entry.team === this.localTeam) {
        this.announcer.enqueue('ann_ally_slain');
      } else if (localKilled) {
        this.announcer.enqueue('ann_you_slain_enemy');
      } else if (!hadFirstBlood) {
        this.announcer.enqueue('ann_enemy_slain');
      }
    }

    for (const killer of killers) {
      const isAlly = killer.entry.team === this.localTeam;
      if (killer.state.multiKillCount >= 3) {
        this.announcer.enqueue(isAlly ? 'ann_triple_kill_ally' : 'ann_triple_kill_enemy');
      } else if (killer.state.multiKillCount === 2) {
        this.announcer.enqueue(isAlly ? 'ann_double_kill_ally' : 'ann_double_kill_enemy');
      }
    }

    // Check Ace (all enemy champions dead simultaneously right after a victim died)
    if (victims.some((v) => v.entry.team !== this.localTeam)) {
      const enemies = Array.from(this.kdaByEntityId.values()).filter((s) => s.team !== this.localTeam);
      if (enemies.length > 0 && enemies.every((e) => e.isDead)) {
        this.announcer.enqueue('ann_ace');
      }
    }
  }
}
