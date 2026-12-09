import {
  GraphicsEnvSource,
  GraphicsSettings,
  parseGraphicsSettingsFromEnv,
  setGraphicsSettings,
  subscribeGraphicsSettings,
} from '../game/graphics_settings';

export type CastMode = 'quick' | 'normal';

export type SpellCastSlotId = 'Q' | 'W' | 'E' | 'R' | 'D' | 'F';
export type ItemCastSlotId = 'item1' | 'item2' | 'item3' | 'item4' | 'item5' | 'item6';
export type CastSlotId = SpellCastSlotId | ItemCastSlotId;

export type RebindableAction =
  | 'spellQ'
  | 'spellW'
  | 'spellE'
  | 'spellR'
  | 'spellD'
  | 'spellF'
  | 'item1'
  | 'item2'
  | 'item3'
  | 'item4'
  | 'item5'
  | 'item6'
  | 'recall'
  | 'stop'
  | 'attackMove'
  | 'shop'
  | 'cameraLock'
  | 'centerCamera'
  | 'scoreboard';

export type AudioChannel = 'master' | 'music' | 'sfx' | 'announcer' | 'ui';

export interface KeybindSettings {
  bindings: Record<RebindableAction, string>;
  castModes: Record<CastSlotId, CastMode>;
}

export interface CameraSettings {
  panSpeed: number;
}

export interface AudioSettings {
  volumes: Record<AudioChannel, number>;
  muted: Record<AudioChannel, boolean>;
}

export interface MiscSettings {
  showTeamAndPosition: boolean;
}

export interface PersistedClientSettings {
  version: 1;
  keybinds: KeybindSettings;
  camera: CameraSettings;
  audio: AudioSettings;
  graphics: GraphicsSettings;
  misc: MiscSettings;
}

export type SettingsSection = 'keybinds' | 'camera' | 'audio' | 'graphics' | 'misc';

export interface ClientSettingsEnvSource extends GraphicsEnvSource {
  readonly VITE_NORMAL_CAST?: string;
  readonly VITE_NORMAL_CAST_SLOTS?: string;
  readonly VITE_QUICK_CAST_SLOTS?: string;
  readonly VITE_CAMERA_PAN_SPEED?: string;
  readonly VITE_AUDIO_MASTER?: string;
  readonly VITE_AUDIO_MUSIC?: string;
  readonly VITE_AUDIO_SFX?: string;
  readonly VITE_AUDIO_ANNOUNCER?: string;
  readonly VITE_AUDIO_UI?: string;
  readonly VITE_SHOW_TEAM_AND_POSITION?: string;
}

export const CLIENT_SETTINGS_STORAGE_KEY = 'zoonexus.clientSettings.v1';
export const DEFAULT_CAMERA_PAN_SPEED = 45;
export const MIN_CAMERA_PAN_SPEED = 15;
export const MAX_CAMERA_PAN_SPEED = 120;

export const REBINDABLE_ACTIONS: readonly RebindableAction[] = [
  'spellQ',
  'spellW',
  'spellE',
  'spellR',
  'spellD',
  'spellF',
  'item1',
  'item2',
  'item3',
  'item4',
  'item5',
  'item6',
  'recall',
  'stop',
  'attackMove',
  'shop',
  'cameraLock',
  'centerCamera',
  'scoreboard',
];

export const CAST_SLOT_IDS: readonly CastSlotId[] = [
  'Q',
  'W',
  'E',
  'R',
  'D',
  'F',
  'item1',
  'item2',
  'item3',
  'item4',
  'item5',
  'item6',
];

export const AUDIO_CHANNELS: readonly AudioChannel[] = [
  'master',
  'music',
  'sfx',
  'announcer',
  'ui',
];

const DEFAULT_BINDINGS: Record<RebindableAction, string> = {
  spellQ: 'KeyQ',
  spellW: 'KeyW',
  spellE: 'KeyE',
  spellR: 'KeyR',
  spellD: 'KeyD',
  spellF: 'KeyF',
  item1: 'Digit1',
  item2: 'Digit2',
  item3: 'Digit3',
  item4: 'Digit4',
  item5: 'Digit5',
  item6: 'Digit6',
  recall: 'KeyB',
  stop: 'KeyS',
  attackMove: 'KeyA',
  shop: 'KeyP',
  cameraLock: 'KeyY',
  centerCamera: 'Space',
  scoreboard: 'Tab',
};

const DEFAULT_AUDIO_VOLUMES: Record<AudioChannel, number> = {
  master: 100,
  music: 10,
  sfx: 85,
  announcer: 85,
  ui: 80,
};

