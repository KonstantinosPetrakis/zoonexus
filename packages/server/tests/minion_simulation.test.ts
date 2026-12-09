import { describe, expect, it } from 'vitest';
import {
  createGameWorld,
  HarvestValleyMapProvider,
  NavGrid,
  AStarPathfinder,
  RecentCombatTracker,
  GameEntity,
  HARVEST_VALLEY_OBJECTIVES,
  isObjectiveActive,
  isEnemyTargetable,
  getLanePath,
  evaluateMinionTarget,
  Lane,
} from '@zoonexus/shared';
import { MinionWaveSpawner } from '../src/minions/wave_spawner';
import { MinionCombatController } from '../src/minions/minion_combat_controller';

describe('Minion Wave Spawner Simulation', () => {
  it('does not spawn minions before minute 1:15 (75s)', async () => {
    const world = createGameWorld();
    const provider = new HarvestValleyMapProvider();
    const map = await provider.loadMap('harvest_valley');

    const spawner = new MinionWaveSpawner();
    let nextId = 1;

    // Tick at 30 seconds
    const spawned30 = spawner.checkSpawn(30, world, () => nextId++, map);
    expect(spawned30.length).toBe(0);
    expect(world.entities.length).toBe(0);

    // Tick at 74.9 seconds
    const spawned74 = spawner.checkSpawn(74.9, world, () => nextId++, map);
    expect(spawned74.length).toBe(0);
  });

  it('spawns exactly 6 minions (3 melee, 3 ranged) per lane per team in wave 1 with intra-wave cooldown', async () => {
    const world = createGameWorld();
    const provider = new HarvestValleyMapProvider();
    const map = await provider.loadMap('harvest_valley');

    const spawner = new MinionWaveSpawner();
    let nextId = 1;

    // First minion per lane/team spawns at 75s
    const initialSpawn = spawner.checkSpawn(75, world, () => nextId++, map);
    // 2 lanes * 2 teams * 1 initial minion = 4 minions
    expect(initialSpawn.length).toBe(4);
    expect(world.entities.length).toBe(4);

    // Remaining minions spawn across the intra-wave cooldown (by 79s all 6 have spawned)
    const laterSpawn = spawner.checkSpawn(79, world, () => nextId++, map);
    expect(laterSpawn.length).toBe(20);
    expect(world.entities.length).toBe(24);

    // Verify Blue Top wave
    const blueTopMelee = world.entities.filter(
      (m) => m.team === 'blue' && m.minion?.lane === 'top' && m.minion?.type === 'melee'
    );
    const blueTopRanged = world.entities.filter(
      (m) => m.team === 'blue' && m.minion?.lane === 'top' && m.minion?.type === 'ranged'
    );
    expect(blueTopMelee.length).toBe(3);
    expect(blueTopRanged.length).toBe(3);

    // Verify Red Bot wave
    const redBotMelee = world.entities.filter(
      (m) => m.team === 'red' && m.minion?.lane === 'bot' && m.minion?.type === 'melee'
    );
    const redBotRanged = world.entities.filter(
      (m) => m.team === 'red' && m.minion?.lane === 'bot' && m.minion?.type === 'ranged'
    );
    expect(redBotMelee.length).toBe(3);
    expect(redBotRanged.length).toBe(3);

    // Verify stats
    const sampleMelee = blueTopMelee[0]!;
    expect(sampleMelee.health?.max).toBe(477);
    expect(sampleMelee.autoAttack?.attackDamage).toBe(12);

    const sampleRanged = blueTopRanged[0]!;
    expect(sampleRanged.health?.max).toBe(296);
    expect(sampleRanged.autoAttack?.attackDamage).toBe(24);
  });

  it('spawns next wave every 30 seconds thereafter (105s, 135s with cannon)', async () => {
    const world = createGameWorld();
    const provider = new HarvestValleyMapProvider();
    const map = await provider.loadMap('harvest_valley');

    const spawner = new MinionWaveSpawner();
    let nextId = 1;

    // Wave 1 fully spawned by 79s (24 minions)
    spawner.checkSpawn(79, world, () => nextId++, map);
    expect(world.entities.length).toBe(24);

    // No spawn at 90s
    const spawn90 = spawner.checkSpawn(90, world, () => nextId++, map);
    expect(spawn90.length).toBe(0);

    // Wave 2 fully spawned by 109s (+24 minions = 48)
    const spawn109 = spawner.checkSpawn(109, world, () => nextId++, map);
    expect(spawn109.length).toBe(24);
    expect(world.entities.length).toBe(48);

    // Wave 3 (includes cannon minions: 7 per lane * 2 lanes * 2 teams = 28 minions) fully spawned by 139s
    const spawn139 = spawner.checkSpawn(139, world, () => nextId++, map);
    expect(spawn139.length).toBe(28);
    expect(world.entities.length).toBe(76);

    const cannons = world.entities.filter((m) => m.minion?.type === 'siege');
    // 2 lanes * 2 teams = 4 cannons
    expect(cannons.length).toBe(4);
  });

  it('leashes minion back to lane via A* when dragged >10m away from lane polyline', async () => {
    const world = createGameWorld();
    const provider = new HarvestValleyMapProvider();
    const map = await provider.loadMap('harvest_valley');
    const navGrid = new NavGrid(map);
    const pathfinder = new AStarPathfinder(navGrid);
    const tracker = new RecentCombatTracker();
    const controller = new MinionCombatController();

    let nextId = 100;

    // Bot lane blue minion positioned 12m north of bot lane (dragged into jungle)
    // Bot lane corridor is around z = -63.5, so z = -50 is >13m away!
    const minion: GameEntity = {
      id: 1,
      position: { x: 0, z: -48, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
      autoAttack: { attackRange: 1.25, attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
      stats: { moveSpeed: 325, attackDamage: 12, abilityPower: 0, armor: 0, magicResist: 0, attackSpeed: 1.25, abilityHaste: 0, critChance: 0, maxHealth: 400, maxMana: 0 },
    };
    world.add(minion);

    // Enemy champion also in jungle right in front of the minion
    const enemyChamp: GameEntity = {
      id: 2,
      position: { x: 0, z: -46, yVisual: 0 },
      team: 'red',
      champion: { championId: 'kikicha' },
      stats: { moveSpeed: 330, attackDamage: 55, abilityPower: 0, armor: 30, magicResist: 30, attackSpeed: 0.65, abilityHaste: 0, critChance: 0, maxHealth: 600, maxMana: 300 },
    };
    world.add(enemyChamp);

    // Step 1: Minion detects it is >10m from bot lane polyline, activates leash, drops combat, and computes A* return path
    controller.step(world, pathfinder, map, 0.1, 80, tracker, () => nextId++, () => {});

    expect(minion.minion?.isLeashing).toBe(true);
    expect(minion.combatTarget).toBeUndefined();
    expect(minion.pathNav).toBeDefined();
    expect(minion.pathNav!.waypoints.length).toBeGreaterThan(0);

    // Waypoints must lead south towards bot lane corridor (z <= -60)
    const lastWp = minion.pathNav!.waypoints[minion.pathNav!.waypoints.length - 1]!;
    expect(lastWp.z).toBeLessThan(-7);
  });

  describe('Sequential Objective Targeting & Destruction in Lane Progression', () => {
    const lanes: Lane[] = ['top', 'bot'];
    const teams: Array<'blue' | 'red'> = ['blue', 'red'];

    for (const team of teams) {
      for (const lane of lanes) {
        const enemyTeam = team === 'blue' ? 'red' : 'blue';
        const testName = `${team.toUpperCase()} minions in ${lane.toUpperCase()} lane hit every targetable objective in sequence through Nexus`;

        it(testName, async () => {
          const world = createGameWorld();
          const provider = new HarvestValleyMapProvider();
          const map = await provider.loadMap('harvest_valley');
          const navGrid = new NavGrid(map);
          const pathfinder = new AStarPathfinder(navGrid);
          const tracker = new RecentCombatTracker();
          const controller = new MinionCombatController();

          const destroyedSet = new Set<string>();
          const destroyedSequence: string[] = [];
          let nextId = 1000;

          // 1. Spawn all map objectives into the world with their initial active states
          for (const [objId, objDef] of Object.entries(HARVEST_VALLEY_OBJECTIVES)) {
            const landmark = map.landmarks.find((lm) => lm.id === objId);
            const pos = landmark
              ? { x: landmark.position.x, z: landmark.position.z, yVisual: landmark.height }
              : { x: 0, z: 0, yVisual: 0 };

            const objEntity: GameEntity = {
              id: nextId++,
              position: pos,
              velocity: { vx: 0, vz: 0 },
              health: { current: objDef.maxHealth, max: objDef.maxHealth },
              stats: {
                attackDamage: objDef.attackDamage,
                abilityPower: 0,
                armor: objDef.armor,
                magicResist: objDef.magicResist,
                moveSpeed: 0,
              },
              team: objDef.team,
              objectiveState: {
                id: objDef.id,
                type: objDef.type,
                team: objDef.team,
                lane: objDef.lane,
                isActive: isObjectiveActive(objDef.id, destroyedSet),
                destroyed: false,
              },
            };
            world.add(objEntity);
          }

          const lanePath = getLanePath(lane, team);
          expect(lanePath.length).toBeGreaterThan(1);

          // 2. Spawn minion at start of lane
          const minion: GameEntity = {
            id: 1,
            position: { x: lanePath[0]!.x, z: lanePath[0]!.z, yVisual: 0 },
            team,
            minion: { type: 'melee', lane, pathIndex: 0 },
            autoAttack: {
              attackRange: 6.25,
              attackDamage: 1000,
              cooldownRemaining: 0,
              attackSpeed: 2.0,
              projectileSpeed: 0,
              windupDuration: 0.05,
            },
            stats: {
              moveSpeed: 325,
              attackDamage: 1000,
              abilityPower: 0,
              armor: 0,
              magicResist: 0,
              attackSpeed: 2.0,
              abilityHaste: 0,
              critChance: 0,
              maxHealth: 1000,
              maxMana: 0,
            },
          };
          world.add(minion);

          const onDeath = (tgt: GameEntity) => {
            if (!tgt.objectiveState) return;
            tgt.objectiveState.destroyed = true;
            tgt.objectiveState.isActive = false;
            destroyedSet.add(tgt.objectiveState.id);
            destroyedSequence.push(tgt.objectiveState.id);

            // Update active states on remaining objectives
            for (const ent of world.entities) {
              if (ent.objectiveState) {
                ent.objectiveState.isActive = isObjectiveActive(ent.objectiveState.id, destroyedSet);
              }
              if (ent.combatTarget?.targetEntityId === tgt.id) {
                ent.combatTarget = undefined;
              }
            }
          };

          // 3. Step simulation at accelerated speed (simDt = 0.5s, simulating 20x game speed)
          let gameTime = 80;
          const simDt = 0.5;
          const maxTicks = 400;

          for (let tick = 0; tick < maxTicks; tick++) {
            gameTime += simDt;
            controller.step(
              world,
              pathfinder,
              map,
              simDt,
              gameTime,
              tracker,
              () => nextId++,
              onDeath
            );

            // If enemy nexus is destroyed, lane run completed!
            if (destroyedSet.has(`${enemyTeam}_nexus`)) {
              break;
            }
          }

          const expectedSequence = [
            `${enemyTeam}_${lane}_turret`,
            `${enemyTeam}_${lane}_inhibitor_turret`,
            `${enemyTeam}_${lane}_inhibitor`,
            `${enemyTeam}_nexus_turret`,
            `${enemyTeam}_nexus`,
          ];

          expect(destroyedSequence).toEqual(expectedSequence);
          expect(destroyedSet.has(`${enemyTeam}_nexus`)).toBe(true);
        });
      }
    }
  });
});
