import { describe, expect, it, vi } from 'vitest';
import {
  AudioManager,
  computeChannelEffectiveGain,
  computeDistanceAttenuation2D,
} from '../../src/audio/audio_manager';
import { createDefaultTestAudioSettings, createFakeAudioEnv } from './audio_test_helpers';

describe('AudioManager & Mixer Graph', () => {
  it('degrades gracefully without throwing when AudioContext is unavailable', async () => {
    const mgr = new AudioManager({
      createContext: () => null,
      fetchArrayBuffer: async () => null,
      getInitialAudioSettings: () => createDefaultTestAudioSettings(),
      subscribeSettings: () => () => {},
    });

    expect(mgr.play('sfx_ui_click')).toBeNull();
    expect(await mgr.loadBuffer('sfx_ui_click')).toBeNull();
    expect(await mgr.getClipDurationSec('mus_champ_select')).toBeNull();
    expect(mgr.getActiveCount()).toBe(0);
    mgr.dispose();
  });

  it('computes distance attenuation and stereo pan in 2D (x, z) ground space', () => {
    const center = { x: 0, z: 0 };
    expect(computeDistanceAttenuation2D({ x: 5, z: 0 }, center).gain).toBe(1);
    expect(computeDistanceAttenuation2D({ x: 12, z: 0 }, center).pan).toBeCloseTo(0.5);
    expect(computeDistanceAttenuation2D({ x: -100, z: 0 }, { x: 0, z: 0 })).toEqual({
      gain: 0,
      pan: 0,
    });
    const mid = computeDistanceAttenuation2D({ x: 26, z: 0 }, center);
    expect(mid.gain).toBeGreaterThan(0);
    expect(mid.gain).toBeLessThan(0.5);
    expect(mid.pan).toBe(0.65);
  });

  it('wires mixer channels cleanly, reacts to settings updates, and mutes non-loop one-shots', async () => {
    const env = createFakeAudioEnv(
      createDefaultTestAudioSettings({ volumes: { master: 80, sfx: 50 } })
    );
    const mgr = env.createManager();
    await mgr.loadBuffer('sfx_ui_click');
    await mgr.loadBuffer('sfx_well_capture_loop');

    // Trigger graph initialization
    const clickHandle = mgr.play('sfx_ui_click');
    expect(clickHandle).not.toBeNull();
    // gains[0]=masterGain, gains[1]=musicGain, gains[2]=sfxGain, gains[3]=announcerGain, gains[4]=uiGain, gains[5]=musicDuckGain
    const sfxGain = env.gains[2]!;
    const expectedGain = computeChannelEffectiveGain(
      createDefaultTestAudioSettings({ volumes: { master: 80, sfx: 50 } }),
      'sfx'
    );
    expect(sfxGain.gain.lastTarget).toBeCloseTo(expectedGain);

    // Mute sfx: channel gain goes to 0, non-loop SFX fast-exits null, loops still register silently
    env.setAudioSettings(createDefaultTestAudioSettings({ muted: { sfx: true } }));
    expect(sfxGain.gain.lastTarget).toBe(0);
    expect(mgr.play('sfx_move_click')).toBeNull();
    const loopHandle = mgr.play('sfx_well_capture_loop', { loop: true });
    expect(loopHandle).not.toBeNull();
    loopHandle?.stop();
    mgr.dispose();
  });

  it('enforces cooldowns, maxConcurrent caps, spatial culling, and live listener updates', async () => {
    const env = createFakeAudioEnv();
    const mgr = env.createManager();
    await mgr.loadBuffer('sfx_move_click');
    await mgr.loadBuffer('sfx_turret_hit');

    mgr.setListenerPosition({ x: 0, z: 0 });
    expect(mgr.play('sfx_turret_hit', { worldPos: { x: 60, z: 0 } })).toBeNull();

    const first = mgr.play('sfx_move_click', { worldPos: { x: 12, z: 0 } });
    expect(first).not.toBeNull();
    // Same frame within cooldownMs (110ms) -> throttled
    expect(mgr.play('sfx_move_click')).toBeNull();

    env.advanceTimeSec(0.2);
    const second = mgr.play('sfx_move_click');
    expect(second).not.toBeNull();

    env.advanceTimeSec(0.2);
    // maxConcurrent for sfx_move_click is 2
    expect(mgr.play('sfx_move_click')).toBeNull();

    // Update listener closer to worldPos -> gain/pan updates without throwing
    mgr.setListenerPosition({ x: 12, z: 0 });
    first?.stop();
    second?.stop();
    mgr.dispose();
  });

  it('distinguishes manual handle.stop from natural playback end for onEnded callback', async () => {
    const env = createFakeAudioEnv();
    const mgr = env.createManager();
    await mgr.loadBuffer('ann_welcome');
    await mgr.loadBuffer('sfx_shop_open');

    const onEndedManual = vi.fn();
    const h1 = mgr.play('ann_welcome', { onEnded: onEndedManual });
    expect(h1).not.toBeNull();
    h1?.stop(0);
    env.sources[0]?.onended?.(new Event('ended'));
    expect(onEndedManual).not.toHaveBeenCalled();

    const onEndedNatural = vi.fn();
    mgr.play('sfx_shop_open', { onEnded: onEndedNatural });
    env.sources[1]?.onended?.(new Event('ended'));
    expect(onEndedNatural).toHaveBeenCalledTimes(1);
    mgr.dispose();
  });
});
