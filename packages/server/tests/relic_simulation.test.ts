import { describe, it, expect, vi } from 'vitest';
import {
  GameEntity,
  RELIC_INITIAL_SPAWN_SECONDS,
  RELIC_RESPAWN_SECONDS,
  HARVEST_VALLEY_RELICS,
  computeRelicRestore,
  createGameWorld,
} from '@zoonexus/shared';
import { RelicManager } from '../src/relics/relic_manager';
import { buildEntitySnapshots } from '../src/room/snapshot_builder';

describe('Center Health Relic Simulation', () => {
  it('spawns relic_center, restores HP & Mana on pickup, and enters 90s respawn cooldown', () => {
    const world = createGameWorld();
    const relicManager = new RelicManager();
    let nextId = 1;
    relicManager.initialize(world, () => nextId++);

    const relicPos = HARVEST_VALLEY_RELICS.relic_center!.position;
    const champ: GameEntity = {
      id: nextId++,
      team: 'blue',
      position: { x: relicPos.x, z: relicPos.z, yVisual: 0 },
      champion: { championId: 'kikicha' },
      progression: { level: 3, currentXP: 0, targetXP: 480, totalXP: 660 },
      health: { current: 200, max: 700 },
      mana: { current: 50, max: 450 },
    };
    world.add(champ);

    // Before 115s: unspawned, no heal
    const onPickup = vi.fn();
    relicManager.step(world, 1.0, 100, onPickup);
    expect(onPickup).not.toHaveBeenCalled();
    expect(champ.health!.current).toBe(200);
    expect(champ.mana!.current).toBe(50);

    // At 115s: spawns and heals immediately when champion stands on it
    relicManager.step(world, 0.1, RELIC_INITIAL_SPAWN_SECONDS, onPickup);
    const expected = computeRelicRestore(3);
    expect(onPickup).toHaveBeenCalledTimes(1);
    expect(champ.health!.current).toBe(200 + expected.healthRestore);
    expect(champ.mana!.current).toBe(50 + expected.manaRestore);

    // Snapshot reflects ON_COOLDOWN and respawn timer
    const snaps = buildEntitySnapshots(world, [], undefined, RELIC_INITIAL_SPAWN_SECONDS, Date.now());
    const relicSnap = snaps.find((s) => s.entityType === 'relic');
    expect(relicSnap).toBeDefined();
    expect(relicSnap?.relicId).toBe('relic_center');
    expect(relicSnap?.relicState).toBe('ON_COOLDOWN');
    expect(relicSnap?.relicRespawnSec).toBe(RELIC_RESPAWN_SECONDS);
  });

  it('does not trigger pickup for champions in stasis or outside pickup radius', () => {
    const world = createGameWorld();
    const relicManager = new RelicManager();
    let nextId = 1;
    relicManager.initialize(world, () => nextId++);

    const relicPos = HARVEST_VALLEY_RELICS.relic_center!.position;
    const farChamp: GameEntity = {
      id: nextId++,
      team: 'blue',
      position: { x: relicPos.x + 5.0, z: relicPos.z, yVisual: 0 },
      champion: { championId: 'kikicha' },
      health: { current: 200, max: 700 },
      mana: { current: 100, max: 450 },
    };
    const stasisChamp: GameEntity = {
      id: nextId++,
      team: 'red',
      position: { x: relicPos.x, z: relicPos.z, yVisual: 0 },
      champion: { championId: 'kikicha' },
      stasisUntilSimSec: 130,
      health: { current: 200, max: 700 },
      mana: { current: 100, max: 450 },
    };
    world.add(farChamp);
    world.add(stasisChamp);

    const onPickup = vi.fn();
    relicManager.step(world, 0.1, RELIC_INITIAL_SPAWN_SECONDS + 1, onPickup);
    expect(onPickup).not.toHaveBeenCalled();
    expect(relicManager.getRelic('relic_center')?.state).toBe('AVAILABLE');
  });
});
