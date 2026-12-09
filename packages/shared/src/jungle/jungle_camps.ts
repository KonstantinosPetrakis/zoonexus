import { JungleCampDefinition } from './types';

export const JUNGLE_INITIAL_SPAWN_SECONDS = 100; // 1:40
export const JUNGLE_RESPAWN_COOLDOWN_SECONDS = 50; // 50s respawn
export const DEFAULT_CAMP_LEASH_RADIUS = 8.5; // ~8.5m camp clearing boundary

export const HARVEST_VALLEY_CAMPS: Record<string, JungleCampDefinition> = {
  blue_golem_camp: {
    id: 'blue_golem_camp',
    name: 'Blue Golem Camp',
    position: { x: -64.14, z: 12.78 },
    leashRadius: DEFAULT_CAMP_LEASH_RADIUS,
    initialSpawnSeconds: JUNGLE_INITIAL_SPAWN_SECONDS,
    respawnSeconds: JUNGLE_RESPAWN_COOLDOWN_SECONDS,
    monsters: [
      { type: 'big_golem', offset: { x: 0, z: 0 } },
      { type: 'small_golem', offset: { x: 1.5, z: 1.2 } },
    ],
  },
  blue_wolf_camp: {
    id: 'blue_wolf_camp',
    name: 'Blue Wolf Camp',
    position: { x: -86.12, z: -44.72 },
    leashRadius: DEFAULT_CAMP_LEASH_RADIUS,
    initialSpawnSeconds: JUNGLE_INITIAL_SPAWN_SECONDS,
    respawnSeconds: JUNGLE_RESPAWN_COOLDOWN_SECONDS,
    monsters: [
      { type: 'giant_wolf', offset: { x: 0, z: 0 } },
      { type: 'lesser_wolf', offset: { x: -1.2, z: 1.0 } },
      { type: 'lesser_wolf', offset: { x: 1.2, z: 1.0 } },
    ],
  },
  blue_wraith_camp: {
    id: 'blue_wraith_camp',
    name: 'Blue Wraith Camp',
    position: { x: -40.54, z: -39.24 },
    leashRadius: DEFAULT_CAMP_LEASH_RADIUS,
    initialSpawnSeconds: JUNGLE_INITIAL_SPAWN_SECONDS,
    respawnSeconds: JUNGLE_RESPAWN_COOLDOWN_SECONDS,
    monsters: [
      { type: 'big_wraith', offset: { x: 0, z: 0 } },
      { type: 'lesser_wraith', offset: { x: -1.0, z: -1.0 } },
      { type: 'lesser_wraith', offset: { x: 1.0, z: -1.0 } },
    ],
  },
  red_golem_camp: {
    id: 'red_golem_camp',
    name: 'Red Golem Camp',
    position: { x: 63.61, z: 11.89 },
    leashRadius: DEFAULT_CAMP_LEASH_RADIUS,
    initialSpawnSeconds: JUNGLE_INITIAL_SPAWN_SECONDS,
    respawnSeconds: JUNGLE_RESPAWN_COOLDOWN_SECONDS,
    monsters: [
      { type: 'big_golem', offset: { x: 0, z: 0 } },
      { type: 'small_golem', offset: { x: -1.5, z: 1.2 } },
    ],
  },
  red_wolf_camp: {
    id: 'red_wolf_camp',
    name: 'Red Wolf Camp',
    position: { x: 85.75, z: -46.35 },
    leashRadius: DEFAULT_CAMP_LEASH_RADIUS,
    initialSpawnSeconds: JUNGLE_INITIAL_SPAWN_SECONDS,
    respawnSeconds: JUNGLE_RESPAWN_COOLDOWN_SECONDS,
    monsters: [
      { type: 'giant_wolf', offset: { x: 0, z: 0 } },
      { type: 'lesser_wolf', offset: { x: -1.2, z: 1.0 } },
      { type: 'lesser_wolf', offset: { x: 1.2, z: 1.0 } },
    ],
  },
  red_wraith_camp: {
    id: 'red_wraith_camp',
    name: 'Red Wraith Camp',
    position: { x: 43.19, z: -38.73 },
    leashRadius: DEFAULT_CAMP_LEASH_RADIUS,
    initialSpawnSeconds: JUNGLE_INITIAL_SPAWN_SECONDS,
    respawnSeconds: JUNGLE_RESPAWN_COOLDOWN_SECONDS,
    monsters: [
      { type: 'big_wraith', offset: { x: 0, z: 0 } },
      { type: 'lesser_wraith', offset: { x: -1.0, z: -1.0 } },
      { type: 'lesser_wraith', offset: { x: 1.0, z: -1.0 } },
    ],
  },
  boss_vilemaw: {
    id: 'boss_vilemaw',
    name: 'Vilemaw Pit',
    position: { x: 2.45, z: 55.21 },
    leashRadius: 12.0, // ~12m pit boundary (Vilemaw is stationary and does not chase)
    initialSpawnSeconds: JUNGLE_INITIAL_SPAWN_SECONDS,
    respawnSeconds: 300, // 5 minutes epic respawn
    monsters: [
      { type: 'vilemaw', offset: { x: 0, z: 0 } },
    ],
  },
};
