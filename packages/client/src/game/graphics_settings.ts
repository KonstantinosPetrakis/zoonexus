export type AntiAliasingSetting = 'off' | 'fxaa' | 'high';
export type ShadowSetting = 'off' | 'medium' | 'high';
export type SurfaceSetting = 'low' | 'medium' | 'high';
export type EffectsSetting = 'off' | 'on';

export interface GraphicsSettings {
  antiAliasing: AntiAliasingSetting;
  shadows: ShadowSetting;
  surface: SurfaceSetting;
  effects: EffectsSetting;
}

export interface GraphicsEnvSource {
  readonly VITE_GRAPHICS_AA?: string;
  readonly VITE_GRAPHICS_SHADOWS?: string;
  readonly VITE_GRAPHICS_SURFACE?: string;
  readonly VITE_GRAPHICS_EFFECTS?: string;
}

function parseOption<T extends string>(
  raw: string | undefined,
  allowed: readonly T[],
  fallback: T
): T {
  const normalized = raw?.trim().toLowerCase();
  if (!normalized) return fallback;
  const match = allowed.find((item) => item === normalized);
  return match ?? fallback;
}

/** Parse initial graphics tiers from Vite `.env` variables, defaulting to maximum quality. */
export function parseGraphicsSettingsFromEnv(env: GraphicsEnvSource): GraphicsSettings {
  return {
    antiAliasing: parseOption(env.VITE_GRAPHICS_AA, ['off', 'fxaa', 'high'] as const, 'high'),
    shadows: parseOption(env.VITE_GRAPHICS_SHADOWS, ['off', 'medium', 'high'] as const, 'high'),
    surface: parseOption(env.VITE_GRAPHICS_SURFACE, ['low', 'medium', 'high'] as const, 'high'),
    effects: parseOption(env.VITE_GRAPHICS_EFFECTS, ['off', 'on'] as const, 'on'),
  };
}

/** Native WebGL 2 canvas MSAA cannot toggle without recreating the canvas and Engine. */
export function requiresEngineRecreate(prev: GraphicsSettings, next: GraphicsSettings): boolean {
  return (prev.antiAliasing === 'high') !== (next.antiAliasing === 'high');
}

const initialSettings: GraphicsSettings = parseGraphicsSettingsFromEnv(import.meta.env);
let currentSettings: GraphicsSettings = { ...initialSettings };
const listeners = new Set<(next: GraphicsSettings) => void>();

export function getGraphicsSettings(): GraphicsSettings {
  return { ...currentSettings };
}

export function setGraphicsSettings(patch: Partial<GraphicsSettings>): GraphicsSettings {
  const next: GraphicsSettings = { ...currentSettings, ...patch };
  if (
    next.antiAliasing === currentSettings.antiAliasing &&
    next.shadows === currentSettings.shadows &&
    next.surface === currentSettings.surface &&
    next.effects === currentSettings.effects
  ) {
    return getGraphicsSettings();
  }
  currentSettings = next;
  const snapshot = getGraphicsSettings();
  for (const listener of listeners) {
    listener(snapshot);
  }
  return snapshot;
}

export function subscribeGraphicsSettings(listener: (next: GraphicsSettings) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetGraphicsSettingsForTest(env?: GraphicsEnvSource): GraphicsSettings {
  currentSettings = parseGraphicsSettingsFromEnv(env ?? import.meta.env);
  const snapshot = getGraphicsSettings();
  for (const listener of listeners) {
    listener(snapshot);
  }
  return snapshot;
}
