import { describe, expect, it } from 'vitest';
import { HARVEST_VALLEY_CAMPS } from '@zoonexus/shared';
import { MinimapCampTracker } from '../src/game/minimap_camp_tracker';
import { MinimapEntityMarker } from '../src/game/minimap_types';

describe('MinimapCampTracker', () => {
  it('shows unspawned before 100s and marks alive after initial spawn without server leakage', () => {
    const tracker = new MinimapCampTracker();
    const neverVisible = () => false;

    const preSpawn = tracker.update(45, [], neverVisible);
    expect(preSpawn.every((c) => c.status === 'unspawned')).toBe(true);

    const postSpawn = tracker.update(105, [], neverVisible);
    expect(postSpawn.every((c) => c.status === 'alive')).toBe(true);
  });

  it('marks a camp cleared only when allied vision directly observes the camp empty, then respawns after cooldown', () => {
    const tracker = new MinimapCampTracker();
    const wolfCamp = HARVEST_VALLEY_CAMPS.blue_wolf_camp!;

    // First spawn observed with live monster visible
    const monsterMarker: MinimapEntityMarker = {
      id: 901,
      entityType: 'monster',
      team: 'neutral',
      x: wolfCamp.position.x,
      z: wolfCamp.position.z,
      isDead: false,
      isFogged: false,
      isLocal: false,
      monsterType: 'giant_wolf',
    };
    const seeWolfPos = (x: number, z: number) =>
      Math.hypot(x - wolfCamp.position.x, z - wolfCamp.position.z) < 2;

    let states = tracker.update(105, [monsterMarker], seeWolfPos);
    const wolfAlive = states.find((c) => c.campId === 'blue_wolf_camp');
    expect(wolfAlive?.status).toBe('alive');
    expect(wolfAlive?.hasVisibleMonsters).toBe(true);

    // Player walks away (fog covers camp), enemy steals it: client still remembers it alive
    states = tracker.update(120, [], () => false);
    expect(states.find((c) => c.campId === 'blue_wolf_camp')?.status).toBe('alive');

    // Player scouts empty wolf pit at t=125 -> camp cleared until t=125 + 50s = 175s
    states = tracker.update(125, [], seeWolfPos);
    expect(states.find((c) => c.campId === 'blue_wolf_camp')?.status).toBe('cleared');

    states = tracker.update(170, [], () => false);
    expect(states.find((c) => c.campId === 'blue_wolf_camp')?.status).toBe('cleared');

    // Past respawn cooldown -> alive again
    states = tracker.update(176, [], () => false);
    expect(states.find((c) => c.campId === 'blue_wolf_camp')?.status).toBe('alive');
  });
});