const NON_REBINDABLE_CODES = new Set(['Escape', 'Enter', 'NumpadEnter']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function parseNumberFromEnv(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed)) return fallback;
  return Math.round(clampNumber(parsed, min, max));
}

export function parseBooleanFlag(raw: string | undefined, fallback: boolean): boolean {
  if (!raw) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return fallback;
}

export function parseNormalCastFlag(raw: string | undefined): boolean {
  return parseBooleanFlag(raw, false);
}

const CAST_SLOT_ALIASES: Record<string, CastSlotId> = {
  q: 'Q',
  w: 'W',
  e: 'E',
  r: 'R',
  d: 'D',
  f: 'F',
  '1': 'item1',
  '2': 'item2',
  '3': 'item3',
  '4': 'item4',
  '5': 'item5',
  '6': 'item6',
  item1: 'item1',
  item2: 'item2',
  item3: 'item3',
  item4: 'item4',
  item5: 'item5',
  item6: 'item6',
};

function applyCastSlotOverrides(
  modes: Record<CastSlotId, CastMode>,
  rawList: string | undefined,
  targetMode: CastMode
): void {
  if (!rawList) return;
  for (const token of rawList.split(',')) {
    const slot = CAST_SLOT_ALIASES[token.trim().toLowerCase()];
    if (slot) {
      modes[slot] = targetMode;
    }
  }
}

function buildDefaultCastModes(env: ClientSettingsEnvSource): Record<CastSlotId, CastMode> {
  const mode: CastMode = parseNormalCastFlag(env.VITE_NORMAL_CAST) ? 'normal' : 'quick';
  const modes: Record<CastSlotId, CastMode> = {
    Q: mode,
    W: mode,
    E: mode,
    R: mode,
    D: mode,
    F: mode,
    item1: mode,
    item2: mode,
    item3: mode,
    item4: mode,
    item5: mode,
    item6: mode,
  };
  applyCastSlotOverrides(modes, env.VITE_NORMAL_CAST_SLOTS, 'normal');
  applyCastSlotOverrides(modes, env.VITE_QUICK_CAST_SLOTS, 'quick');
  return modes;
}

export function parseSettingsDefaultsFromEnv(env: ClientSettingsEnvSource): PersistedClientSettings {
  return {
    version: 1,
    keybinds: {
      bindings: { ...DEFAULT_BINDINGS },
      castModes: buildDefaultCastModes(env),
    },
    camera: {
      panSpeed: parseNumberFromEnv(
        env.VITE_CAMERA_PAN_SPEED,
        DEFAULT_CAMERA_PAN_SPEED,
        MIN_CAMERA_PAN_SPEED,
        MAX_CAMERA_PAN_SPEED
      ),
    },
    audio: {
      volumes: {
        master: parseNumberFromEnv(env.VITE_AUDIO_MASTER, DEFAULT_AUDIO_VOLUMES.master, 0, 100),
        music: parseNumberFromEnv(env.VITE_AUDIO_MUSIC, DEFAULT_AUDIO_VOLUMES.music, 0, 100),
        sfx: parseNumberFromEnv(env.VITE_AUDIO_SFX, DEFAULT_AUDIO_VOLUMES.sfx, 0, 100),
        announcer: parseNumberFromEnv(env.VITE_AUDIO_ANNOUNCER, DEFAULT_AUDIO_VOLUMES.announcer, 0, 100),
        ui: parseNumberFromEnv(env.VITE_AUDIO_UI, DEFAULT_AUDIO_VOLUMES.ui, 0, 100),
      },
      muted: {
        master: false,
        music: false,
        sfx: false,
        announcer: false,
        ui: false,
      },
    },
    graphics: parseGraphicsSettingsFromEnv(env),
    misc: {
      showTeamAndPosition: parseBooleanFlag(env.VITE_SHOW_TEAM_AND_POSITION, true),
    },
  };
}

function getBrowserLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function parseOption<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  if (typeof raw !== 'string') return fallback;
  const normalized = raw.trim().toLowerCase();
  const match = allowed.find((item) => item === normalized);
  return match ?? fallback;
}

