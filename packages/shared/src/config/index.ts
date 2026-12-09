export interface GameConfig {
  tickRate: number;
  tickIntervalMs: number;
  clientInterpolation: boolean;
  interpolationDelayMs: number;
}

export const DEFAULT_CONFIG: GameConfig = {
  tickRate: 30,
  tickIntervalMs: 1000 / 30,
  clientInterpolation: true,
  interpolationDelayMs: 50,
};

// -------------------------------------------------------------
// MOBA DESIGN UNITS TO 3D WORLD METERS SCALING
// -------------------------------------------------------------
// In MOBA design:
// - Move speed: ~330 - 350 units/s (335 * 0.018 = 6.03 m/s, ~21.7 km/h)
// - Attack range: ~550 units (ranged) (550 * 0.018 = 9.9 m)
//                 ~110 - 175 units (melee) (110 * 0.018 = 1.98 m)
// - Champion hitbox radius: ~65 units (65 * 0.018 = 1.17 m)
// - Map size: ~3,000 - 4,000 units (~340m base-to-base across Harvest Valley)
//
// 1 MOBA unit = 0.018 world meters (in Babylon / 3D space)
export const MOBA_UNIT_SCALE = 0.018;

export function mobaToMeters(mobaUnits: number): number {
  return mobaUnits * MOBA_UNIT_SCALE;
}

export function metersToMoba(meters: number): number {
  return meters / MOBA_UNIT_SCALE;
}

// -------------------------------------------------------------
// RECALL SYSTEM CONSTANTS
// -------------------------------------------------------------
export const RECALL_CHANNEL_DURATION_SECONDS = 8.0;

// -------------------------------------------------------------
// FOUNTAIN REGENERATION CONSTANTS (LEAGUE 100%)
// -------------------------------------------------------------
export const FOUNTAIN_HEALTH_REGEN_PERCENT_PER_SEC = 0.084; // 8.4% max HP per second
export const FOUNTAIN_MANA_REGEN_PERCENT_PER_SEC = 0.084;   // 8.4% max MP per second
export const FOUNTAIN_PULSE_INTERVAL_SECONDS = 0.25;        // Applied every 0.25 seconds
export const FOUNTAIN_PULSE_HEALTH_PERCENT = 0.021;          // 2.1% max HP per 0.25s pulse
export const FOUNTAIN_PULSE_MANA_PERCENT = 0.021;            // 2.1% max MP per 0.25s pulse
export const FOUNTAIN_AREA_FALLBACK_RADIUS_METERS = 22.0;   // Fallback radius around spawn center


