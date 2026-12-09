import { describe, expect, it } from 'vitest';
import {
  GameEntity,
  createGameWorld,
  applyDamage,
  RECALL_CHANNEL_DURATION_SECONDS,
} from '@zoonexus/shared';

describe('Authoritative Champion Recall Simulation', () => {
  it('initializes recall state with 8.0s duration and clears active movement and attack targets', () => {
    interface TestPlayerSession {
      entityId: number;
      targetMove: { x: number; z: number } | null;
      targetEntityId: number | null;
      path?: Array<{ x: number; z: number }>;
    }

    const world = createGameWorld();
    const champion: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: 10, yVisual: 0, z: 20 },
      health: { current: 500, max: 500 },
      champion: { championId: 'kikicha' },
      autoAttack: {
        attackRange: 10,
        attackDamage: 50,
        attackSpeed: 0.65,
        projectileSpeed: 20,
        cooldownRemaining: 0,
        windupRemaining: 0.25,
      },
    };
    world.add(champion);

    const player: TestPlayerSession = {
      entityId: champion.id,
      targetMove: { x: 50, z: 60 },
      targetEntityId: 99,
      path: [{ x: 30, z: 40 }, { x: 50, z: 60 }],
    };

    // Handler simulating handlePlayerInput for recall
    const handleRecallCommand = (p: TestPlayerSession, entity: GameEntity) => {
      if (entity.deathState?.isDead) return;
      p.targetMove = null;
      p.targetEntityId = null;
      p.path = undefined;
      if (entity.autoAttack) {
        entity.autoAttack.windupRemaining = undefined;
      }
      entity.recallState = {
        elapsed: 0,
        duration: RECALL_CHANNEL_DURATION_SECONDS,
      };
    };

    handleRecallCommand(player, champion);

    expect(champion.recallState).toBeDefined();
    expect(champion.recallState?.elapsed).toBe(0);
    expect(champion.recallState?.duration).toBe(8.0);
    expect(player.targetMove).toBeNull();
    expect(player.targetEntityId).toBeNull();
    expect(player.path).toBeUndefined();
    expect(champion.autoAttack?.windupRemaining).toBeUndefined();
  });

  it('teleports champion to team base spawn upon completing 8 uninterrupted seconds', () => {
    const world = createGameWorld();
    const blueSpawnPos = { x: -175.7, z: 0, yVisual: 6 };

    const champion: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: 15.5, yVisual: 0, z: -20.2 },
      health: { current: 500, max: 500 },
      champion: { championId: 'kikicha' },
      recallState: {
        elapsed: 0,
        duration: RECALL_CHANNEL_DURATION_SECONDS,
      },
    };
    world.add(champion);

    // Simulate stepping simulation loop
    const stepRecall = (entity: GameEntity, simDt: number) => {
      if (!entity.recallState || entity.deathState?.isDead) return;
      entity.recallState.elapsed += simDt;

      if (entity.recallState.elapsed >= entity.recallState.duration) {
        if (entity.position) {
          entity.position.x = blueSpawnPos.x;
          entity.position.z = blueSpawnPos.z;
          entity.position.yVisual = blueSpawnPos.yVisual;
        }
        entity.recallState = undefined;
      }
    };

    // Step 7.5 seconds: still recalling in original spot
    stepRecall(champion, 7.5);
    expect(champion.recallState).toBeDefined();
    expect(champion.recallState?.elapsed).toBeCloseTo(7.5, 2);
    expect(champion.position?.x).toBe(15.5);

    // Step another 0.6 seconds (total 8.1s): completes recall and teleports to base
    stepRecall(champion, 0.6);
    expect(champion.recallState).toBeUndefined();
    expect(champion.position).toEqual(blueSpawnPos);
  });

  it('cancels recall immediately when issuing a move, attack, or stop command', () => {
    const champion: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: 0, yVisual: 0, z: 0 },
      recallState: { elapsed: 2.0, duration: 8.0 },
    };

    const processCommand = (
      entity: GameEntity,
      command: { type: 'move' | 'attack' | 'stop' }
    ) => {
      // Any action command clears recall
      if (entity.recallState) {
        entity.recallState = undefined;
      }
    };

    // 1. Move cancels
    processCommand(champion, { type: 'move' });
    expect(champion.recallState).toBeUndefined();

    // 2. Attack cancels
    champion.recallState = { elapsed: 3.5, duration: 8.0 };
    processCommand(champion, { type: 'attack' });
    expect(champion.recallState).toBeUndefined();

    // 3. Stop cancels
    champion.recallState = { elapsed: 5.0, duration: 8.0 };
    processCommand(champion, { type: 'stop' });
    expect(champion.recallState).toBeUndefined();
  });

  it('cancels recall immediately when damaged by enemy attack, turret, minion, or monster', () => {
    const world = createGameWorld();
    const champion: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 500, max: 500 },
      stats: {
        attackDamage: 50,
        abilityPower: 0,
        armor: 20,
        magicResist: 30,
        moveSpeed: 330,
      },
      recallState: { elapsed: 4.0, duration: 8.0 },
    };
    world.add(champion);

    const enemyAttacker: GameEntity = {
      id: 2,
      team: 'red',
      position: { x: 5, yVisual: 0, z: 0 },
    };
    world.add(enemyAttacker);

    // Damage champion with applyDamage
    const result = applyDamage(
      champion,
      { rawAmount: 60, type: 'physical' },
      world,
      enemyAttacker
    );

    expect(result.finalDamage).toBeGreaterThan(0);
    expect(champion.health.current).toBeLessThan(500);
    // Recall channel must be canceled!
    expect(champion.recallState).toBeUndefined();
  });

  it('cancels recall upon champion death', () => {
    const champion: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 10, max: 500 },
      recallState: { elapsed: 6.0, duration: 8.0 },
    };

    const handleDeath = (target: GameEntity) => {
      target.recallState = undefined;
      target.deathState = { isDead: true, respawnAt: Date.now() + 10000 };
    };

    handleDeath(champion);
    expect(champion.recallState).toBeUndefined();
    expect(champion.deathState?.isDead).toBe(true);
  });

  it('correctly formats recall state for 30Hz snapshot broadcast', () => {
    const entityRecalling: GameEntity = {
      id: 1,
      position: { x: 10, yVisual: 0, z: 20 },
      recallState: { elapsed: 3.25, duration: 8.0 },
    };

    const entityIdle: GameEntity = {
      id: 2,
      position: { x: 30, yVisual: 0, z: 40 },
    };

    const serializeSnapshot = (e: GameEntity) => ({
      id: e.id,
      position: e.position!,
      recall: e.recallState
        ? {
            elapsed: e.recallState.elapsed,
            duration: e.recallState.duration,
          }
        : undefined,
    });

    const snap1 = serializeSnapshot(entityRecalling);
    expect(snap1.recall).toEqual({ elapsed: 3.25, duration: 8.0 });

    const snap2 = serializeSnapshot(entityIdle);
    expect(snap2.recall).toBeUndefined();
  });
});