function sanitizeBindings(
  rawBindings: unknown,
  defaults: Record<RebindableAction, string>
): Record<RebindableAction, string> {
  const result = { ...defaults };
  if (!isRecord(rawBindings)) return result;

  const usedCodes = new Set<string>();
  const resolved: Partial<Record<RebindableAction, string>> = {};

  for (const action of REBINDABLE_ACTIONS) {
    const candidate = rawBindings[action];
    if (
      typeof candidate === 'string' &&
      candidate.length > 0 &&
      !NON_REBINDABLE_CODES.has(candidate) &&
      !usedCodes.has(candidate)
    ) {
      resolved[action] = candidate;
      usedCodes.add(candidate);
    }
  }

  for (const action of REBINDABLE_ACTIONS) {
    if (resolved[action]) {
      result[action] = resolved[action];
    } else if (!usedCodes.has(defaults[action])) {
      result[action] = defaults[action];
      usedCodes.add(defaults[action]);
    } else {
      result[action] = '';
    }
  }

  return result;
}

function sanitizeCastModes(
  rawCastModes: unknown,
  defaults: Record<CastSlotId, CastMode>
): Record<CastSlotId, CastMode> {
  const result = { ...defaults };
  if (!isRecord(rawCastModes)) return result;

  for (const slot of CAST_SLOT_IDS) {
    const raw = rawCastModes[slot];
    if (raw === 'quick' || raw === 'normal') {
      result[slot] = raw;
    }
  }
  return result;
}

function sanitizeAudio(rawAudio: unknown, defaults: AudioSettings): AudioSettings {
  const volumes = { ...defaults.volumes };
  const muted = { ...defaults.muted };
  if (!isRecord(rawAudio)) return { volumes, muted };

  const rawVolumes = isRecord(rawAudio.volumes) ? rawAudio.volumes : null;
  const rawMuted = isRecord(rawAudio.muted) ? rawAudio.muted : null;

  for (const channel of AUDIO_CHANNELS) {
    const v = rawVolumes?.[channel];
    if (typeof v === 'number' && Number.isFinite(v)) {
      volumes[channel] = Math.round(clampNumber(v, 0, 100));
    }
    const m = rawMuted?.[channel];
    if (typeof m === 'boolean') {
      muted[channel] = m;
    }
  }

  return { volumes, muted };
}

function sanitizeGraphics(rawGraphics: unknown, defaults: GraphicsSettings): GraphicsSettings {
  if (!isRecord(rawGraphics)) return { ...defaults };
  return {
    antiAliasing: parseOption(rawGraphics.antiAliasing, ['off', 'fxaa', 'high'] as const, defaults.antiAliasing),
    shadows: parseOption(rawGraphics.shadows, ['off', 'medium', 'high'] as const, defaults.shadows),
    surface: parseOption(rawGraphics.surface, ['low', 'medium', 'high'] as const, defaults.surface),
    effects: parseOption(rawGraphics.effects, ['off', 'on'] as const, defaults.effects),
  };
}

function sanitizeMisc(rawMisc: unknown, defaults: MiscSettings): MiscSettings {
  if (!isRecord(rawMisc)) return { ...defaults };
  return {
    showTeamAndPosition:
      typeof rawMisc.showTeamAndPosition === 'boolean'
        ? rawMisc.showTeamAndPosition
        : defaults.showTeamAndPosition,
  };
}

export function loadPersistedClientSettings(
  env: ClientSettingsEnvSource = import.meta.env,
  storage: Storage | null = getBrowserLocalStorage()
): PersistedClientSettings {
  const defaults = parseSettingsDefaultsFromEnv(env);
  if (!storage) return defaults;

  let rawJson: string | null = null;
  try {
    rawJson = storage.getItem(CLIENT_SETTINGS_STORAGE_KEY);
  } catch {
    return defaults;
  }
  if (!rawJson) return defaults;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return defaults;
  }
  if (!isRecord(parsed)) return defaults;

  const rawKeybinds = isRecord(parsed.keybinds) ? parsed.keybinds : null;
  const rawCamera = isRecord(parsed.camera) ? parsed.camera : null;
  const rawPan = rawCamera?.panSpeed;

  return {
    version: 1,
    keybinds: {
      bindings: sanitizeBindings(rawKeybinds?.bindings, defaults.keybinds.bindings),
      castModes: sanitizeCastModes(rawKeybinds?.castModes, defaults.keybinds.castModes),
    },
    camera: {
      panSpeed:
        typeof rawPan === 'number' && Number.isFinite(rawPan)
          ? Math.round(clampNumber(rawPan, MIN_CAMERA_PAN_SPEED, MAX_CAMERA_PAN_SPEED))
          : defaults.camera.panSpeed,
    },
    audio: sanitizeAudio(parsed.audio, defaults.audio),
    graphics: sanitizeGraphics(parsed.graphics, defaults.graphics),
    misc: sanitizeMisc(parsed.misc, defaults.misc),
  };
}

