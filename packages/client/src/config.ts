import { GraphicsSettings, getGraphicsSettings } from './game/graphics_settings';
import { getClientSettings, parseNormalCastFlag, subscribeClientSettings } from './settings/client_settings';

/** Parse the `VITE_NORMAL_CAST` `.env` flag (defaults to `false` / Quick Cast). */
export function parseNormalCastFromEnv(raw: string | undefined): boolean {
  return parseNormalCastFlag(raw);
}

export interface ClientSettings {
  enableClientPrediction: boolean;
  enableInterpolation: boolean;
  interpolationSpeed: number;
  normalCast: boolean;
  graphics: GraphicsSettings;
}

const initialClientSettings = getClientSettings();

export const CLIENT_SETTINGS: ClientSettings = {
  enableClientPrediction: import.meta.env.VITE_ENABLE_PREDICTION !== 'false',
  enableInterpolation: import.meta.env.VITE_ENABLE_INTERPOLATION !== 'false',
  interpolationSpeed: 20, // Responsive, smooth snapshot lerp
  normalCast: initialClientSettings.keybinds.castModes.Q === 'normal',
  graphics: getGraphicsSettings(),
};

subscribeClientSettings((next) => {
  CLIENT_SETTINGS.normalCast = next.keybinds.castModes.Q === 'normal';
  CLIENT_SETTINGS.graphics = next.graphics;
});
