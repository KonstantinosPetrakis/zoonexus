import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntitySnapshot, SnapshotPacket } from '@zoonexus/shared';
import { GameAudioBridge } from '../../src/audio/game_audio_bridge';
import { MusicController } from '../../src/audio/music_controller';
import { createDefaultTestAudioSettings, createFakeAudioEnv } from './audio_test_helpers';

function makeEntity(partial: Partial<EntitySnapshot> & { id: number; entityType: EntitySnapshot['entityType'] }): EntitySnapshot {
  return {
    position: { x: 0, y: 0, z: 0 },
    facingAngle: 0,
    velocity: { x: 0, z: 0 },
    ...partial,
  };
}

function makeSnapshot(partial: Partial<SnapshotPacket> = {}): SnapshotPacket {
  return {
    tick: 1,
    serverTime: 1000,
    lastProcessedCommandSeq: 0,
    entities: [],
    ...partial,
  };
}

describe('GameAudioBridge & Zero-Leak FoW Audio', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('suppresses spurious baseline & >10s practice-mode time jumps and triggers canonical match thresholds', () => {
    const env = createFakeAudioEnv();
    const mgr = env.createManager();
    const music = new MusicController(mgr);
    const playSpy = vi.spyOn(mgr, 'play');
    const bridge = new GameAudioBridge({
      localTeam: 'blue',
      localEntityId: 1,
      audio: mgr,
      music,
      nowMs: () => Date.now(),
    });

    bridge.startMatchAudio();
    expect(playSpy).toHaveBeenCalledWith('mus_main_game', expect.any(Object));
    playSpy.mockClear();

    // First snapshot establishes baseline without firing pre-existing match events
    bridge.onSnapshot(makeSnapshot({ gameTimeSeconds: 0 }));
    expect(playSpy).not.toHaveBeenCalled();

    // Practice-mode >10s skip suppresses intermediate thresholds
    bridge.onSnapshot(makeSnapshot({ gameTimeSeconds: 100 }));
    expect(playSpy).not.toHaveBeenCalled();

    // Incremental tick crossing ALTAR_UNLOCK_TIME_SECONDS (180s) -> both wells unlock & boss spawn
    bridge.onSnapshot(makeSnapshot({ gameTimeSeconds: 179.5 }));
    bridge.onSnapshot(makeSnapshot({ gameTimeSeconds: 180.1 }));
    expect(playSpy).toHaveBeenCalledWith('ann_wells_unlock', expect.any(Object));
    bridge.dispose();
    mgr.dispose();
  });

  it('strictly obeys Zero-Leak FoW for wells, Lily W traps, and fogged units', () => {
    const env = createFakeAudioEnv();
    const mgr = env.createManager();
    const music = new MusicController(mgr);
    const playSpy = vi.spyOn(mgr, 'play');
    const bridge = new GameAudioBridge({
      localTeam: 'blue',
      localEntityId: 1,
      audio: mgr,
      music,
      nowMs: () => Date.now(),
    });

    // Baseline
    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 181,
        entities: [
          makeEntity({ id: 1, entityType: 'champion', championId: 'lily', team: 'blue', isLocalPlayer: true }),
          makeEntity({
            id: 20,
            entityType: 'altar',
            isFogged: true,
            altarState: 'UNLOCKED',
            controllingTeam: 'neutral',
            position: { x: 0, y: 0, z: 12 },
          }),
          makeEntity({
            id: 30,
            entityType: 'trap',
            deployableKind: 'burrow_trap',
            ownerEntityId: 2, // Enemy/other owner
            isArmed: false,
            isFogged: false,
          }),
          makeEntity({
            id: 31,
            entityType: 'trap',
            deployableKind: 'burrow_trap',
            ownerEntityId: 1, // Local owner
            isArmed: false,
            isFogged: false,
          }),
        ],
      })
    );
    playSpy.mockClear();

    // Fogged altar cannot trigger capture loop; enemy trap arming never triggers sfx_lily_w_arm; owner trap arming does!
    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 181.1,
        entities: [
          makeEntity({ id: 1, entityType: 'champion', championId: 'lily', team: 'blue', isLocalPlayer: true }),
          makeEntity({
            id: 20,
            entityType: 'altar',
            isFogged: true,
            altarState: 'CAPTURING',
            altarCapturingTeam: 'red',
            controllingTeam: 'neutral',
            position: { x: 0, y: 0, z: 12 },
          }),
          makeEntity({
            id: 30,
            entityType: 'trap',
            deployableKind: 'burrow_trap',
            ownerEntityId: 2,
            isArmed: true,
            isFogged: false,
          }),
          makeEntity({
            id: 31,
            entityType: 'trap',
            deployableKind: 'burrow_trap',
            ownerEntityId: 1,
            isArmed: true,
            isFogged: false,
          }),
        ],
      })
    );

    const playedClips = playSpy.mock.calls.map((c) => c[0]);
    expect(playedClips).not.toContain('sfx_well_capture_loop');
    expect(playedClips.filter((c) => c === 'sfx_lily_w_arm')).toHaveLength(1);

    // Reveal altar while capturing -> starts loop; contest -> plays sfx_well_contest
    playSpy.mockClear();
    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 181.2,
        entities: [
          makeEntity({ id: 1, entityType: 'champion', championId: 'lily', team: 'blue', isLocalPlayer: true }),
          makeEntity({
            id: 20,
            entityType: 'altar',
            isFogged: false,
            altarState: 'CAPTURING',
            altarCapturingTeam: null,
            controllingTeam: 'neutral',
            position: { x: 0, y: 0, z: 12 },
          }),
        ],
      })
    );
    expect(playSpy).toHaveBeenCalledWith('sfx_well_capture_loop', expect.any(Object));
    expect(playSpy).toHaveBeenCalledWith('sfx_well_contest', expect.any(Object));

    bridge.dispose();
    mgr.dispose();
  });

  it('derives First Blood, kills, Shutdown, Execute, Ace, and Bramblehorn slain announcements cleanly', () => {
    let now = 5000;
    const env = createFakeAudioEnv(createDefaultTestAudioSettings(), 1);
    const mgr = env.createManager();
    const music = new MusicController(mgr);
    const enqueued: string[] = [];
    vi.spyOn(mgr, 'play').mockImplementation((clipId) => {
      enqueued.push(clipId);
      return null;
    });

    const bridge = new GameAudioBridge({
      localTeam: 'blue',
      localEntityId: 1,
      audio: mgr,
      music,
      nowMs: () => now,
    });

    // Baseline 1v1
    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 20,
        scoreboardKda: [
          { entityId: 1, playerId: 'p1', playerName: 'A', championId: 'kikicha', team: 'blue', kills: 0, deaths: 0, assists: 0, minionKills: 0, monsterKills: 0 },
          { entityId: 2, playerId: 'p2', playerName: 'B', championId: 'ignatius', team: 'red', kills: 0, deaths: 0, assists: 0, minionKills: 0, monsterKills: 0 },
        ],
      })
    );

    // First blood + local kill + enemy Ace
    now += 100;
    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 21,
        entities: [
          makeEntity({ id: 1, entityType: 'champion', team: 'blue', isDead: false }),
          makeEntity({ id: 2, entityType: 'champion', team: 'red', isDead: true }),
        ],
        scoreboardKda: [
          { entityId: 1, playerId: 'p1', playerName: 'A', championId: 'kikicha', team: 'blue', kills: 1, deaths: 0, assists: 0, minionKills: 0, monsterKills: 0 },
          { entityId: 2, playerId: 'p2', playerName: 'B', championId: 'ignatius', team: 'red', kills: 0, deaths: 1, assists: 0, minionKills: 0, monsterKills: 0 },
        ],
      })
    );
    vi.runAllTimers();
    expect(enqueued).toEqual(
      expect.arrayContaining(['ann_first_blood', 'ann_you_slain_enemy', 'ann_ace'])
    );

    // Local death (Execute: enemy kill count unchanged, small delta <= 10s so not treated as time jump)
    enqueued.length = 0;
    now += 5_000;
    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 26,
        entities: [
          makeEntity({ id: 1, entityType: 'champion', team: 'blue', isDead: true }),
          makeEntity({ id: 2, entityType: 'champion', team: 'red', isDead: false }),
        ],
        scoreboardKda: [
          { entityId: 1, playerId: 'p1', playerName: 'A', championId: 'kikicha', team: 'blue', kills: 1, deaths: 1, assists: 0, minionKills: 0, monsterKills: 0 },
          { entityId: 2, playerId: 'p2', playerName: 'B', championId: 'ignatius', team: 'red', kills: 0, deaths: 1, assists: 0, minionKills: 0, monsterKills: 0 },
        ],
      })
    );
    vi.runAllTimers();
    expect(enqueued).toContain('ann_executed');

    // System chat Bramblehorn slain by blue -> ann_boss_ally_slain
    enqueued.length = 0;
    bridge.onSystemChat({
      id: 'sys1',
      senderName: 'System',
      team: 'all',
      text: '👑 VILEMAW HAS BEEN SLAIN BY BLUE!',
      timestamp: now,
    });
    expect(enqueued).toContain('ann_boss_ally_slain');

    // Match end stinger + victory
    enqueued.length = 0;
    bridge.onMatchEnded({
      winningTeam: 'blue',
      gameTimeSeconds: 900,
      nexusPosition: { x: 40, z: 0 },
      stats: [],
    });
    expect(enqueued).toContain('sfx_obj_nexus_explode');
    expect(enqueued).toContain('mus_stinger_victory');
    expect(enqueued).toContain('ann_victory');

    bridge.dispose();
    mgr.dispose();
  });

  it('pitch-shifts lesser jungle variants, detects camp reset, suppresses lily_e heal SFX, and confirms shop buys', () => {
    const env = createFakeAudioEnv();
    const mgr = env.createManager();
    const music = new MusicController(mgr);
    const playSpy = vi.spyOn(mgr, 'play');
    const bridge = new GameAudioBridge({
      localTeam: 'blue',
      localEntityId: 1,
      audio: mgr,
      music,
      nowMs: () => 5000,
    });

    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 90,
        entities: [
          makeEntity({
            id: 1,
            entityType: 'champion',
            championId: 'lily',
            team: 'blue',
            isLocalPlayer: true,
            inventory: [],
          }),
          makeEntity({
            id: 50,
            entityType: 'monster',
            monsterType: 'small_golem',
            patiencePct: 0.7,
            health: { current: 200, max: 400 },
            position: { x: 2, y: 0, z: 2 },
          }),
        ],
      })
    );
    playSpy.mockClear();

    bridge.onShopIntent('buy');
    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 90.1,
        entities: [
          makeEntity({
            id: 1,
            entityType: 'champion',
            championId: 'lily',
            team: 'blue',
            isLocalPlayer: true,
            inventory: [{ slotIndex: 0, itemId: '1001', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 }],
          }),
          makeEntity({
            id: 50,
            entityType: 'monster',
            monsterType: 'small_golem',
            patiencePct: 0,
            health: { current: 200, max: 400 },
            position: { x: 2, y: 0, z: 2 },
          }),
        ],
        meleeHits: [
          { attackerId: 50, targetPos: { x: 0, z: 0 }, isCrit: false },
        ],
        spellEvents: [
          { type: 'self_buff_burst', spellId: 'lily_e', entityId: 1, position: { x: 0, z: 0 } },
          { type: 'heal_cast', casterId: 1, casterPos: { x: 0, z: 0 }, healedTargets: [] },
        ],
      })
    );

    expect(playSpy).toHaveBeenCalledWith(
      'sfx_mob_scarecrow_atk',
      expect.objectContaining({ playbackRate: 1.17 })
    );
    expect(playSpy).toHaveBeenCalledWith('sfx_mob_camp_reset', expect.any(Object));
    expect(playSpy).toHaveBeenCalledWith('sfx_lily_e_hop_land', expect.any(Object));
    expect(playSpy).not.toHaveBeenCalledWith('sfx_sum_heal', expect.any(Object));
    expect(playSpy).toHaveBeenCalledWith('sfx_shop_buy');

    bridge.onShopError();
    expect(playSpy).toHaveBeenCalledWith('sfx_ui_error_blocked');

    bridge.dispose();
    mgr.dispose();
  });

  it('gates immolate loop on active burning, plays hydra SFX only on active cleave, and stops Ignatius W/R loops on zone_end', async () => {
    const env = createFakeAudioEnv();
    const mgr = env.createManager();
    await mgr.loadBuffer('sfx_item_immolate_aura');
    await mgr.loadBuffer('sfx_item_hydra_active');
    await mgr.loadBuffer('sfx_ignatius_w_zone_loop');
    await mgr.loadBuffer('sfx_ignatius_r_channel');
    const playSpy = vi.spyOn(mgr, 'play');
    const music = new MusicController(mgr);
    const bridge = new GameAudioBridge({
      localTeam: 'blue',
      localEntityId: 1,
      audio: mgr,
      music,
      nowMs: () => 5000,
    });

    // Baseline with immolate badge ONLY (not burning) -> must NOT start sfx_item_immolate_aura
    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 10,
        entities: [
          makeEntity({
            id: 1,
            entityType: 'champion',
            championId: 'ignatius',
            team: 'blue',
            isLocalPlayer: true,
            statusEffects: { activeBadges: [{ id: 'immolate' }] },
          }),
        ],
      })
    );
    playSpy.mockClear();

    // Still not burning, plus passive cleave_tiamat / cleave_titanic -> no immolate loop, no hydra active SFX
    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 10.1,
        entities: [
          makeEntity({
            id: 1,
            entityType: 'champion',
            championId: 'ignatius',
            team: 'blue',
            isLocalPlayer: true,
            statusEffects: { activeBadges: [{ id: 'immolate' }] },
          }),
        ],
        spellEvents: [
          { type: 'item_active_vfx', casterId: 1, behaviorId: 'cleave_tiamat', isActive: false, position: { x: 0, yVisual: 0, z: 0 } },
          { type: 'item_active_vfx', casterId: 1, behaviorId: 'cleave_titanic', isActive: false, position: { x: 0, yVisual: 0, z: 0 } },
        ],
      })
    );
    expect(playSpy).not.toHaveBeenCalledWith('sfx_item_immolate_aura', expect.any(Object));
    expect(playSpy).not.toHaveBeenCalledWith('sfx_item_hydra_active', expect.any(Object));

    // Active burning + active crescent cleave -> plays hydra active; W & R start
    playSpy.mockClear();
    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 10.2,
        entities: [
          makeEntity({
            id: 1,
            entityType: 'champion',
            championId: 'ignatius',
            team: 'blue',
            isLocalPlayer: true,
            statusEffects: { activeBadges: [{ id: 'immolate' }], isImmolateBurning: true },
          }),
        ],
        animationEvents: [{ entityId: 1, trigger: 'cast_r' }],
        spellEvents: [
          { type: 'item_active_vfx', casterId: 1, behaviorId: 'active_crescent_tiamat', isActive: true, position: { x: 0, yVisual: 0, z: 0 } },
          { type: 'item_active_vfx', casterId: 1, behaviorId: 'cleave_titanic', isActive: true, position: { x: 0, yVisual: 0, z: 0 } },
          { type: 'zone_start', id: 701, casterId: 1, position: { x: 0, yVisual: 0, z: 0 }, radius: 4, duration: 2.5, spellId: 'ignatius_w' },
          { type: 'zone_start', id: 702, casterId: 1, position: { x: 0, yVisual: 0, z: 0 }, radius: 5, duration: 2.5, spellId: 'ignatius_r' },
        ],
      })
    );
    expect(playSpy).toHaveBeenCalledWith('sfx_item_immolate_aura', expect.objectContaining({ loop: true }));
    expect(playSpy).toHaveBeenCalledWith('sfx_item_hydra_active', expect.any(Object));
    expect(playSpy).toHaveBeenCalledWith('sfx_ignatius_w_zone_loop', expect.objectContaining({ loop: true }));
    expect(playSpy).toHaveBeenCalledWith('sfx_ignatius_r_channel', expect.any(Object));
    const startedLoopsAndChannels = env.sources.slice();

    // Stop burning + zone_end for W and R -> all 3 loops/channels stop cleanly after fade-out
    bridge.onSnapshot(
      makeSnapshot({
        gameTimeSeconds: 12.7,
        entities: [
          makeEntity({
            id: 1,
            entityType: 'champion',
            championId: 'ignatius',
            team: 'blue',
            isLocalPlayer: true,
            statusEffects: { activeBadges: [{ id: 'immolate' }], isImmolateBurning: false },
          }),
        ],
        spellEvents: [
          { type: 'zone_end', id: 701, spellId: 'ignatius_w' },
          { type: 'zone_end', id: 702, spellId: 'ignatius_r' },
        ],
      })
    );
    vi.advanceTimersByTime(300);
    // One-shots (sfx_item_hydra_active, sfx_ignatius_r_aura) may remain unended in fake AudioBufferSourceNode,
    // while the 3 continuous loops/channels (immolate, ignatius_w, ignatius_r_channel) must all be stopped.
    expect(startedLoopsAndChannels.filter((s) => s.stopped)).toHaveLength(3);
    expect(mgr.getActiveCount()).toBe(2);

    bridge.dispose();
    mgr.dispose();
  });
});