function savePersistedClientSettings(
  settings: PersistedClientSettings,
  storage: Storage | null = getBrowserLocalStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(CLIENT_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-mode write errors
  }
}

function cloneSettings(settings: PersistedClientSettings): PersistedClientSettings {
  return {
    version: 1,
    keybinds: {
      bindings: { ...settings.keybinds.bindings },
      castModes: { ...settings.keybinds.castModes },
    },
    camera: { ...settings.camera },
    audio: {
      volumes: { ...settings.audio.volumes },
      muted: { ...settings.audio.muted },
    },
    graphics: { ...settings.graphics },
    misc: { ...settings.misc },
  };
}

let activeEnv: ClientSettingsEnvSource = import.meta.env;
let activeStorage: Storage | null = getBrowserLocalStorage();
let currentSettings: PersistedClientSettings = loadPersistedClientSettings(activeEnv, activeStorage);
const listeners = new Set<(next: PersistedClientSettings) => void>();

// Sync initial persisted graphics tier before graphics subscribers mount
setGraphicsSettings(currentSettings.graphics);

function commitSettings(next: PersistedClientSettings): PersistedClientSettings {
  currentSettings = next;
  savePersistedClientSettings(next, activeStorage);
  const snapshot = cloneSettings(next);
  for (const listener of listeners) {
    listener(snapshot);
  }
  return snapshot;
}

// Keep store synced if graphics_settings.ts is updated directly
subscribeGraphicsSettings((nextGraphics) => {
  if (
    nextGraphics.antiAliasing === currentSettings.graphics.antiAliasing &&
    nextGraphics.shadows === currentSettings.graphics.shadows &&
    nextGraphics.surface === currentSettings.graphics.surface &&
    nextGraphics.effects === currentSettings.graphics.effects
  ) {
    return;
  }
  commitSettings({
    ...cloneSettings(currentSettings),
    graphics: { ...nextGraphics },
  });
});

export function getClientSettings(): PersistedClientSettings {
  return cloneSettings(currentSettings);
}

