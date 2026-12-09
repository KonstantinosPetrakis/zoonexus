export type RelicState = 'UNSPAWNED' | 'AVAILABLE' | 'ON_COOLDOWN';

export const RELIC_INITIAL_SPAWN_SECONDS = 115; // 1:55 into the match (Harvest Valley)
export const RELIC_RESPAWN_SECONDS = 90; // 90 seconds respawn after pickup
export const RELIC_PICKUP_RADIUS_METERS = 2.5;

export interface RelicDefinition {
  id: string;
  name: string;
  position: { x: number; z: number };
  pickupRadius: number; // in world meters
}

export interface RelicData {
  id: string;
  name: string;
  position: { x: number; z: number };
  pickupRadius: number;
  state: RelicState;
  respawnRemainingSec: number;
}

export const HARVEST_VALLEY_RELICS: Record<string, RelicDefinition> = {
  relic_center: {
    id: 'relic_center',
    name: 'Center Health Relic',
    position: { x: -0.34, z: -19.5 },
    pickupRadius: RELIC_PICKUP_RADIUS_METERS,
  },
};

export function computeRelicRestore(championLevel: number): {
  healthRestore: number;
  manaRestore: number;
} {
  const level = Math.max(1, Math.min(18, Math.floor(championLevel)));
  return {
    healthRestore: Math.round(90 + 18 * level),
    manaRestore: Math.round(50 + 10 * level),
  };
}
