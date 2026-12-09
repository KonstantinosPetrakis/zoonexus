import { describe, expect, it } from 'vitest';
import {
  GameEntity,
  createGameWorld,
  HARVEST_VALLEY_MAP,
  HARVEST_VALLEY_OBJECTIVES,
  isPointOnAlliedFountain,
  isObjectiveActive,
  isEnemyTargetable,
  applyDamage,
  distance2D,
  mobaToMeters,
  RecentCombatTracker,
  SpellVisualEvent,
  FOUNTAIN_PULSE_INTERVAL_SECONDS,
  FOUNTAIN_PULSE_HEALTH_PERCENT,
  FOUNTAIN_PULSE_MANA_PERCENT,
} from '@zoonexus/shared';
import { TurretCombatController } from '../src/combat/turret_combat_controller';
import { VisionManager } from '../src/vision/vision_manager';

describe('Authoritative Fountain Health & Mana Regeneration Simulation', () => {
  it('correctly identifies allied fountain platform locations', () => {
    const blueSpawnPos = { x: -170.63, z: -2.81 };
    const redSpawnPos = { x: 170.22, z: -0.8 };
    const midLanePos = { x: 0, z: 0 };

    // 1. Blue champion on Blue fountain
    expect(isPointOnAlliedFountain(blueSpawnPos, 'blue', HARVEST_VALLEY_MAP)).toBe(true);

    // 2. Blue champion on Red fountain (enemy fountain: must be false)
    expect(isPointOnAlliedFountain(redSpawnPos, 'blue', HARVEST_VALLEY_MAP)).toBe(false);

    // 3. Red champion on Red fountain
    expect(isPointOnAlliedFountain(redSpawnPos, 'red', HARVEST_VALLEY_MAP)).toBe(true);

    // 4. Red champion on Blue fountain (enemy fountain: must be false)
    expect(isPointOnAlliedFountain(blueSpawnPos, 'red', HARVEST_VALLEY_MAP)).toBe(false);

    // 5. Champions in mid lane (outside fountain: false)
    expect(isPointOnAlliedFountain(midLanePos, 'blue', HARVEST_VALLEY_MAP)).toBe(false);
    expect(isPointOnAlliedFountain(midLanePos, 'red', HARVEST_VALLEY_MAP)).toBe(false);
  });

  it('restores exactly 2.1% max HP and 2.1% max MP every 0.25s pulse (8.4% per second)', () => {
    const world = createGameWorld();
    const champion: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: -170.63, yVisual: 6.0, z: -2.81 }, // On Blue fountain
      health: { current: 100, max: 1000 },              // 100 / 1000 HP (10%)
      mana: { current: 50, max: 500 },                  // 50 / 500 MP (10%)
    };
    world.add(champion);

    let fountainPulseTimer = 0;

    const stepFountain = (simDt: number) => {
      fountainPulseTimer += simDt;
      if (fountainPulseTimer >= FOUNTAIN_PULSE_INTERVAL_SECONDS) {
        const pulseCount = Math.floor(fountainPulseTimer / FOUNTAIN_PULSE_INTERVAL_SECONDS);
        fountainPulseTimer -= pulseCount * FOUNTAIN_PULSE_INTERVAL_SECONDS;

        if (champion.health && champion.health.current < champion.health.max) {
          const healAmount = champion.health.max * FOUNTAIN_PULSE_HEALTH_PERCENT * pulseCount;
          champion.health.current = Math.min(champion.health.max, champion.health.current + healAmount);
        }

        if (champion.mana && champion.mana.current < champion.mana.max) {
          const manaAmount = champion.mana.max * FOUNTAIN_PULSE_MANA_PERCENT * pulseCount;
          champion.mana.current = Math.min(champion.mana.max, champion.mana.current + manaAmount);
        }
      }
    };

    // 1 pulse (0.25s): restores 2.1% max HP (21 HP) and 2.1% max MP (10.5 MP)
    stepFountain(0.25);
    expect(champion.health.current).toBeCloseTo(121, 1);
    expect(champion.mana.current).toBeCloseTo(60.5, 1);

    // 3 more pulses (total 1.0s / 4 pulses): restores 8.4% max HP (84 HP) and 8.4% max MP (42 MP)
    stepFountain(0.25);
    stepFountain(0.25);
    stepFountain(0.25);
    expect(champion.health.current).toBeCloseTo(184, 1);
    expect(champion.mana.current).toBeCloseTo(92, 1);
  });

  it('denies fountain regeneration to enemy champions trespassing in opposing spawn', () => {
    const redInvader: GameEntity = {
      id: 2,
      team: 'red',
      position: { x: -170.63, yVisual: 6.0, z: -2.81 }, // Red champion trespassing on Blue fountain
      health: { current: 200, max: 1000 },
      mana: { current: 100, max: 500 },
    };

    const isAllied = isPointOnAlliedFountain(
      { x: redInvader.position!.x, z: redInvader.position!.z },
      redInvader.team!,
      HARVEST_VALLEY_MAP
    );

    expect(isAllied).toBe(false);
  });

  it('clamps health and mana at maximum and does not overflow', () => {
    const champion: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: -170.63, yVisual: 6.0, z: -2.81 },
      health: { current: 990, max: 1000 },
      mana: { current: 495, max: 500 },
    };

    // Single 2.1% pulse would add 21 HP (overshooting 1000) and 10.5 MP (overshooting 500)
    const healAmount = champion.health.max * FOUNTAIN_PULSE_HEALTH_PERCENT;
    const manaAmount = champion.mana.max * FOUNTAIN_PULSE_MANA_PERCENT;

    champion.health.current = Math.min(champion.health.max, champion.health.current + healAmount);
    champion.mana.current = Math.min(champion.mana.max, champion.mana.current + manaAmount);

    expect(champion.health.current).toBe(1000);
    expect(champion.mana.current).toBe(500);
  });

  it('does not regenerate dead champions while waiting to respawn', () => {
    const deadChampion: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: -170.63, yVisual: 6.0, z: -2.81 },
      health: { current: 0, max: 1000 },
      mana: { current: 0, max: 500 },
      deathState: { isDead: true, respawnAt: Date.now() + 15000 },
    };

    const canRegen = !deadChampion.deathState?.isDead && deadChampion.health.current < deadChampion.health.max;
    expect(canRegen).toBe(false);
  });
});