export function subscribeClientSettings(
  listener: (next: PersistedClientSettings) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isRebindableKeyCode(code: string): boolean {
  return Boolean(code) && !NON_REBINDABLE_CODES.has(code);
}

export function setKeybind(action: RebindableAction, code: string): PersistedClientSettings {
  if (!isRebindableKeyCode(code)) return getClientSettings();
  const prevCode = currentSettings.keybinds.bindings[action];
  if (prevCode === code) return getClientSettings();

  const next = cloneSettings(currentSettings);
  for (const otherAction of REBINDABLE_ACTIONS) {
    if (otherAction !== action && next.keybinds.bindings[otherAction] === code) {
      next.keybinds.bindings[otherAction] = prevCode;
    }
  }
  next.keybinds.bindings[action] = code;
  return commitSettings(next);
}

export function setSlotCastMode(slot: CastSlotId, mode: CastMode): PersistedClientSettings {
  if (currentSettings.keybinds.castModes[slot] === mode) return getClientSettings();
  const next = cloneSettings(currentSettings);
  next.keybinds.castModes[slot] = mode;
  return commitSettings(next);
}

export function setAllCastModes(mode: CastMode): PersistedClientSettings {
  const next = cloneSettings(currentSettings);
  let changed = false;
  for (const slot of CAST_SLOT_IDS) {
    if (next.keybinds.castModes[slot] !== mode) {
      next.keybinds.castModes[slot] = mode;
      changed = true;
    }
  }
  if (!changed) return getClientSettings();
  return commitSettings(next);
}

export function isSlotNormalCast(slot: CastSlotId): boolean {
  return currentSettings.keybinds.castModes[slot] === 'normal';
}

const ITEM_CAST_SLOTS: readonly ItemCastSlotId[] = [
  'item1',
  'item2',
  'item3',
  'item4',
  'item5',
  'item6',
];

export function getItemCastSlotId(slotIndex: number): ItemCastSlotId {
  const clamped = Math.max(0, Math.min(5, Math.floor(slotIndex)));
  return ITEM_CAST_SLOTS[clamped]!;
}

export function setCameraSettings(patch: Partial<CameraSettings>): PersistedClientSettings {
  const rawPan = patch.panSpeed ?? currentSettings.camera.panSpeed;
  const panSpeed = Math.round(clampNumber(rawPan, MIN_CAMERA_PAN_SPEED, MAX_CAMERA_PAN_SPEED));
  if (panSpeed === currentSettings.camera.panSpeed) return getClientSettings();
  const next = cloneSettings(currentSettings);
  next.camera.panSpeed = panSpeed;
  return commitSettings(next);
}

export function setAudioChannelVolume(
  channel: AudioChannel,
  volume: number
): PersistedClientSettings {
  const clamped = Math.round(clampNumber(volume, 0, 100));
  if (currentSettings.audio.volumes[channel] === clamped) return getClientSettings();
  const next = cloneSettings(currentSettings);
  next.audio.volumes[channel] = clamped;
  if (clamped > 0 && next.audio.muted[channel]) {
    next.audio.muted[channel] = false;
  }
  return commitSettings(next);
}

export function setAudioChannelMuted(
  channel: AudioChannel,
  muted: boolean
): PersistedClientSettings {
  if (currentSettings.audio.muted[channel] === muted) return getClientSettings();
  const next = cloneSettings(currentSettings);
  next.audio.muted[channel] = muted;
  return commitSettings(next);
}

export function getEffectiveAudioVolume(
  channel: AudioChannel,
  settings: AudioSettings = currentSettings.audio
): number {
  if (settings.muted.master || settings.muted[channel]) return 0;
  const masterGain = settings.volumes.master / 100;
  if (channel === 'master') return masterGain;
  return masterGain * (settings.volumes[channel] / 100);
}

export function updateGraphicsSettings(patch: Partial<GraphicsSettings>): PersistedClientSettings {
  const applied = setGraphicsSettings(patch);
  if (
    applied.antiAliasing === currentSettings.graphics.antiAliasing &&
    applied.shadows === currentSettings.graphics.shadows &&
    applied.surface === currentSettings.graphics.surface &&
    applied.effects === currentSettings.graphics.effects
  ) {
    return getClientSettings();
  }
  return getClientSettings();
}

export function setMiscSettings(patch: Partial<MiscSettings>): PersistedClientSettings {
  const showTeamAndPosition = patch.showTeamAndPosition ?? currentSettings.misc.showTeamAndPosition;
  if (showTeamAndPosition === currentSettings.misc.showTeamAndPosition) {
    return getClientSettings();
  }
  const next = cloneSettings(currentSettings);
  next.misc.showTeamAndPosition = showTeamAndPosition;
  return commitSettings(next);
}

export function getDefaultGraphicsSettings(): GraphicsSettings {
  return parseGraphicsSettingsFromEnv(activeEnv);
}

export function resetClientSettings(section?: SettingsSection): PersistedClientSettings {
  const defaults = parseSettingsDefaultsFromEnv(activeEnv);
  if (!section) {
    const committed = commitSettings(defaults);
    setGraphicsSettings(defaults.graphics);
    return committed;
  }

  const next = cloneSettings(currentSettings);
  if (section === 'keybinds') {
    next.keybinds = defaults.keybinds;
  } else if (section === 'camera') {
    next.camera = defaults.camera;
  } else if (section === 'audio') {
    next.audio = defaults.audio;
  } else if (section === 'graphics') {
    next.graphics = defaults.graphics;
    const committed = commitSettings(next);
    setGraphicsSettings(defaults.graphics);
    return committed;
  } else if (section === 'misc') {
    next.misc = defaults.misc;
  }
  return commitSettings(next);
}

export function formatKeyCode(code: string): string {
  if (!code) return '—';
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3).toUpperCase();
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  if (code.startsWith('Numpad')) {
    return `NUM ${code.slice(6).toUpperCase()}`;
  }
  const specialMap: Record<string, string> = {
    Space: 'SPACE',
    Tab: 'TAB',
    ShiftLeft: 'L-SHIFT',
    ShiftRight: 'R-SHIFT',
    ControlLeft: 'L-CTRL',
    ControlRight: 'R-CTRL',
    AltLeft: 'L-ALT',
    AltRight: 'R-ALT',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    CapsLock: 'CAPS',
    Backspace: 'BKSP',
  };
  return specialMap[code] ?? code.toUpperCase();
}

export function resetClientSettingsForTest(
  env?: ClientSettingsEnvSource,
  storage?: Storage | null
): PersistedClientSettings {
  activeEnv = env ?? import.meta.env;
  activeStorage = storage === undefined ? getBrowserLocalStorage() : storage;
  currentSettings = loadPersistedClientSettings(activeEnv, activeStorage);
  setGraphicsSettings(currentSettings.graphics);
  const snapshot = cloneSettings(currentSettings);
  for (const listener of listeners) {
    listener(snapshot);
  }
  return snapshot;
}
