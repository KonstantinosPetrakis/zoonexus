export type AltarState =
  | 'LOCKED_PRE_MATCH'
  | 'UNLOCKED'
  | 'CAPTURING'
  | 'LOCKED_POST_CAPTURE';

export const ALTAR_UNLOCK_TIME_SECONDS = 180; // 3:00 into the match
export const ALTAR_LOCKOUT_DURATION_SECONDS = 90; // 90 seconds lockout after capture
export const ALTAR_ABANDON_GRACE_SECONDS = 1.0; // Grace window before abandoned partial progress resets
export const ALTAR_ABANDON_DECAY_RATE = 0.5; // 50%/s decay back to resting state when abandoned

export interface AltarDefinition {
  id: string;
  name: string;
  position: { x: number; z: number };
  radius: number; // in world meters
  initialTeam: 'blue' | 'red' | 'neutral';
}

export interface AltarData {
  id: string;
  name: string;
  position: { x: number; z: number };
  radius: number;
  state: AltarState;
  controllingTeam: 'blue' | 'red' | 'neutral';
  capturingTeam: 'blue' | 'red' | null;
  captureProgress: number; // 0.0 to 1.0
  lockoutRemainingSec: number;
  abandonElapsedSec?: number;
}

export const HARVEST_VALLEY_ALTARS: Record<string, AltarDefinition> = {
  altar_west: {
    id: 'altar_west',
    name: 'West Altar',
    position: { x: -59.96, z: -19.09 },
    radius: 12.52,
    initialTeam: 'neutral',
  },
  altar_east: {
    id: 'altar_east',
    name: 'East Altar',
    position: { x: 59.14, z: -20.22 },
    radius: 10.54,
    initialTeam: 'neutral',
  },
};

/**
 * Capture duration rules:
 * 1 Champion: ~8–9 seconds (8.5s)
 * 2 Champions: ~5–6 seconds (5.5s)
 * 3 Champions: ~3–4 seconds (3.5s)
 */
export function getCaptureRate(netChampionAdvantage: number): number {
  if (netChampionAdvantage <= 0) return 0;
  if (netChampionAdvantage === 1) return 1 / 8.5; // ~0.1176 progress / sec
  if (netChampionAdvantage === 2) return 1 / 5.5; // ~0.1818 progress / sec
  return 1 / 3.5; // ~0.2857 progress / sec for 3+
}
