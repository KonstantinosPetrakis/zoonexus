import { describe, expect, it, vi } from 'vitest';
import {
  createGameWorld,
  HarvestValleyMapProvider,
  RecentCombatTracker,
  GameEntity,
  applyDamage,
  GameEventBus,
} from '@zoonexus/shared';
import { JungleCampManager } from '../src/jungle/jungle_camp_manager';

describe('Jungle Camp & Monster AI Simulation', () => {
  const setupTest = async () => {
    const world = createGameWorld();
    const provider = new HarvestValleyMapProvider();
    const map = await provider.loadMap('harvest_valley');
    const combatTracker = new RecentCombatTracker();
    const eventBus = new GameEventBus();
    const jungleManager = new JungleCampManager();
    jungleManager.initialize();

    let entityIdCounter = 1;
    const nextEntityId = () => entityIdCounter++;

    return { world, map, combatTracker, eventBus, jungleManager, nextEntityId };
  };

  it('monsters remain neutral and do not aggro champions that walk nearby without attacking', async () => {
    const { world, map, combatTracker, jungleManager, nextEntityId } = await setupTest();

    // Spawn camps at 100s
    jungleManager.step(world, 1.0, 100, nextEntityId, map, combatTracker, vi.fn());

    // Find blue golem camp monsters (spawn position around x: -64.14, z: 12.78)
    const golems = world.entities.filter((e) => e.monster?.campId === 'blue_golem_camp');
    expect(golems.length).toBe(2);

    const bigGolem = golems.find((g) => g.monster?.monsterType === 'big_golem')!;
    const initialPos = { x: bigGolem.position!.x, z: bigGolem.position!.z };

    // Place a champion right next to the golem (2m away, well within leash/vision)
    const champ: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: initialPos.x + 2, z: initialPos.z, yVisual: 0 },
      champion: { championId: 'kikicha' },
      health: { current: 550, max: 550 },
      stats: { attackDamage: 52, abilityPower: 0, armor: 21, magicResist: 30, moveSpeed: 335 },
    };
    world.add(champ);

    // Step several times without champion attacking
    for (let i = 0; i < 5; i++) {
      jungleManager.step(world, 0.5, 101 + i * 0.5, nextEntityId, map, combatTracker, vi.fn());
    }

    // Golems should NOT target champion and should not move
    for (const golem of golems) {
      expect(golem.combatTarget).toBeUndefined();
      expect(golem.monster?.isResetting).toBe(false);
    }
    expect(bigGolem.position!.x).toBeCloseTo(initialPos.x, 1);
    expect(bigGolem.position!.z).toBeCloseTo(initialPos.z, 1);
  });

  it('provokes the entire camp when any single monster in the camp is attacked', async () => {
    const { world, map, combatTracker, eventBus, jungleManager, nextEntityId } = await setupTest();

    // Spawn camps at 100s
    jungleManager.step(world, 1.0, 100, nextEntityId, map, combatTracker, vi.fn());

    const golems = world.entities.filter((e) => e.monster?.campId === 'blue_golem_camp');
    expect(golems.length).toBe(2);
    const bigGolem = golems.find((g) => g.monster?.monsterType === 'big_golem')!;
    const smallGolem = golems.find((g) => g.monster?.monsterType === 'small_golem')!;

    // Create champion
    const champ: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: bigGolem.position!.x + 3, z: bigGolem.position!.z, yVisual: 0 },
      champion: { championId: 'kikicha' },
      health: { current: 550, max: 550 },
      stats: { attackDamage: 52, abilityPower: 0, armor: 21, magicResist: 30, moveSpeed: 335 },
    };
    world.add(champ);

    // Champion attacks ONLY the Big Golem
    applyDamage(bigGolem, { rawAmount: 50, type: 'physical' }, world, champ);

    // Step jungle manager
    jungleManager.step(world, 0.1, 101.1, nextEntityId, map, combatTracker, vi.fn());

    // Both Big Golem and Small Golem must now target the provoking champion (camp-wide shared aggro)
    expect(bigGolem.combatTarget?.targetEntityId).toBe(champ.id);
    expect(smallGolem.combatTarget?.targetEntityId).toBe(champ.id);
  });

  it('stops pursuit at leash radius (8.5m) and resets with rapid regeneration', async () => {
    const { world, map, combatTracker, jungleManager, nextEntityId } = await setupTest();

    // Spawn camps at 100s
    jungleManager.step(world, 1.0, 100, nextEntityId, map, combatTracker, vi.fn());

    const bigGolem = world.entities.find((e) => e.monster?.monsterType === 'big_golem')!;
    const spawnX = bigGolem.monster!.spawnPosition.x;
    const spawnZ = bigGolem.monster!.spawnPosition.z;

    // Champion starts within camp clearing (4m away, < 8.5m leash)
    const champ: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: spawnX + 4, z: spawnZ, yVisual: 0 },
      champion: { championId: 'kikicha' },
      health: { current: 550, max: 550 },
      stats: { attackDamage: 52, abilityPower: 0, armor: 21, magicResist: 30, moveSpeed: 335 },
    };
    world.add(champ);

    // Damage big golem to 400 HP out of 1250
    bigGolem.health!.current = 400;
    applyDamage(bigGolem, { rawAmount: 10, type: 'physical' }, world, champ);

    // Step 1: Monster notices provoke and steps toward champ
    jungleManager.step(world, 0.5, 101, nextEntityId, map, combatTracker, vi.fn());
    expect(bigGolem.position!.x).toBeGreaterThan(spawnX);

    // Champion moves outside leash radius (> 8.5m away from camp center)
    champ.position!.x = spawnX + 15;
    champ.position!.z = spawnZ;

    // Simulate patience decay while target is outside leash:
    // With 35/sec decay, 100 patience empties in ~2.9s
    for (let t = 0; t < 15; t++) {
      jungleManager.step(world, 0.2, 101.5 + t * 0.2, nextEntityId, map, combatTracker, vi.fn());
    }

    // Patience has depleted -> monster enters resetting state
    expect(bigGolem.monster?.isResetting).toBe(true);
    expect(bigGolem.combatTarget).toBeUndefined();

    // Simulate steps until golem walks all the way back to spawn
    for (let t = 0; t < 15; t++) {
      jungleManager.step(world, 0.3, 105 + t * 0.3, nextEntityId, map, combatTracker, vi.fn());
    }

    // Once back at spawn, reset finishes and health snaps to 100%
    expect(bigGolem.monster?.isResetting).toBe(false);
    expect(bigGolem.monster?.patience).toBe(100);
    expect(bigGolem.health?.current).toBe(bigGolem.health?.max);
  });

  it('regenerates monster health when out of combat without resetting', async () => {
    const { world, map, combatTracker, eventBus, jungleManager, nextEntityId } = await setupTest();

    // Spawn camps at 100s
    jungleManager.step(world, 1.0, 100, nextEntityId, map, combatTracker, vi.fn());

    const bigGolem = world.entities.find((e) => e.monster?.monsterType === 'big_golem')!;
    const maxHP = bigGolem.health!.max;

    // Damage golem to 50% HP
    bigGolem.health!.current = maxHP * 0.5;

    // Without any provoking attacker or combat target, step 1.0s
    // 15% max HP / s should increase HP by 0.15 * maxHP
    const initialHP = bigGolem.health!.current;
    jungleManager.step(world, 1.0, 105, nextEntityId, map, combatTracker, vi.fn());

    expect(bigGolem.health!.current).toBeCloseTo(initialHP + maxHP * 0.15, 0);
  });

  it('Vilemaw remains completely stationary and never chases', async () => {
    const { world, map, combatTracker, eventBus, jungleManager, nextEntityId } = await setupTest();

    // Vilemaw spawns at 10:00 (600s)
    jungleManager.step(world, 1.0, 600, nextEntityId, map, combatTracker, vi.fn());

    const vilemaw = world.entities.find((e) => e.monster?.monsterType === 'vilemaw')!;
    expect(vilemaw).toBeDefined();
    expect(vilemaw.monster?.isEpicBoss).toBe(true);
    expect(vilemaw.stats?.moveSpeed).toBe(0);

    const initialPos = { x: vilemaw.position!.x, z: vilemaw.position!.z };

    // Place a champion 4 meters away in the pit and provoke Vilemaw
    const champ: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: initialPos.x + 4, z: initialPos.z, yVisual: 0 },
      champion: { championId: 'kikicha' },
      health: { current: 1500, max: 1500 },
      stats: { attackDamage: 80, abilityPower: 0, armor: 40, magicResist: 30, moveSpeed: 340 },
    };
    world.add(champ);

    applyDamage(vilemaw, { rawAmount: 50, type: 'physical' }, world, champ);

    // Step simulation for 5 seconds
    for (let t = 0; t < 10; t++) {
      jungleManager.step(world, 0.5, 601 + t * 0.5, nextEntityId, map, combatTracker, vi.fn());
    }

    // Vilemaw has aggro
    expect(vilemaw.combatTarget?.targetEntityId).toBe(champ.id);
    // Vilemaw position MUST NOT change at all (completely stationary)
    expect(vilemaw.position!.x).toBe(initialPos.x);
    expect(vilemaw.position!.z).toBe(initialPos.z);
  });

  it('chases and attacks champions who provoke from max auto-attack range outside leash radius', async () => {
    const { world, map, combatTracker, jungleManager, nextEntityId } = await setupTest();

    // Spawn camps at 100s
    jungleManager.step(world, 1.0, 100, nextEntityId, map, combatTracker, vi.fn());

    const bigGolem = world.entities.find((e) => e.monster?.monsterType === 'big_golem')!;
    const spawnX = bigGolem.monster!.spawnPosition.x;
    const spawnZ = bigGolem.monster!.spawnPosition.z;

    // Champion stands on the open west side at max ranged auto-attack distance (525 units = 9.45m + 0.81m hitbox = 10.26m > 8.5m leash)
    const champ: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: spawnX - 10.26, z: spawnZ, yVisual: 0 },
      champion: { championId: 'kikicha' },
      health: { current: 1200, max: 1200 },
      stats: { attackDamage: 52, abilityPower: 0, armor: 21, magicResist: 30, moveSpeed: 335 },
    };
    world.add(champ);

    applyDamage(bigGolem, { rawAmount: 25, type: 'physical' }, world, champ);

    // Step 5 seconds: golem must chase into melee range, attack the champion, and NOT reset
    const meleeHits = vi.fn();
    for (let t = 0; t < 25; t++) {
      jungleManager.step(world, 0.2, 101 + t * 0.2, nextEntityId, map, combatTracker, vi.fn(), meleeHits);
    }

    expect(bigGolem.position!.x).toBeLessThan(spawnX - 5.0);
    expect(bigGolem.position!.x).toBeGreaterThanOrEqual(spawnX - 8.51);
    expect(bigGolem.monster?.isResetting).toBe(false);
    expect(bigGolem.combatTarget?.targetEntityId).toBe(champ.id);
    expect(meleeHits).toHaveBeenCalled();
    expect(champ.health!.current).toBeLessThan(1200);
  });

  it('Vilemaw does not reset when attacked from within its attack range (13.5m > 12m leash)', async () => {
    const { world, map, combatTracker, jungleManager, nextEntityId } = await setupTest();

    jungleManager.step(world, 1.0, 600, nextEntityId, map, combatTracker, vi.fn());
    const vilemaw = world.entities.find((e) => e.monster?.monsterType === 'vilemaw')!;
    const initialPos = { x: vilemaw.position!.x, z: vilemaw.position!.z };

    // 13.5m is beyond Vilemaw's 12m leashRadius, yet within Vilemaw's 15.57m attack range
    const champ: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: initialPos.x + 13.5, z: initialPos.z, yVisual: 0 },
      champion: { championId: 'kikicha' },
      health: { current: 2000, max: 2000 },
      stats: { attackDamage: 80, abilityPower: 0, armor: 40, magicResist: 30, moveSpeed: 340 },
    };
    world.add(champ);

    applyDamage(vilemaw, { rawAmount: 50, type: 'physical' }, world, champ);

    for (let t = 0; t < 20; t++) {
      jungleManager.step(world, 0.2, 601 + t * 0.2, nextEntityId, map, combatTracker, vi.fn());
    }

    expect(vilemaw.monster?.isResetting).toBe(false);
    expect(vilemaw.monster?.patience).toBe(100);
    expect(vilemaw.combatTarget?.targetEntityId).toBe(champ.id);
  });
});
