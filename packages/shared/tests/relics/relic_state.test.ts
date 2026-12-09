import { describe, it, expect } from 'vitest';
import {
  RELIC_INITIAL_SPAWN_SECONDS,
  RELIC_RESPAWN_SECONDS,
  HARVEST_VALLEY_RELICS,
  computeRelicRestore,
  createInitialRelic,
  stepRelic,
} from '../../src/relics';

describe('Health Relic State Machine', () => {
  it('remains unspawned before 1:55 (115s) and spawns at 115s', () => {
    const relic = createInitialRelic(HARVEST_VALLEY_RELICS.relic_center!);
    expect(relic.state).toBe('UNSPAWNED');

    const earlyStep = stepRelic(
      relic,
      [{ id: 1, team: 'blue', isDead: false, healthRatio: 0.5, distanceMeters: 0.5 }],
      1.0,
      100
    );
    expect(relic.state).toBe('UNSPAWNED');
    expect(relic.respawnRemainingSec).toBe(15);
    expect(earlyStep.pickedUpEvent).toBeUndefined();

    const spawnStep = stepRelic(relic, [], 1.0, RELIC_INITIAL_SPAWN_SECONDS);
    expect(relic.state).toBe('AVAILABLE');
    expect(relic.respawnRemainingSec).toBe(0);
    expect(spawnStep.spawnedEvent).toBe(true);
  });

  it('ignores dead champions and picks up for the most injured alive champion', () => {
    const relic = createInitialRelic(HARVEST_VALLEY_RELICS.relic_center!);
    stepRelic(relic, [], 0, RELIC_INITIAL_SPAWN_SECONDS);
    expect(relic.state).toBe('AVAILABLE');

    const pickupStep = stepRelic(
      relic,
      [
        { id: 1, team: 'blue', isDead: true, healthRatio: 0.0, distanceMeters: 0.2 },
        { id: 2, team: 'blue', isDead: false, healthRatio: 0.9, distanceMeters: 0.3 },
        { id: 3, team: 'red', isDead: false, healthRatio: 0.4, distanceMeters: 1.5 },
      ],
      0.033,
      120
    );

    expect(pickupStep.pickedUpEvent).toEqual({
      gameTime: 120,
      relicId: 'relic_center',
      recipientId: 3,
      recipientTeam: 'red',
    });
    expect(relic.state).toBe('ON_COOLDOWN');
    expect(relic.respawnRemainingSec).toBe(RELIC_RESPAWN_SECONDS);
  });

  it('respawns after 90 seconds cooldown expires', () => {
    const relic = createInitialRelic(HARVEST_VALLEY_RELICS.relic_center!);
    stepRelic(relic, [], 0, RELIC_INITIAL_SPAWN_SECONDS);
    stepRelic(
      relic,
      [{ id: 1, team: 'blue', isDead: false, healthRatio: 0.6, distanceMeters: 0.4 }],
      0.1,
      120
    );
    expect(relic.state).toBe('ON_COOLDOWN');

    stepRelic(
      relic,
      [{ id: 2, team: 'red', isDead: false, healthRatio: 0.5, distanceMeters: 0.4 }],
      50,
      170
    );
    expect(relic.state).toBe('ON_COOLDOWN');
    expect(relic.respawnRemainingSec).toBe(40);

    const respawnStep = stepRelic(relic, [], 40, 210);
    expect(relic.state).toBe('AVAILABLE');
    expect(relic.respawnRemainingSec).toBe(0);
    expect(respawnStep.spawnedEvent).toBe(true);
  });

  it('computes level-scaled health and mana restoration', () => {
    expect(computeRelicRestore(1)).toEqual({ healthRestore: 108, manaRestore: 60 });
    expect(computeRelicRestore(18)).toEqual({ healthRestore: 414, manaRestore: 230 });
  });
});
