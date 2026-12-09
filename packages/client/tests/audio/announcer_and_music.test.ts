import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnnouncerQueue } from '../../src/audio/announcer_queue';
import { MusicController } from '../../src/audio/music_controller';
import { RoomAudioController } from '../../src/audio/room_audio_controller';
import { AudioManager } from '../../src/audio/audio_manager';
import { createDefaultTestAudioSettings, createFakeAudioEnv } from './audio_test_helpers';

describe('AnnouncerQueue, MusicController & RoomAudioController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('queues announcer clips FIFO, ducks music, deduplicates tail, and supersedes minor clips on match end', async () => {
    const env = createFakeAudioEnv(createDefaultTestAudioSettings(), 2);
    const mgr = env.createManager();
    await mgr.loadBuffer('ann_first_blood');
    await mgr.loadBuffer('ann_turret_enemy_down');
    await mgr.loadBuffer('ann_victory');

    const duckSpy = vi.spyOn(mgr, 'setMusicDucked');
    const playSpy = vi.spyOn(mgr, 'play');
    const queue = new AnnouncerQueue(mgr, () => Date.now());

    queue.enqueue('ann_first_blood');
    queue.enqueue('ann_turret_enemy_down');
    queue.enqueue('ann_turret_enemy_down'); // duplicate tail ignored
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenLastCalledWith('ann_first_blood', expect.any(Object));
    expect(duckSpy).toHaveBeenLastCalledWith(true);

    // Enqueue another normal clip then victory -> victory supersedes normal queued clips while ann_first_blood is already playing
    queue.enqueue('ann_welcome');
    queue.enqueue('ann_victory');
    expect(queue.getPendingCount()).toBe(1);

    // Natural end of ann_first_blood
    env.sources[0]?.onended?.(new Event('ended'));
    vi.advanceTimersByTime(185);
    expect(playSpy).toHaveBeenLastCalledWith('ann_victory', expect.any(Object));

    env.sources[1]?.onended?.(new Event('ended'));
    vi.advanceTimersByTime(185);
    expect(duckSpy).toHaveBeenLastCalledWith(false);
    queue.clear();
    mgr.dispose();
  });

  it('drains AnnouncerQueue safely in headless environments without AudioContext', () => {
    const headlessMgr = new AudioManager({
      createContext: () => null,
      getInitialAudioSettings: () => createDefaultTestAudioSettings(),
      subscribeSettings: () => () => {},
    });
    const queue = new AnnouncerQueue(headlessMgr, () => Date.now());
    queue.enqueue('ann_welcome');
    queue.enqueue('ann_minions_spawn');
    vi.advanceTimersByTime(50);
    expect(queue.getPendingCount()).toBe(0);
    headlessMgr.dispose();
  });

  it('manages MusicController phase transitions and jumps mus_champ_select to duration - 5s when locked', async () => {
    const env = createFakeAudioEnv(createDefaultTestAudioSettings(), 42);
    const mgr = env.createManager();
    await mgr.loadBuffer('mus_champ_select');
    await mgr.loadBuffer('mus_main_game');
    await mgr.loadBuffer('mus_stinger_victory');

    const playSpy = vi.spyOn(mgr, 'play');
    const music = new MusicController(mgr);

    music.enterChampSelect();
    expect(music.getState()).toBe('champ_select');
    expect(music.getActiveTrackId()).toBe('mus_champ_select');
    expect(playSpy).toHaveBeenCalledWith('mus_champ_select', expect.objectContaining({ loop: true }));

    music.notifyChampSelectAllLocked(true);
    await vi.waitFor(() => {
      expect(playSpy).toHaveBeenCalledWith(
        'mus_champ_select',
        expect.objectContaining({ loop: false, offsetSec: 37 })
      );
    });

    music.enterMatch();
    expect(music.getState()).toBe('in_game');
    expect(music.getActiveTrackId()).toBe('mus_main_game');

    music.playMatchEndStinger(true);
    expect(music.getState()).toBe('post_game');
    expect(music.getActiveTrackId()).toBe('mus_stinger_victory');

    music.stopMusic();
    expect(music.getState()).toBe('idle');
    expect(music.getActiveTrackId()).toBeNull();
    mgr.dispose();
  });

  it('drives lobby, champion select pick VO, countdown, and chat cues from RoomAudioController', async () => {
    const env = createFakeAudioEnv();
    const mgr = env.createManager();
    const music = new MusicController(mgr);
    const playSpy = vi.spyOn(mgr, 'play');
    const lockSpy = vi.spyOn(music, 'notifyChampSelectAllLocked');
    const roomAudio = new RoomAudioController(mgr, music);

    roomAudio.onRoomState(
      {
        roomName: 'r1',
        phase: 'LOBBY',
        players: [{ id: 'p1', name: 'A', team: 'blue', ready: false }],
      },
      'p1'
    );

    roomAudio.onRoomState(
      {
        roomName: 'r1',
        phase: 'LOBBY',
        players: [
          { id: 'p1', name: 'A', team: 'blue', ready: true },
          { id: 'p2', name: 'B', team: 'red', ready: false },
        ],
      },
      'p1'
    );

    roomAudio.onChatMessage(
      { id: 'm1', senderId: 'p2', senderName: 'B', team: 'all', text: 'hi', timestamp: 1 },
      'LOBBY',
      'p1'
    );

    expect(playSpy).toHaveBeenCalledWith('sfx_ui_lobby_join');
    expect(playSpy).toHaveBeenCalledWith('sfx_ui_lobby_ready');
    expect(playSpy).toHaveBeenCalledWith('sfx_ui_chat_lobby');

    roomAudio.onRoomState(
      {
        roomName: 'r1',
        phase: 'CHAMPION_SELECT',
        players: [
          { id: 'p1', name: 'A', team: 'blue', ready: true, hoveredChampionId: 'kikicha' },
          { id: 'p2', name: 'B', team: 'red', ready: true },
        ],
        countdownSeconds: 5,
      },
      'p1'
    );
    expect(playSpy).toHaveBeenCalledWith('sfx_ui_champ_select_enter');
    expect(playSpy).toHaveBeenCalledWith('sfx_ui_countdown_tick');

    // Hover swap -> sfx_ui_champ_swap
    roomAudio.onRoomState(
      {
        roomName: 'r1',
        phase: 'CHAMPION_SELECT',
        players: [
          { id: 'p1', name: 'A', team: 'blue', ready: true, hoveredChampionId: 'lily' },
          { id: 'p2', name: 'B', team: 'red', ready: true },
        ],
        countdownSeconds: 4,
      },
      'p1'
    );
    expect(playSpy).toHaveBeenCalledWith('sfx_ui_champ_swap');

    // Lock in -> sfx_ui_champ_lock + vo_lily_pick + notifyChampSelectAllLocked(true)
    roomAudio.onRoomState(
      {
        roomName: 'r1',
        phase: 'CHAMPION_SELECT',
        players: [
          { id: 'p1', name: 'A', team: 'blue', ready: true, hoveredChampionId: 'lily', championId: 'lily' },
          { id: 'p2', name: 'B', team: 'red', ready: true, championId: 'kikicha' },
        ],
        countdownSeconds: 3,
      },
      'p1'
    );

    expect(playSpy).toHaveBeenCalledWith('sfx_ui_champ_lock');
    expect(playSpy).toHaveBeenCalledWith('vo_lily_pick', expect.objectContaining({ bypassCooldown: true }));
    expect(lockSpy).toHaveBeenCalledWith(true);

    roomAudio.onChatMessage(
      { id: 'g1', senderId: 'p2', senderName: 'B', team: 'all', text: 'gl', timestamp: 2 },
      'IN_GAME',
      'p1'
    );
    expect(playSpy).toHaveBeenCalledWith('sfx_ui_chat_ingame');
    mgr.dispose();
  });
});