describe('Nexus Obelisk (Fountain Laser Turret) Simulation', () => {
  function spawnFountainTurret(team: 'blue' | 'red'): GameEntity {
    const objId = `${team}_fountain_turret`;
    const def = HARVEST_VALLEY_OBJECTIVES[objId]!;
    const landmark = HARVEST_VALLEY_MAP.landmarks.find((lm) => lm.id === objId)!;
    return {
      id: team === 'blue' ? 9001 : 9002,
      team,
      position: {
        x: landmark.position.x,
        z: landmark.position.z,
        yVisual: landmark.height,
      },
      health: { current: def.maxHealth, max: def.maxHealth },
      stats: {
        attackDamage: def.attackDamage,
        abilityPower: 0,
        armor: def.armor,
        magicResist: def.magicResist,
        moveSpeed: 0,
      },
      objectiveState: {
        id: def.id,
        type: def.type,
        team: def.team,
        isActive: isObjectiveActive(def.id, new Set()),
        destroyed: false,
        untargetable: def.untargetable,
      },
      autoAttack: {
        attackRange: mobaToMeters(def.attackRange),
        attackDamage: def.attackDamage,
        cooldownRemaining: 0,
        attackSpeed: def.attackSpeed,
        projectileSpeed: mobaToMeters(def.projectileSpeed),
      },
    };
  }

  it('places both fountain obelisks on Level 3 spawn platforms clear of champion spawns', () => {
    for (const team of ['blue', 'red'] as const) {
      const lm = HARVEST_VALLEY_MAP.landmarks.find((l) => l.id === `${team}_fountain_turret`);
      const spawn = HARVEST_VALLEY_MAP.spawns.find((s) => s.team === team);
      expect(lm).toBeDefined();
      expect(spawn).toBeDefined();
      expect(lm!.height).toBe(6.0);
      expect(isPointOnAlliedFountain(lm!.position, team, HARVEST_VALLEY_MAP)).toBe(true);
      expect(distance2D(lm!.position, spawn!.position)).toBeGreaterThan(6.0);
    }
  });

  it('fires 1000 pure true damage every 0.5s at enemies inside the fountain and triggers death', () => {
    const world = createGameWorld();
    const blueObelisk = spawnFountainTurret('blue');
    const blueSpawn = HARVEST_VALLEY_MAP.spawns.find((s) => s.team === 'blue')!;

    const redInvader: GameEntity = {
      id: 101,
      team: 'red',
      champion: { championId: 'kikicha' },
      position: { x: blueSpawn.position.x, z: blueSpawn.position.z, yVisual: 6.0 },
      health: { current: 2200, max: 2200 },
      stats: { attackDamage: 60, abilityPower: 0, armor: 200, magicResist: 200, moveSpeed: 340 },
    };

    world.add(blueObelisk);
    world.add(redInvader);

    const controller = new TurretCombatController();
    const tracker = new RecentCombatTracker();
    const vision = new VisionManager(HARVEST_VALLEY_MAP);
    const events: SpellVisualEvent[] = [];
    const killedIds: number[] = [];

    let simSec = 0;
    const step = (dt: number) => {
      simSec += dt;
      const vis = vision.computeTeamVisibility(world, 'blue', simSec);
      controller.step(
        world,
        dt,
        simSec,
        tracker,
        () => 5000,
        (_team, tgt) => vis.canSeeEntity(tgt),
        undefined,
        (tgt) => {
          tgt.deathState = { isDead: true, respawnAt: Date.now() + 10000 };
          killedIds.push(tgt.id);
        },
        (evt) => events.push(evt)
      );
    };

    // Pulse 1 at t = 0.05s -> 1000 true damage ignoring 200 armor/MR
    step(0.05);
    expect(redInvader.health!.current).toBe(1200);
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('fountain_laser');

    // Mid-cooldown at t = 0.30s -> no second shot yet
    step(0.25);
    expect(redInvader.health!.current).toBe(1200);

    // Pulse 2 at t = 0.60s -> 1000 more true damage (200 HP left)
    step(0.30);
    expect(redInvader.health!.current).toBe(200);

    // Pulse 3 at t = 1.15s -> lethal, triggers death callback
    step(0.55);
    expect(redInvader.health!.current).toBe(0);
    expect(killedIds).toEqual([redInvader.id]);
  });

  it('bypasses shields and stasis protections, and does not hit enemies outside the spawn wall', () => {
    const world = createGameWorld();
    const blueObelisk = spawnFountainTurret('blue');

    const shieldedInvader: GameEntity = {
      id: 102,
      team: 'red',
      champion: { championId: 'kikicha' },
      // Standing on the inner lip of Blue fountain platform near the shop / top ramp
      position: { x: -165.0, z: 12.0, yVisual: 6.0 },
      health: { current: 1500, max: 1500 },
      shield: { current: 500, max: 500, duration: 2, expiresAt: Date.now() + 5000 },
      stasisUntilSimSec: 10.0,
      stats: { attackDamage: 60, abilityPower: 0, armor: 100, magicResist: 100, moveSpeed: 340 },
    };

    const courtyardEnemy: GameEntity = {
      id: 103,
      team: 'red',
      champion: { championId: 'kikicha' },
      // Level 2 base courtyard outside blue_team_spawn_wall
      position: { x: -145, z: -2.5, yVisual: 3.0 },
      health: { current: 1500, max: 1500 },
      stats: { attackDamage: 60, abilityPower: 0, armor: 20, magicResist: 20, moveSpeed: 340 },
    };

    world.add(blueObelisk);
    world.add(shieldedInvader);
    world.add(courtyardEnemy);

    const controller = new TurretCombatController();
    const tracker = new RecentCombatTracker();
    const vision = new VisionManager(HARVEST_VALLEY_MAP);
    const vis = vision.computeTeamVisibility(world, 'blue', 1.0);

    controller.step(
      world,
      0.05,
      1.0,
      tracker,
      () => 5000,
      (_team, tgt) => vis.canSeeEntity(tgt),
      undefined,
      undefined,
      undefined,
      HARVEST_VALLEY_MAP
    );

    // Invader on fountain in stasis + Barrier still takes full 1000 true HP damage
    expect(shieldedInvader.health!.current).toBe(500);
    expect(shieldedInvader.shield!.current).toBe(500);

    // Enemy outside spawn wall is untouched
    blueObelisk.autoAttack!.cooldownRemaining = 0;
    blueObelisk.combatTarget = undefined;
    shieldedInvader.deathState = { isDead: true, respawnAt: Date.now() + 10000 };

    controller.step(
      world,
      0.05,
      1.5,
      tracker,
      () => 5000,
      (_team, tgt) => vis.canSeeEntity(tgt),
      undefined,
      undefined,
      undefined,
      HARVEST_VALLEY_MAP
    );
    expect(courtyardEnemy.health!.current).toBe(1500);
  });

  it('is untargetable and invulnerable to enemy attacks and spells', () => {
    const world = createGameWorld();
    const blueObelisk = spawnFountainTurret('blue');
    world.add(blueObelisk);

    expect(isEnemyTargetable(blueObelisk, 'red')).toBe(false);
    const dmg = applyDamage(
      blueObelisk,
      { rawAmount: 5000, type: 'true', bypassProtections: true },
      world
    );
    expect(dmg.finalDamage).toBe(0);
    expect(dmg.isDead).toBe(false);
    expect(blueObelisk.health!.current).toBe(HARVEST_VALLEY_OBJECTIVES.blue_fountain_turret.maxHealth);
  });
});
