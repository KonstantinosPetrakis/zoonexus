import { describe, expect, it, vi } from 'vitest';
import { getGraphicsSettings, setGraphicsSettings } from '../src/game/graphics_settings';
import {
  CLIENT_SETTINGS_STORAGE_KEY,
  formatKeyCode,
  getClientSettings,
  getDefaultGraphicsSettings,
  getEffectiveAudioVolume,
  getItemCastSlotId,
  isSlotNormalCast,
  loadPersistedClientSettings,
  MAX_CAMERA_PAN_SPEED,
  MIN_CAMERA_PAN_SPEED,
  parseSettingsDefaultsFromEnv,
  resetClientSettings,
  resetClientSettingsForTest,
  setAllCastModes,
  setAudioChannelMuted,
  setAudioChannelVolume,
  setCameraSettings,
  setKeybind,
  setMiscSettings,
  setSlotCastMode,
  subscribeClientSettings,
  updateGraphicsSettings,
} from '../src/settings/client_settings';

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('Client Settings Store & Persistence', () => {
  it('uses .env values as defaults when storage is empty', () => {
    const defaults = parseSettingsDefaultsFromEnv({
      VITE_NORMAL_CAST: 'true',
      VITE_QUICK_CAST_SLOTS: 'Q, 1',
      VITE_CAMERA_PAN_SPEED: '65',
      VITE_AUDIO_MASTER: '90',
      VITE_AUDIO_MUSIC: '40',
      VITE_GRAPHICS_AA: 'fxaa',
      VITE_GRAPHICS_SHADOWS: 'medium',
      VITE_GRAPHICS_SURFACE: 'low',
      VITE_GRAPHICS_EFFECTS: 'off',
    });

    expect(defaults.keybinds.castModes.Q).toBe('quick');
    expect(defaults.keybinds.castModes.W).toBe('normal');
    expect(defaults.keybinds.castModes.item1).toBe('quick');
    expect(defaults.keybinds.castModes.item2).toBe('normal');

    const selectiveNormal = parseSettingsDefaultsFromEnv({
      VITE_NORMAL_CAST: 'false',
      VITE_NORMAL_CAST_SLOTS: 'W, R, item3',
    });
    expect(selectiveNormal.keybinds.castModes.Q).toBe('quick');
    expect(selectiveNormal.keybinds.castModes.W).toBe('normal');
    expect(selectiveNormal.keybinds.castModes.R).toBe('normal');
    expect(selectiveNormal.keybinds.castModes.item3).toBe('normal');
    expect(selectiveNormal.keybinds.castModes.item1).toBe('quick');
    expect(defaults.camera.panSpeed).toBe(65);
    expect(defaults.audio.volumes.master).toBe(90);
    expect(defaults.audio.volumes.music).toBe(40);
    expect(defaults.graphics).toEqual({
      antiAliasing: 'fxaa',
      shadows: 'medium',
      surface: 'low',
      effects: 'off',
    });
    expect(defaults.misc.showTeamAndPosition).toBe(true);

    const hiddenMisc = parseSettingsDefaultsFromEnv({
      VITE_SHOW_TEAM_AND_POSITION: 'false',
    });
    expect(hiddenMisc.misc.showTeamAndPosition).toBe(false);

    const storage = createMemoryStorage();
    const loaded = loadPersistedClientSettings({}, storage);
    expect(loaded.camera.panSpeed).toBe(45);
    expect(loaded.audio.volumes.music).toBe(10);
    expect(loaded.keybinds.castModes.Q).toBe('quick');
    expect(loaded.keybinds.bindings.spellQ).toBe('KeyQ');
    expect(loaded.misc.showTeamAndPosition).toBe(true);
    expect(loaded.graphics).toEqual({
      antiAliasing: 'high',
      shadows: 'high',
      surface: 'high',
      effects: 'on',
    });
  });

  it('overrides .env defaults with valid localStorage data and falls back cleanly on bad fields', () => {
    const storage = createMemoryStorage({
      [CLIENT_SETTINGS_STORAGE_KEY]: JSON.stringify({
        version: 1,
        keybinds: {
          bindings: {
            spellQ: 'KeyA',
            attackMove: 'KeyQ',
            shop: 'Escape', // forbidden, should fall back cleanly
          },
          castModes: {
            Q: 'normal',
            W: 'invalid',
            item2: 'normal',
          },
        },
        camera: { panSpeed: 999 },
        audio: {
          volumes: { master: 50, music: -10 },
          muted: { music: true },
        },
        graphics: {
          antiAliasing: 'fxaa',
          shadows: 'ultra',
        },
      }),
    });

    const loaded = loadPersistedClientSettings({ VITE_GRAPHICS_SHADOWS: 'medium' }, storage);
    expect(loaded.keybinds.bindings.spellQ).toBe('KeyA');
    expect(loaded.keybinds.bindings.attackMove).toBe('KeyQ');
    expect(loaded.keybinds.bindings.shop).toBe('KeyP');
    expect(loaded.keybinds.castModes.Q).toBe('normal');
    expect(loaded.keybinds.castModes.W).toBe('quick');
    expect(loaded.keybinds.castModes.item2).toBe('normal');
    expect(loaded.camera.panSpeed).toBe(MAX_CAMERA_PAN_SPEED);
    expect(loaded.audio.volumes.master).toBe(50);
    expect(loaded.audio.volumes.music).toBe(0);
    expect(loaded.audio.muted.music).toBe(true);
    expect(loaded.graphics.antiAliasing).toBe('fxaa');
    expect(loaded.graphics.shadows).toBe('medium');

    const corruptStorage = createMemoryStorage({
      [CLIENT_SETTINGS_STORAGE_KEY]: '{not-valid-json',
    });
    expect(loadPersistedClientSettings({}, corruptStorage).camera.panSpeed).toBe(45);
  });

  it('swaps colliding keybinds, ignores Escape/Enter, and persists changes', () => {
    const storage = createMemoryStorage();
    resetClientSettingsForTest({}, storage);

    setKeybind('spellD', 'KeyF');
    const afterSwap = getClientSettings();
    expect(afterSwap.keybinds.bindings.spellD).toBe('KeyF');
    expect(afterSwap.keybinds.bindings.spellF).toBe('KeyD');

    setKeybind('spellQ', 'Escape');
    expect(getClientSettings().keybinds.bindings.spellQ).toBe('KeyQ');

    const rawSaved = storage.getItem(CLIENT_SETTINGS_STORAGE_KEY);
    expect(rawSaved).toBeTruthy();
    expect(JSON.parse(rawSaved!).keybinds.bindings.spellD).toBe('KeyF');
  });

  it('manages per-slot and bulk cast modes', () => {
    const storage = createMemoryStorage();
    resetClientSettingsForTest({ VITE_NORMAL_CAST: 'false' }, storage);

    expect(isSlotNormalCast('Q')).toBe(false);
    expect(isSlotNormalCast(getItemCastSlotId(0))).toBe(false);

    setSlotCastMode('Q', 'normal');
    setSlotCastMode(getItemCastSlotId(2), 'normal');
    expect(isSlotNormalCast('Q')).toBe(true);
    expect(isSlotNormalCast('W')).toBe(false);
    expect(isSlotNormalCast('item3')).toBe(true);

    setAllCastModes('normal');
    expect(isSlotNormalCast('E')).toBe(true);
    expect(isSlotNormalCast('item6')).toBe(true);

    setAllCastModes('quick');
    expect(isSlotNormalCast('Q')).toBe(false);
    expect(isSlotNormalCast('item3')).toBe(false);
  });

  it('clamps camera pan speed and computes effective audio channel volumes', () => {
    const storage = createMemoryStorage();
    resetClientSettingsForTest({}, storage);

    setCameraSettings({ panSpeed: 5 });
    expect(getClientSettings().camera.panSpeed).toBe(MIN_CAMERA_PAN_SPEED);
    setCameraSettings({ panSpeed: 72 });
    expect(getClientSettings().camera.panSpeed).toBe(72);

    setAudioChannelVolume('master', 50);
    setAudioChannelVolume('sfx', 80);
    expect(getEffectiveAudioVolume('master')).toBeCloseTo(0.5);
    expect(getEffectiveAudioVolume('sfx')).toBeCloseTo(0.4);

    setAudioChannelMuted('sfx', true);
    expect(getEffectiveAudioVolume('sfx')).toBe(0);

    // Increasing volume automatically unmutes the channel
    setAudioChannelVolume('sfx', 60);
    expect(getClientSettings().audio.muted.sfx).toBe(false);
    expect(getEffectiveAudioVolume('sfx')).toBeCloseTo(0.3);

    setAudioChannelMuted('master', true);
    expect(getEffectiveAudioVolume('music')).toBe(0);
  });

  it('keeps graphics_settings.ts and client_settings.ts synchronized and resets to .env defaults', () => {
    const storage = createMemoryStorage();
    resetClientSettingsForTest(
      {
        VITE_GRAPHICS_AA: 'fxaa',
        VITE_CAMERA_PAN_SPEED: '55',
        VITE_NORMAL_CAST: 'true',
      },
      storage
    );

    const listener = vi.fn();
    const unsub = subscribeClientSettings(listener);

    updateGraphicsSettings({ shadows: 'off', effects: 'off' });
    expect(getGraphicsSettings()).toEqual({
      antiAliasing: 'fxaa',
      shadows: 'off',
      surface: 'high',
      effects: 'off',
    });
    expect(getClientSettings().graphics.shadows).toBe('off');
    expect(listener).toHaveBeenCalledTimes(1);

    // Direct call to graphics_settings.ts also syncs back to store & storage
    setGraphicsSettings({ surface: 'low' });
    expect(getClientSettings().graphics.surface).toBe('low');

    setCameraSettings({ panSpeed: 100 });
    setSlotCastMode('Q', 'quick');
    resetClientSettings('camera');
    expect(getClientSettings().camera.panSpeed).toBe(55);
    expect(getClientSettings().keybinds.castModes.Q).toBe('quick');
    expect(getDefaultGraphicsSettings()).toEqual({
      antiAliasing: 'fxaa',
      shadows: 'high',
      surface: 'high',
      effects: 'on',
    });

    resetClientSettings();
    expect(getClientSettings().keybinds.castModes.Q).toBe('normal');
    expect(getClientSettings().graphics).toEqual({
      antiAliasing: 'fxaa',
      shadows: 'high',
      surface: 'high',
      effects: 'on',
    });

    unsub();
  });

  it('formats physical key codes cleanly for HUD badges', () => {
    expect(formatKeyCode('KeyQ')).toBe('Q');
    expect(formatKeyCode('Digit1')).toBe('1');
    expect(formatKeyCode('Space')).toBe('SPACE');
    expect(formatKeyCode('Tab')).toBe('TAB');
    expect(formatKeyCode('BracketLeft')).toBe('[');
    expect(formatKeyCode('Numpad4')).toBe('NUM 4');
    expect(formatKeyCode('')).toBe('—');
  });

  it('persists misc.showTeamAndPosition and resets misc to .env default', () => {
    const storage = createMemoryStorage();
    resetClientSettingsForTest({ VITE_SHOW_TEAM_AND_POSITION: 'true' }, storage);

    expect(getClientSettings().misc.showTeamAndPosition).toBe(true);
    setMiscSettings({ showTeamAndPosition: false });
    expect(getClientSettings().misc.showTeamAndPosition).toBe(false);

    const reloaded = loadPersistedClientSettings({ VITE_SHOW_TEAM_AND_POSITION: 'true' }, storage);
    expect(reloaded.misc.showTeamAndPosition).toBe(false);

    resetClientSettings('misc');
    expect(getClientSettings().misc.showTeamAndPosition).toBe(true);
  });
});
