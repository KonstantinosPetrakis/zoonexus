import { describe, expect, it } from 'vitest';
import {
  stepTowards,
  stepTowardsWithCollisions,
  resolveMinionSeparation,
  resolveWorldEntityCollisions,
  isEntityDead,
  canEntityMove,
  moveEntityTo,
  displaceEntityBy,
  applyCrowdControl,
} from '../../src/movement/movement2d';
import { applyDamage } from '../../src/combat/combat_system';
import { createGameWorld, GameEntity } from '../../src/ecs/types';
import { getLandmarkCollisionRadius, MapDefinition } from '../../src/map/types';

describe('Movement2D Stepping', () => {
  it('moves toward target by speed * dt', () => {
    const current = { x: 0, z: 0 };
    const target = { x: 10, z: 0 };
    const speed = 10;
    const dt = 0.5; // should travel 5 units

    const res = stepTowards(current, target, speed, dt);
    expect(res.nextPos.x).toBeCloseTo(5, 4);
    expect(res.nextPos.z).toBeCloseTo(0, 4);
    expect(res.arrived).toBe(false);
  });

  it('detects arrival when step exceeds remaining distance', () => {
    const current = { x: 0, z: 0 };
    const target = { x: 2, z: 0 };
    const speed = 10;
    const dt = 0.5; // step = 5 > distance = 2

    const res = stepTowards(current, target, speed, dt);
    expect(res.nextPos.x).toBe(2);
    expect(res.nextPos.z).toBe(0);
    expect(res.arrived).toBe(true);
  });

  it('prevents walking outside map boundaries', () => {
    const dummyMap: MapDefinition = {
      id: 'test',
      name: 'Test',
      bounds: { min: { x: -10, z: -10 }, max: { x: 10, z: 10 } },
      platforms: [],
      ramps: [],
      staticObstacles: [],
      spawns: [],
      landmarks: [],
    };

    // Step 1: Moves to boundary limit (max x = 10 - radius 1 = 9)
    const step1 = stepTowardsWithCollisions({ x: 8, z: 0 }, { x: 20, z: 0 }, 10, 1, 1, dummyMap);
    expect(step1.nextPos.x).toBe(9);

    // Step 2: At boundary, further movement outside is blocked and marked arrived
    const step2 = stepTowardsWithCollisions({ x: 9, z: 0 }, { x: 20, z: 0 }, 10, 1, 1, dummyMap);
    expect(step2.nextPos.x).toBe(9);
    expect(step2.arrived).toBe(true);
  });

  it('blocks movement through static obstacles and allows sliding', () => {
    const dummyMap: MapDefinition = {
      id: 'test',
      name: 'Test',
      bounds: { min: { x: -100, z: -100 }, max: { x: 100, z: 100 } },
      platforms: [],
      ramps: [],
      staticObstacles: [
        // Wall between x = 4 and 6, z between -10 and 10
        [
          { x: 4, z: -10 },
          { x: 6, z: -10 },
          { x: 6, z: 10 },
          { x: 4, z: 10 },
        ],
      ],
      spawns: [],
      landmarks: [],
    };

    // Try to walk straight into the wall from x = 2 to x = 8 at z = 0 (wall is at x=4)
    const res = stepTowardsWithCollisions({ x: 2, z: 0 }, { x: 8, z: 0 }, 10, 0.5, 0.8, dummyMap);
    // Stopped before the wall surface (x <= 3.2, never penetrates into [4, 6])
    expect(res.nextPos.x).toBeLessThanOrEqual(3.2);
    expect(res.nextPos.x).toBeGreaterThan(2);
  });

  it('slides smoothly along angled diagonal walls without getting stuck', () => {
    const diagonalMap: MapDefinition = {
      id: 'test_diag',
      name: 'Diagonal Test',
      bounds: { min: { x: -100, z: -100 }, max: { x: 100, z: 100 } },
      platforms: [],
      ramps: [],
      staticObstacles: [
        // 45-degree angled wall
        [
          { x: 5, z: -10 },
          { x: 15, z: 10 },
          { x: 17, z: 10 },
          { x: 7, z: -10 },
        ],
      ],
      spawns: [],
      landmarks: [],
    };

    // Moving straight East from (8.5, 0) towards (20, 0) directly into the 45-degree wall at x=10
    const res = stepTowardsWithCollisions({ x: 8.5, z: 0 }, { x: 20, z: 0 }, 10, 0.5, 0.8, diagonalMap);

    // Should NOT get stuck at (3, 0): character must slide along the diagonal wall towards positive Z
    expect(res.nextPos.x).toBeGreaterThan(3);
    expect(res.nextPos.z).toBeGreaterThan(0);
    expect(res.arrived).toBe(false);
  });

  it('blocks character from passing through objectives (turrets, inhibitors, nexus)', () => {
    const objectiveMap: MapDefinition = {
      id: 'test_obj',
      name: 'Test Objectives',
      bounds: { min: { x: -100, z: -100 }, max: { x: 100, z: 100 } },
      platforms: [],
      ramps: [],
      staticObstacles: [],
      spawns: [],
      landmarks: [
        {
          id: 'turret_1',
          name: 'Outer Turret',
          type: 'turret',
          team: 'red',
          position: { x: 10, z: 0 },
          height: 0,
          radius: 3.5,
          colorHex: '#ff0000',
        },
        {
          id: 'inhibitor_1',
          name: 'Mid Inhibitor',
          type: 'inhibitor',
          team: 'red',
          position: { x: 30, z: 0 },
          height: 0,
          radius: 4.0,
          colorHex: '#ff0000',
        },
        {
          id: 'nexus_1',
          name: 'Nexus',
          type: 'nexus',
          team: 'red',
          position: { x: 50, z: 0 },
          height: 0,
          radius: 6.0,
          colorHex: '#ff0000',
        },
        {
          id: 'bush_1',
          name: 'Brush',
          type: 'bush',
          team: 'neutral',
          position: { x: -20, z: 0 },
          height: 0,
          radius: 5.0,
          colorHex: '#00ff00',
        },
      ],
    };

    const charRadius = 0.8;

    // 1. Try to walk straight into turret_1 (center at x=10, radius 3.5) from x=0 to x=10
    // Character boundary should stop before x = 10 - (3.5 + 0.8) = 5.7
    const resTurret = stepTowardsWithCollisions(
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      20,
      1,
      charRadius,
      objectiveMap
    );
    expect(resTurret.nextPos.x).toBeLessThanOrEqual(5.701);
    expect(resTurret.nextPos.x).toBeGreaterThan(5.5);

    // Repeated step while blocked marks arrived as true
    const resBlocked = stepTowardsWithCollisions(
      resTurret.nextPos,
      { x: 10, z: 0 },
      20,
      1,
      charRadius,
      objectiveMap
    );
    expect(resBlocked.arrived).toBe(true);

    // 2. Try to walk straight into inhibitor_1 (center at x=30, radius 4.0) from x=20
    // Should stop before x = 30 - (4.0 + 0.8) = 25.2
    const resInhib = stepTowardsWithCollisions(
      { x: 20, z: 0 },
      { x: 30, z: 0 },
      20,
      1,
      charRadius,
      objectiveMap
    );
    expect(resInhib.nextPos.x).toBeLessThanOrEqual(25.201);
    expect(resInhib.nextPos.x).toBeGreaterThan(24.5);

    // 3. Try to walk straight into nexus_1 (center at x=50, radius 6.0) from x=40
    // Should stop before x = 50 - (6.0 + 0.8) = 43.2
    const resNexus = stepTowardsWithCollisions(
      { x: 40, z: 0 },
      { x: 50, z: 0 },
      20,
      1,
      charRadius,
      objectiveMap
    );
    expect(resNexus.nextPos.x).toBeLessThanOrEqual(43.201);
    expect(resNexus.nextPos.x).toBeGreaterThan(42.5);

    // 4. Non-blocking landmarks like bushes should NOT block movement
    const resBush = stepTowardsWithCollisions(
      { x: -30, z: 0 },
      { x: -10, z: 0 },
      20,
      0.5,
      charRadius,
      objectiveMap
    );
    // Traveled 10 units straight through the bush to -20
    expect(resBush.nextPos.x).toBeCloseTo(-20, 2);
  });

  it('allows destroyed objectives to be passed through', () => {
    const objectiveMap: MapDefinition = {
      id: 'test_destroyed',
      name: 'Test Destroyed',
      bounds: { min: { x: -100, z: -100 }, max: { x: 100, z: 100 } },
      platforms: [],
      ramps: [],
      staticObstacles: [],
      spawns: [],
      landmarks: [
        {
          id: 'turret_dead',
          name: 'Destroyed Turret',
          type: 'turret',
          team: 'red',
          position: { x: 10, z: 0 },
          height: 0,
          radius: 3.5,
          colorHex: '#ff0000',
          destroyed: true,
        },
      ],
    };

    const res = stepTowardsWithCollisions(
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      10,
      1,
      0.8,
      objectiveMap
    );
    // Destroyed turret does not block: moves directly to target
    expect(res.nextPos.x).toBe(10);
    expect(res.arrived).toBe(true);
  });

  it('blocks character from walking through Harvest Valley objectives', async () => {
    const { HARVEST_VALLEY_MAP } = await import('../../src/map/harvest_valley');

    // Test with Blue Bot Turret at x: -80.64, z: -77.92, radius: 4.69
    const blueBotTurret = HARVEST_VALLEY_MAP.landmarks.find((l) => l.id === 'blue_bot_turret');
    expect(blueBotTurret).toBeDefined();

    const charRadius = 0.8;
    const startX = blueBotTurret!.position.x - 15;
    const startZ = blueBotTurret!.position.z;

    // Walk towards the turret center
    const res = stepTowardsWithCollisions(
      { x: startX, z: startZ },
      blueBotTurret!.position,
      30,
      1,
      charRadius,
      HARVEST_VALLEY_MAP
    );

    // Distance to turret center must not be less than turret collision radius + char radius
    const distToTurret = Math.hypot(
      res.nextPos.x - blueBotTurret!.position.x,
      res.nextPos.z - blueBotTurret!.position.z
    );
    expect(distToTurret).toBeGreaterThanOrEqual(
      getLandmarkCollisionRadius(blueBotTurret!) + charRadius - 0.01
    );
  });

  it('resolves mutual minion collisions and prevents overlapping/stacking', () => {
    const minions = [
      { id: 1, position: { x: 0, z: 0 } },
      { id: 2, position: { x: 0.1, z: 0 } }, // Overlapping (dist = 0.1m < 1.1m)
    ];

    resolveMinionSeparation(minions, 0.55);

    const dist = Math.hypot(
      minions[0]!.position.x - minions[1]!.position.x,
      minions[0]!.position.z - minions[1]!.position.z
    );
    expect(dist).toBeGreaterThanOrEqual(1.09);
  });

  describe('resolveWorldEntityCollisions (League 100% Collision)', () => {
    it('separates adjacent minions so their distance exceeds health bar width', () => {
      const minionA: GameEntity = {
        id: 1,
        position: { x: 0, z: 0, yVisual: 0 },
        minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
        health: { current: 475, max: 475 },
        team: 'blue',
      };
      const minionB: GameEntity = {
        id: 2,
        position: { x: 0.1, z: 0, yVisual: 0 },
        minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
        health: { current: 475, max: 475 },
        team: 'blue',
      };

      resolveWorldEntityCollisions([minionA, minionB]);

      const dist = Math.hypot(minionA.position!.x - minionB.position!.x, minionA.position!.z - minionB.position!.z);
      // Minion melee pathingRadius: 32 units * 0.018 = 0.576m. 2 * 0.576 = 1.152m.
      // Minion health bar width: 60 units * 0.018 = 1.08m.
      // Therefore, distance >= 1.15m > 1.08m ensures health bars never overlap.
      expect(dist).toBeGreaterThanOrEqual(1.15);
    });

    it('collides friendly and enemy minions when waves clash', () => {
      const blueMinion: GameEntity = {
        id: 10,
        position: { x: 5.0, z: 0, yVisual: 0 },
        minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
        health: { current: 475, max: 475 },
        team: 'blue',
      };
      const redMinion: GameEntity = {
        id: 20,
        position: { x: 5.1, z: 0, yVisual: 0 },
        minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
        health: { current: 475, max: 475 },
        team: 'red',
      };

      resolveWorldEntityCollisions([blueMinion, redMinion]);

      const dist = Math.hypot(blueMinion.position!.x - redMinion.position!.x, blueMinion.position!.z - redMinion.position!.z);
      expect(dist).toBeGreaterThanOrEqual(1.15);
    });

    it('enforces 50/50 creep block between champion and minion without shoving minion aside', () => {
      const champion: GameEntity = {
        id: 100,
        position: { x: 10, z: 0, yVisual: 0 },
        champion: { championId: 'kikicha' },
        health: { current: 598, max: 598 },
        team: 'blue',
      };
      const minion: GameEntity = {
        id: 101,
        position: { x: 10.2, z: 0, yVisual: 0 },
        minion: { type: 'melee', lane: 'top', pathIndex: 0 },
        health: { current: 475, max: 475 },
        team: 'red',
      };

      // Initial dx = -0.2m. Overlap = (0.63 + 0.576) - 0.2 = 1.006m.
      resolveWorldEntityCollisions([champion, minion]);

      // Both yield 50% along normal
      expect(champion.position!.x).toBeLessThan(10);
      expect(minion.position!.x).toBeGreaterThan(10.2);

      const finalDist = Math.hypot(champion.position!.x - minion.position!.x, champion.position!.z - minion.position!.z);
      // R_champ (35 * 0.018 = 0.63m) + R_minion (32 * 0.018 = 0.576m) = 1.206m
      expect(finalDist).toBeGreaterThanOrEqual(1.20);
    });

    it('collides monsters with champions during jungle camp encounters', () => {
      const monster: GameEntity = {
        id: 200,
        position: { x: 20, z: 0, yVisual: 0 },
        monster: {
          campId: 'camp_wolves',
          monsterType: 'giant_wolf',
          monsterLevel: 1,
          baseGoldPayout: 65,
          baseXpPayout: 100,
          isEpicBoss: false,
          spawnPosition: { x: 20, z: 0 },
          leashRadius: 10,
          patience: 100,
          maxPatience: 100,
          isResetting: false,
        },
        health: { current: 1200, max: 1200 },
        team: 'neutral',
      };
      const champion: GameEntity = {
        id: 201,
        position: { x: 20.1, z: 0, yVisual: 0 },
        champion: { championId: 'kikicha' },
        health: { current: 598, max: 598 },
        team: 'blue',
      };

      resolveWorldEntityCollisions([monster, champion]);

      const dist = Math.hypot(monster.position!.x - champion.position!.x, monster.position!.z - champion.position!.z);
      // Giant wolf pathingRadius (45 * 0.018 = 0.81m) + Champion (35 * 0.018 = 0.63m) = 1.44m
      expect(dist).toBeGreaterThanOrEqual(1.43);
    });

    it('displaces dynamic units 100% against immobile boss without moving boss', () => {
      const vilemaw: GameEntity = {
        id: 300,
        position: { x: 0, z: 50, yVisual: 0 },
        monster: {
          campId: 'vilemaw_pit',
          monsterType: 'vilemaw',
          monsterLevel: 1,
          baseGoldPayout: 300,
          baseXpPayout: 300,
          isEpicBoss: true,
          spawnPosition: { x: 0, z: 50 },
          leashRadius: 20,
          patience: 100,
          maxPatience: 100,
          isResetting: false,
        },
        stats: {
          attackDamage: 120,
          abilityPower: 0,
          armor: 80,
          magicResist: 60,
          attackSpeed: 0.75,
          moveSpeed: 0,
        },
        health: { current: 5000, max: 5000 },
        team: 'neutral',
      };
      const champion: GameEntity = {
        id: 301,
        position: { x: 0, z: 51, yVisual: 0 }, // 1m away, well inside Vilemaw's 2.16m radius
        champion: { championId: 'kikicha' },
        health: { current: 598, max: 598 },
        team: 'blue',
      };

      resolveWorldEntityCollisions([vilemaw, champion]);

      // Vilemaw must not have moved at all
      expect(vilemaw.position!.x).toBe(0);
      expect(vilemaw.position!.z).toBe(50);

      // Champion was pushed 100% outside Vilemaw's radius + champion's radius
      const dist = Math.hypot(vilemaw.position!.x - champion.position!.x, vilemaw.position!.z - champion.position!.z);
      // Vilemaw pathingRadius (120 * 0.018 = 2.16m) + Champion (0.63m) = 2.79m
      expect(dist).toBeGreaterThanOrEqual(2.78);
    });

    it('allows ghosted champions to phase through minions without collision', () => {
      const ghostedChamp: GameEntity = {
        id: 400,
        position: { x: 0, z: 0, yVisual: 0 },
        champion: { championId: 'kikicha' },
        passives: ['ghosted'],
        health: { current: 598, max: 598 },
        team: 'blue',
      };
      const minion: GameEntity = {
        id: 401,
        position: { x: 0.1, z: 0, yVisual: 0 },
        minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
        health: { current: 475, max: 475 },
        team: 'red',
      };

      resolveWorldEntityCollisions([ghostedChamp, minion]);

      // Positions remain unchanged because ghosting bypasses unit collision
      expect(ghostedChamp.position!.x).toBe(0);
      expect(minion.position!.x).toBe(0.1);
    });

    it('ignores dead entities during collision resolution', () => {
      const deadMinion: GameEntity = {
        id: 500,
        position: { x: 0, z: 0, yVisual: 0 },
        minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
        health: { current: 0, max: 475 },
        deathState: { isDead: true, respawnAt: 0 },
        team: 'blue',
      };
      const aliveMinion: GameEntity = {
        id: 501,
        position: { x: 0.1, z: 0, yVisual: 0 },
        minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
        health: { current: 475, max: 475 },
        team: 'blue',
      };

      resolveWorldEntityCollisions([deadMinion, aliveMinion]);

      expect(deadMinion.position!.x).toBe(0);
      expect(aliveMinion.position!.x).toBe(0.1);
    });

    it('skips entities with active dashState so wall-hopping dashes are not bounced back', () => {
      const wallMap: MapDefinition = {
        id: 'test_wall',
        name: 'Test Wall',
        bounds: { min: { x: -100, z: -100 }, max: { x: 100, z: 100 } },
        platforms: [],
        ramps: [],
        staticObstacles: [
          [
            { x: 2, z: -10 },
            { x: 6, z: -10 },
            { x: 6, z: 10 },
            { x: 2, z: 10 },
          ],
        ],
        spawns: [],
        landmarks: [],
      };
      const dashingChamp: GameEntity = {
        id: 600,
        position: { x: 3.5, z: 0, yVisual: 0 }, // Mid-dash inside wall
        champion: { championId: 'kikicha' },
        health: { current: 598, max: 598 },
        team: 'blue',
        dashState: {
          targetPos: { x: 8, z: 0 },
          speed: 50,
          impactRadius: 5,
          damage: 250,
          apRatio: 0.9,
          slowPercent: 0.5,
          slowDuration: 2,
          isUnstoppable: true,
          spellId: 'kikicha_r',
          canHitStructures: false,
        },
      };
      const allyMinion: GameEntity = {
        id: 601,
        position: { x: 3.6, z: 0, yVisual: 0 },
        minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
        health: { current: 475, max: 475 },
        team: 'blue',
      };

      resolveWorldEntityCollisions([dashingChamp, allyMinion], wallMap);

      expect(dashingChamp.position!.x).toBe(3.5);
      expect(dashingChamp.position!.z).toBe(0);
    });

    it('pushes an entity trapped inside a clockwise or CCW polygon out toward the nearest edge', () => {
      const cwWallMap: MapDefinition = {
        id: 'test_cw_wall',
        name: 'Test CW Wall',
        bounds: { min: { x: -100, z: -100 }, max: { x: 100, z: 100 } },
        platforms: [],
        ramps: [],
        staticObstacles: [
          // Clockwise winding: x in [0, 10], z in [-5, 5]
          [
            { x: 0, z: 5 },
            { x: 10, z: 5 },
            { x: 10, z: -5 },
            { x: 0, z: -5 },
          ],
        ],
        spawns: [],
        landmarks: [],
      };

      // Near the x=0 edge (x = 0.2); should be pushed out to x <= -0.55, not deeper inside or across to x=10.55
      const res = stepTowardsWithCollisions({ x: 0.2, z: 0 }, { x: -5, z: 0 }, 10, 0.1, 0.55, cwWallMap);
      expect(res.nextPos.x).toBeLessThanOrEqual(-0.54);
      expect(res.nextPos.x).toBeGreaterThan(-2);
    });
  });

  describe('Dead Entity Immobility & CC Immunity', () => {
    it('prevents dead champions, minions, and monsters from moving via moveEntityTo, displaceEntityBy, or resolveMinionSeparation', () => {
      const deadHero: GameEntity = {
        id: 700,
        position: { x: 10, z: 5, yVisual: 0 },
        champion: { championId: 'kikicha' },
        health: { current: 0, max: 600 },
        deathState: { isDead: true, respawnAt: Date.now() + 10000 },
        team: 'blue',
      };
      const zeroHpMinion: GameEntity = {
        id: 701,
        position: { x: 10.1, z: 5, yVisual: 0 },
        minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
        health: { current: 0, max: 400 },
        team: 'red',
      };
      const aliveMinion: GameEntity = {
        id: 702,
        position: { x: 10.1, z: 5, yVisual: 0 },
        minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
        health: { current: 400, max: 400 },
        team: 'blue',
      };

      expect(isEntityDead(deadHero)).toBe(true);
      expect(isEntityDead(zeroHpMinion)).toBe(true);
      expect(canEntityMove(deadHero)).toBe(false);
      expect(canEntityMove(zeroHpMinion)).toBe(false);

      expect(moveEntityTo(deadHero, { x: 25, z: 25 })).toBe(false);
      expect(displaceEntityBy(deadHero, 4, -3)).toBe(false);
      expect(deadHero.position).toEqual({ x: 10, z: 5, yVisual: 0 });

      expect(displaceEntityBy(zeroHpMinion, 5, 5)).toBe(false);
      expect(zeroHpMinion.position).toEqual({ x: 10.1, z: 5, yVisual: 0 });

      resolveMinionSeparation([zeroHpMinion, aliveMinion]);
      expect(zeroHpMinion.position).toEqual({ x: 10.1, z: 5, yVisual: 0 });
      expect(aliveMinion.position).toEqual({ x: 10.1, z: 5, yVisual: 0 });
    });

    it('rejects crowd control on dead entities and clears active CC/dash/cast when lethal damage is applied', () => {
      const world = createGameWorld();
      const hero: GameEntity = {
        id: 703,
        position: { x: 0, z: 0, yVisual: 0 },
        champion: { championId: 'kikicha' },
        health: { current: 50, max: 600 },
        team: 'red',
        crowdControl: { type: 'charm', duration: 1.0, remainingDuration: 1.0, expiresAt: Date.now() + 1000, sourceEntityId: 1 },
        dashState: {
          targetPos: { x: 10, z: 0 },
          speed: 20,
          impactRadius: 3,
          damage: 100,
          apRatio: 0,
          slowPercent: 0.3,
          slowDuration: 1,
          isUnstoppable: true,
          spellId: 'kikicha_r',
        },
        activeCastState: { slot: 'W', spellName: 'Abyssal Snared', elapsed: 0.1, duration: 0.25 },
      };
      world.add(hero);

      const res = applyDamage(hero, { rawAmount: 100, type: 'true', sourceEntityId: 1 }, world);
      expect(res.isDead).toBe(true);
      expect(hero.crowdControl).toBeUndefined();
      expect(hero.dashState).toBeUndefined();
      expect(hero.activeCastState).toBeUndefined();

      const applied = applyCrowdControl(hero, {
        type: 'charm',
        duration: 1,
        remainingDuration: 1,
        expiresAt: Date.now() + 1000,
        sourceEntityId: 1,
      });
      expect(applied).toBe(false);
      expect(hero.crowdControl).toBeUndefined();
    });
  });
});
