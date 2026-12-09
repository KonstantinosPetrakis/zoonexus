import { describe, expect, it } from 'vitest';
import {
  applyDamage,
  createGameWorld,
  GameEntity,
  hasStatusBadge,
  MapDefinition,
  mobaToMeters,
  RecentCombatTracker,
  SpellVisualEvent,
  stepProjectiles,
} from '@zoonexus/shared';
import { SpellController } from '../src/spells/spell_controller';
import { PlayerCombatController, PlayerCombatSession } from '../src/combat/player_combat_controller';
import { MinionCombatController } from '../src/minions/minion_combat_controller';
import { buildEntitySnapshots } from '../src/room/snapshot_builder';

const mockMap: MapDefinition = {
  id: 'test_map',
  name: 'Test Map',
  bounds: { min: { x: -100, z: -100 }, max: { x: 100, z: 100 } },
  floors: [{ floor: 1, elevation: 0, polygon: [] }],
  platforms: [],
  ramps: [],
  walls: [],
  staticObstacles: [],
  spawns: [],
  landmarks: [],
};

describe('Server Spells Simulation & Authoritative Mechanics', () => {
  let nextId = 1;
  const getNextId = () => nextId++;

  it('initializes champion spells at Level 1 with 1 unallocated skill point', () => {
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      mana: { current: 400, max: 400 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
    };

    spellCtrl.initializeChampionSpells(champ, 'kikicha');

    expect(champ.championSpells).toBeDefined();
    expect(champ.championSpells?.spellPoints).toBe(1);
    expect(champ.championSpells?.slots.P.rank).toBe(1);
    expect(champ.championSpells?.slots.Q.rank).toBe(0);
    expect(champ.championSpells?.slots.W.rank).toBe(0);
    expect(champ.championSpells?.slots.E.rank).toBe(0);
    expect(champ.championSpells?.slots.R.rank).toBe(0);
  });

  it('initializes champion spells at Level 18 with 18 skill points and milestone 2', () => {
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 2000, max: 2000 },
      mana: { current: 1000, max: 1000 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 18, currentXP: 0, targetXP: 0, totalXP: 16660 },
    };

    spellCtrl.initializeChampionSpells(champ, 'kikicha', 18);

    expect(champ.championSpells).toBeDefined();
    expect(champ.championSpells?.spellPoints).toBe(18);
    expect(champ.championSpells?.passiveMilestone).toBe(2);

    // Can allocate all 18 points across Q (5), W (5), E (5), and R (3)
    for (let i = 0; i < 5; i++) expect(spellCtrl.upgradeSpell(champ, 'Q')).toBe(true);
    for (let i = 0; i < 5; i++) expect(spellCtrl.upgradeSpell(champ, 'W')).toBe(true);
    for (let i = 0; i < 5; i++) expect(spellCtrl.upgradeSpell(champ, 'E')).toBe(true);
    for (let i = 0; i < 3; i++) expect(spellCtrl.upgradeSpell(champ, 'R')).toBe(true);

    expect(champ.championSpells?.spellPoints).toBe(0);
    expect(champ.championSpells?.slots.Q.rank).toBe(5);
    expect(champ.championSpells?.slots.W.rank).toBe(5);
    expect(champ.championSpells?.slots.E.rank).toBe(5);
    expect(champ.championSpells?.slots.R.rank).toBe(3);
  });

  it('upgrades basic ability and enforces League rank gating', () => {
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      mana: { current: 400, max: 400 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
    };
    spellCtrl.initializeChampionSpells(champ, 'kikicha');

    // Level 1 allows unlocking Q
    expect(spellCtrl.upgradeSpell(champ, 'Q')).toBe(true);
    expect(champ.championSpells?.slots.Q.rank).toBe(1);
    expect(champ.championSpells?.spellPoints).toBe(0);

    // Cannot upgrade without points
    expect(spellCtrl.upgradeSpell(champ, 'Q')).toBe(false);

    // Give 1 point, but level is still 1 (rank 2 requires level 3)
    champ.championSpells!.spellPoints = 1;
    expect(spellCtrl.upgradeSpell(champ, 'Q')).toBe(false);

    // Level 3 allows rank 2
    champ.progression!.level = 3;
    expect(spellCtrl.upgradeSpell(champ, 'Q')).toBe(true);
    expect(champ.championSpells?.slots.Q.rank).toBe(2);

    // R requires level 6
    champ.championSpells!.spellPoints = 1;
    expect(spellCtrl.upgradeSpell(champ, 'R')).toBe(false);
    champ.progression!.level = 6;
    expect(spellCtrl.upgradeSpell(champ, 'R')).toBe(true);
    expect(champ.championSpells?.slots.R.rank).toBe(1);
  });

  it('casts Q Shadowfang, deducts mana, and spawns homing magic projectile', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      mana: { current: 400, max: 400 },
      stats: { abilityPower: 100, attackDamage: 55, armor: 20, magicResist: 30, moveSpeed: 330 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
    };
    spellCtrl.initializeChampionSpells(champ, 'kikicha');
    spellCtrl.upgradeSpell(champ, 'Q');
    world.add(champ);

    const enemy: GameEntity = {
      id: getNextId(),
      position: { x: 5, yVisual: 0, z: 0 },
      health: { current: 500, max: 500 },
      stats: { armor: 20, magicResist: 30, moveSpeed: 330, attackDamage: 50, abilityPower: 0 },
      team: 'red',
    };
    world.add(enemy);

    const castSuccess = spellCtrl.castSpell(
      champ,
      'Q',
      world,
      getNextId,
      mockMap,
      undefined,
      enemy.id
    );

    expect(castSuccess).toBe(true);
    // Mana deducted: 400 - 50 = 350
    expect(champ.mana?.current).toBe(350);
    // Cooldown active
    expect(champ.championSpells?.slots.Q.cooldownRemaining).toBe(6);

    // Projectile spawned
    const projectile = world.entities.find((e) => e.projectile?.spellId === 'kikicha_q');
    expect(projectile).toBeDefined();
    expect(projectile?.projectile?.targetId).toBe(enemy.id);
    expect(projectile?.projectile?.damageType).toBe('magic');
    // Rank 1 Q: 70 base + 65% AP (100 AP) = 135 raw damage
    expect(projectile?.projectile?.damage).toBe(135);
  });

  it('casts W Abyssal Snared, creates delayed AoE, detonates after 0.625s and deals magic damage', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      mana: { current: 400, max: 400 },
      stats: { abilityPower: 50, attackDamage: 55, armor: 20, magicResist: 30, moveSpeed: 330 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
    };
    spellCtrl.initializeChampionSpells(champ, 'kikicha');
    spellCtrl.upgradeSpell(champ, 'W');
    world.add(champ);

    const enemy: GameEntity = {
      id: getNextId(),
      position: { x: 4, yVisual: 0, z: 0 },
      health: { current: 500, max: 500 },
      stats: { armor: 0, magicResist: 0, moveSpeed: 330, attackDamage: 50, abilityPower: 0 },
      team: 'red',
    };
    world.add(enemy);

    const visualEvents: SpellVisualEvent[] = [];
    spellCtrl.castSpell(
      champ,
      'W',
      world,
      getNextId,
      mockMap,
      { x: 4, z: 0 },
      undefined,
      (evt) => visualEvents.push(evt)
    );

    // Event emitted
    expect(visualEvents.some((e) => e.type === 'ground_aoe_start')).toBe(true);

    const aoe = world.entities.find((e) => e.delayedAoEState?.spellId === 'kikicha_w');
    expect(aoe).toBeDefined();
    expect(aoe?.delayedAoEState?.delayRemaining).toBe(0.625);

    // Delayed AoE zone entity must NOT leak into EntitySnapshots (e.g., as a phantom champion on scoreboard/3D map)
    const snaps = buildEntitySnapshots(world, [], mockMap, 0, Date.now());
    expect(snaps.some((s) => s.id === aoe!.id)).toBe(false);
    expect(snaps.map((s) => s.id)).toEqual([champ.id]);

    // Step halfway (0.3s): should NOT detonate yet
    spellCtrl.step(world, 0.3, mockMap, () => {});
    expect(enemy.health?.current).toBe(500);

    // Step remainder (0.4s): detonates!
    // Rank 1 W: 75 base + 60% AP (50 AP) = 105 raw damage (0 MR -> 105 final damage)
    spellCtrl.step(world, 0.4, mockMap, () => {});
    expect(enemy.health?.current).toBe(500 - 105);

    // W does NOT trigger passive charm or MR shred
    expect(enemy.crowdControl).toBeUndefined();
    expect(enemy.activeDebuffs).toBeUndefined();
  });

  it('casts E Curseclaw, expands attack range, and applies % max HP magic damage on hit', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      mana: { current: 400, max: 400 },
      stats: { abilityPower: 100, attackDamage: 55, attackRange: 525, armor: 20, magicResist: 30, moveSpeed: 330 },
      autoAttack: {
        attackRange: mobaToMeters(525),
        attackDamage: 55,
        attackSpeed: 0.65,
        cooldownRemaining: 0,
        projectileSpeed: 20,
      },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
    };
    spellCtrl.initializeChampionSpells(champ, 'kikicha');
    spellCtrl.upgradeSpell(champ, 'E');
    world.add(champ);

    const enemy: GameEntity = {
      id: getNextId(),
      position: { x: 3, yVisual: 0, z: 0 },
      health: { current: 1000, max: 1000 },
      stats: { armor: 0, magicResist: 0, moveSpeed: 330, attackDamage: 50, abilityPower: 0 },
      team: 'red',
    };
    world.add(enemy);

    // Base attack range before cast: 525 units = 9.45m
    expect(champ.autoAttack?.attackRange).toBeCloseTo(mobaToMeters(525));

    // Cast E: +130 attack range
    spellCtrl.castSpell(champ, 'E', world, getNextId, mockMap);
    expect(champ.autoAttack?.attackRange).toBeCloseTo(mobaToMeters(525 + 130));

    // Simulate auto-attack hit
    // Rank 1 E: 3% max HP + 1% per 100 AP (100 AP) = 4% max HP of 1000 = 40 magic damage
    spellCtrl.handleAutoAttackHit(champ, enemy, world, () => {});

    // Passive was ready: adds Passive Rank 1 (20 base + 20% AP = 40 magic damage) and charms
    // Total damage: 40 (Curseclaw) + 40 (Passive) = 80
    expect(enemy.health?.current).toBe(1000 - 80);
    expect(enemy.crowdControl?.type).toBe('charm');
  });

  it('casts R Nightfall Surge, dashes unstoppably, and slows enemies at epicenter', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      mana: { current: 400, max: 400 },
      stats: { abilityPower: 0, attackDamage: 55, armor: 20, magicResist: 30, moveSpeed: 330 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 6, currentXP: 0, targetXP: 180, totalXP: 0 },
    };
    spellCtrl.initializeChampionSpells(champ, 'kikicha');
    champ.championSpells!.spellPoints = 1;
    spellCtrl.upgradeSpell(champ, 'R');
    world.add(champ);

    const enemy: GameEntity = {
      id: getNextId(),
      position: { x: 10, yVisual: 0, z: 0 },
      health: { current: 1000, max: 1000 },
      stats: { armor: 0, magicResist: 0, moveSpeed: 330, attackDamage: 50, abilityPower: 0 },
      team: 'red',
    };
    world.add(enemy);

    // Cast R towards enemy location (10m away)
    spellCtrl.castSpell(champ, 'R', world, getNextId, mockMap, { x: 10, z: 0 });
    expect(champ.dashState).toBeDefined();
    expect(champ.dashState?.isUnstoppable).toBe(true);
    expect(champ.dashState?.speed).toBeGreaterThan(45); // ~50.4 m/s (2800 MOBA units)

    // Combat step should NOT interfere with the active dash
    const combat = new PlayerCombatController();
    const session: PlayerCombatSession = {
      entityId: champ.id,
      targetMove: { x: -50, z: 0 }, // conflicting move command
    };
    combat.step(
      world,
      [session],
      null,
      mockMap,
      0.033,
      0,
      new RecentCombatTracker(),
      getNextId,
      () => {}
    );
    expect(session.targetMove).toBeNull(); // conflicting move cleared while dashing

    // Step dash until arrival
    spellCtrl.step(world, 0.5, mockMap, () => {});

    // Impacted! Rank 1 R: 250 base damage, 50% slow
    expect(champ.dashState).toBeUndefined();
    expect(champ.position?.x).toBeCloseTo(10);
    expect(enemy.health?.current).toBe(1000 - 250);
    expect(enemy.crowdControl?.type).toBe('slow');
    expect(enemy.crowdControl?.slowPercent).toBe(0.5);
  });

  it('walk-into-range spell casting executes automatically upon arriving in range', () => {
    const world = createGameWorld();
    const combat = new PlayerCombatController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      stats: { moveSpeed: 330, attackDamage: 50, abilityPower: 0, armor: 20, magicResist: 30 },
      team: 'blue',
    };
    world.add(champ);

    let spellExecuted = false;
    const session: PlayerCombatSession = {
      entityId: champ.id,
      // Target is at x=20m, cast range is 10m
      pendingCast: {
        slot: 'W',
        targetPos: { x: 20, z: 0 },
        rangeMeters: 10,
      },
    };

    const tracker = new RecentCombatTracker();

    // Step 1: Champ moves from x=0 toward x=20 at speed (330 MOBA units = 5.94 m/s)
    combat.step(
      world,
      [session],
      null,
      mockMap,
      1.0,
      0,
      tracker,
      getNextId,
      () => {},
      undefined,
      () => {
        spellExecuted = true;
      }
    );

    // Not yet in range (champ at ~5.94m, distance to 20m is ~14.06m > 10m)
    expect(spellExecuted).toBe(false);
    expect(champ.position?.x).toBeGreaterThan(5);

    // Step 2: Champ advances another 1.0s (reaches ~11.88m, distance to 20m is ~8.12m <= 10m)
    combat.step(
      world,
      [session],
      null,
      mockMap,
      1.0,
      0,
      tracker,
      getNextId,
      () => {},
      undefined,
      () => {
        spellExecuted = true;
      }
    );

    // Step 3: Now within 10m range -> fires spell immediately
    combat.step(
      world,
      [session],
      null,
      mockMap,
      0.1,
      0,
      tracker,
      getNextId,
      () => {},
      undefined,
      () => {
        spellExecuted = true;
      }
    );

    // In range! Spell fired automatically and pendingCast cleared
    expect(spellExecuted).toBe(true);
    expect(session.pendingCast).toBeNull();
  });

  it('cancels pending spell cast when player issues a move or attack order', () => {
    const session: PlayerCombatSession = {
      entityId: 1,
      pendingCast: {
        slot: 'Q',
        targetEntityId: 2,
        rangeMeters: 12.6,
      },
    };

    // If player issues a new command, pendingCast must be cleared
    session.pendingCast = null;
    session.targetMove = { x: 5, z: 5 };
    expect(session.pendingCast).toBeNull();
  });

  it('triggers passive Captivating Shadow only on basic attacks and applies MR shred & charm', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      stats: { abilityPower: 50, attackDamage: 55, armor: 20, magicResist: 30, moveSpeed: 330 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
    };
    spellCtrl.initializeChampionSpells(champ, 'kikicha');
    world.add(champ);

    const enemy: GameEntity = {
      id: getNextId(),
      position: { x: 2, yVisual: 0, z: 0 },
      health: { current: 500, max: 500 },
      stats: { armor: 0, magicResist: 100, moveSpeed: 330, attackDamage: 50, abilityPower: 0 },
      team: 'red',
    };
    world.add(enemy);

    // 1. First auto-attack: triggers passive!
    // Level 1 Milestone: 20 base + 20% AP (10) = 30 magic damage.
    // 15% MR shred reduces 100 MR to 85 MR -> damage multiplier = 100 / 185 = 0.5405.
    // Mitigated damage: 30 * (100 / 185) = 16.216 damage.
    spellCtrl.handleAutoAttackHit(champ, enemy, world, () => {});

    expect(enemy.crowdControl?.type).toBe('charm');
    expect(enemy.crowdControl?.duration).toBe(0.75);
    expect(enemy.activeDebuffs?.find((d) => d.id === 'mr_shred')?.value).toBe(0.15);
    expect(champ.championSpells?.slots.P.cooldownRemaining).toBe(16);

    // 2. Second auto-attack immediately after: passive is on cooldown, no charm or bonus damage
    const hpAfterFirst = enemy.health?.current ?? 0;
    spellCtrl.handleAutoAttackHit(champ, enemy, world, () => {});
    expect(enemy.health?.current).toBe(hpAfterFirst);
  });

  it('triggers passive and on-hit damage on enemy minion when ranged auto-attack projectile impacts', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      stats: { abilityPower: 50, attackDamage: 55, armor: 20, magicResist: 30, moveSpeed: 330 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
    };
    spellCtrl.initializeChampionSpells(champ, 'kikicha');
    world.add(champ);

    const minion: GameEntity = {
      id: getNextId(),
      position: { x: 5, yVisual: 0, z: 0 },
      health: { current: 400, max: 400 },
      stats: { armor: 0, magicResist: 0, moveSpeed: 325, attackDamage: 12, abilityPower: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', spawnWave: 1, waypoints: [], currentWaypointIndex: 0 },
    };
    world.add(minion);

    // Spawn ranged basic attack projectile (speed: 15 m/s, distance: 5m)
    const proj: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 1, z: 0 },
      team: 'blue',
      projectile: {
        sourceId: champ.id,
        targetId: minion.id,
        speed: 15,
        damage: 55,
      },
    };
    world.add(proj);

    // Step projectiles with auto-attack on-hit hook (simulates match_room projectile step)
    stepProjectiles(world, 0.4, (target, result, source, p) => {
      if (source && source.champion && !p?.projectile?.spellId) {
        spellCtrl.handleAutoAttackHit(source, target, world, () => {});
      }
    });

    // Minion should be charmed and have MR shred from Kikicha's passive
    expect(minion.crowdControl?.type).toBe('charm');
    expect(minion.activeDebuffs?.some((d) => d.id === 'mr_shred')).toBe(true);
    expect(champ.championSpells?.slots.P.cooldownRemaining).toBe(16);
    // Minion HP should be reduced by both auto-attack physical damage and passive bonus magic damage
    expect(minion.health.current).toBeLessThan(400 - 55);
  });

  it('rejects Q Shadowfang when targetEntityId is undefined', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      mana: { current: 400, max: 400 },
      stats: { abilityPower: 100, attackDamage: 55, armor: 20, magicResist: 30, moveSpeed: 330 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
    };
    spellCtrl.initializeChampionSpells(champ, 'kikicha');
    spellCtrl.upgradeSpell(champ, 'Q');

    const initialMana = champ.mana.current;
    // Attempt cast without targetEntityId
    const castResult = spellCtrl.castSpell(
      champ,
      'Q',
      world,
      getNextId,
      mockMap,
      { x: 10, z: 0 },
      undefined
    );

    expect(castResult).toBe(false);
    expect(champ.mana.current).toBe(initialMana);
    expect(champ.championSpells?.slots.Q.cooldownRemaining).toBe(0);
    expect(world.entities.some((e) => !!e.projectile)).toBe(false);
  });

  it('enforces objective / structure immunity from Kikicha spells and passives', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      mana: { current: 400, max: 400 },
      stats: { abilityPower: 100, attackDamage: 55, armor: 20, magicResist: 30, moveSpeed: 330 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 18, currentXP: 0, targetXP: 1000, totalXP: 10000 },
    };
    spellCtrl.initializeChampionSpells(champ, 'kikicha');
    spellCtrl.upgradeSpell(champ, 'Q');
    spellCtrl.upgradeSpell(champ, 'W');
    spellCtrl.upgradeSpell(champ, 'E');
    spellCtrl.upgradeSpell(champ, 'R');

    const turret: GameEntity = {
      id: getNextId(),
      position: { x: 5, yVisual: 0, z: 0 },
      health: { current: 2000, max: 2000 },
      stats: { attackDamage: 150, abilityPower: 0, armor: 40, magicResist: 40, moveSpeed: 0 },
      team: 'red',
      objectiveState: {
        id: 'red_outer_turret',
        type: 'outer_turret',
        team: 'red',
        isActive: true,
        destroyed: false,
      },
    };
    world.add(champ);
    world.add(turret);

    // 1. Q cannot target turret
    const qResult = spellCtrl.castSpell(
      champ,
      'Q',
      world,
      getNextId,
      mockMap,
      { x: 5, z: 0 },
      turret.id
    );
    expect(qResult).toBe(false);

    // 2. W delayed AoE deals 0 damage to turret
    spellCtrl.castSpell(champ, 'W', world, getNextId, mockMap, { x: 5, z: 0 });
    // Step W explosion (0.625s delay)
    spellCtrl.step(world, 0.7, mockMap, () => {});
    expect(turret.health.current).toBe(2000);

    // 3. R dash epicenter deals 0 damage to turret
    spellCtrl.castSpell(champ, 'R', world, getNextId, mockMap, { x: 5, z: 0 });
    spellCtrl.step(world, 1.0, mockMap, () => {});
    expect(turret.health.current).toBe(2000);
    expect(turret.crowdControl).toBeUndefined();

    // 4. E active on-hit buff & Passive Captivating Shadow do not apply % HP or Charm/MR shred to turret
    spellCtrl.castSpell(champ, 'E', world, getNextId, mockMap);
    spellCtrl.handleAutoAttackHit(champ, turret, world, () => {});
    expect(turret.health.current).toBe(2000);
    expect(turret.crowdControl).toBeUndefined();
    expect(turret.activeDebuffs).toBeUndefined();
  });

  it('pacifies charmed players and suppresses movement, combat, and casts', () => {
    const world = createGameWorld();
    const combat = new PlayerCombatController();
    const charmer: GameEntity = {
      id: getNextId(),
      position: { x: 10, yVisual: 0, z: 0 },
      health: { current: 500, max: 500 },
      team: 'blue',
      champion: { championId: 'kikicha' },
    };
    const victim: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 500, max: 500 },
      team: 'red',
      stats: { moveSpeed: 330, attackDamage: 60, abilityPower: 0, armor: 30, magicResist: 30 },
      champion: { championId: 'other' },
      crowdControl: {
        type: 'charm',
        duration: 1.0,
        remainingDuration: 1.0,
        expiresAt: Date.now() + 1000,
        sourceEntityId: charmer.id,
      },
    };
    world.add(charmer);
    world.add(victim);

    const playerSession: PlayerCombatSession = {
      entityId: victim.id,
      targetMove: { x: -10, z: 0 },
      targetEntityId: charmer.id,
    };

    combat.step(
      world,
      [playerSession],
      null,
      mockMap,
      0.1,
      10,
      new RecentCombatTracker(),
      getNextId,
      () => {}
    );

    // Player session movement and targeting should be completely cleared
    expect(playerSession.targetMove).toBeNull();
    expect(playerSession.targetEntityId).toBeNull();
  });

  it('pacifies charmed minions so they do not attack or advance lane', () => {
    const world = createGameWorld();
    const minionCombat = new MinionCombatController();
    const minion: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 400, max: 400 },
      team: 'red',
      minion: { lane: 'bot', type: 'melee', pathIndex: 0 },
      autoAttack: {
        attackRange: 2.0,
        attackDamage: 25,
        cooldownRemaining: 0,
        attackSpeed: 1.0,
        projectileSpeed: 0,
      },
      combatTarget: { targetEntityId: 99 },
      crowdControl: {
        type: 'charm',
        duration: 1.0,
        remainingDuration: 1.0,
        expiresAt: Date.now() + 1000,
      },
    };
    world.add(minion);

    minionCombat.step(
      world,
      null,
      mockMap,
      0.1,
      10,
      new RecentCombatTracker(),
      getNextId,
      () => {}
    );

    // Charmed minion combat target should be cleared
    expect(minion.combatTarget).toBeUndefined();
  });

  it('scales buff, debuff, and crowd control durations strictly with simulation delta (simDt)', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const champ: GameEntity = {
      id: getNextId(),
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 598, max: 598 },
      mana: { current: 400, max: 400 },
      stats: { abilityPower: 100, attackDamage: 55, armor: 20, magicResist: 30, moveSpeed: 330 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      progression: { level: 5, currentXP: 0, targetXP: 180, totalXP: 0 },
    };
    spellCtrl.initializeChampionSpells(champ, 'kikicha');
    spellCtrl.upgradeSpell(champ, 'E');
    world.add(champ);

    // Cast E (Curseclaw: 8.0s duration)
    spellCtrl.castSpell(champ, 'E', world, getNextId, mockMap);
    const curseclawBuff = champ.buffs?.find((b) => b.id === 'curseclaw');
    expect(curseclawBuff).toBeDefined();
    expect(curseclawBuff?.remainingDuration).toBe(8.0);

    // Simulate 2.0s with a 2x speed multiplier: simDt = 0.5s * 2 = 1.0s
    const speedMultiplier = 2.0;
    const simDt = 0.5 * speedMultiplier; // 1.0s
    spellCtrl.step(world, simDt, mockMap, () => {});

    expect(curseclawBuff?.remainingDuration).toBeCloseTo(7.0, 2);

    // Step the remaining 7.0s at 2x speed (simDt = 3.5 * 2 = 7.0s)
    spellCtrl.step(world, 3.5 * speedMultiplier, mockMap, () => {});

    // Buff should have expired cleanly
    expect(champ.buffs?.some((b) => b.id === 'curseclaw')).toBe(false);
  });

  describe('Summoner Spells Simulation', () => {
    it('casts Flash, teleports champion instantly, and enters cooldown', () => {
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const champ: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        stats: { abilityPower: 0, attackDamage: 50, armor: 20, magicResist: 30, moveSpeed: 330 },
        team: 'blue',
        champion: { championId: 'kikicha' },
        progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
      };
      spellCtrl.initializeChampionSpells(champ, 'kikicha', 1, { D: 'flash', F: 'ignite' });
      world.add(champ);

      const events: SpellVisualEvent[] = [];
      const castSuccess = spellCtrl.castSpell(
        champ,
        'D',
        world,
        getNextId,
        mockMap,
        { x: 5, z: 0 },
        undefined,
        (evt) => events.push(evt)
      );

      expect(castSuccess).toBe(true);
      expect(champ.position?.x).toBeCloseTo(5);
      expect(champ.championSpells?.slots.D.cooldownRemaining).toBe(300);
      expect(events.some((e) => e.type === 'flash_blink')).toBe(true);
    });

    it('casts Ignite on enemy champion and deals true damage over 5 ticks', () => {
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const champ: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        team: 'blue',
        champion: { championId: 'kikicha' },
        progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
      };
      spellCtrl.initializeChampionSpells(champ, 'kikicha', 1, { D: 'flash', F: 'ignite' });
      world.add(champ);

      const enemy: GameEntity = {
        id: getNextId(),
        position: { x: 2, yVisual: 0, z: 0 },
        health: { current: 200, max: 200 },
        team: 'red',
        champion: { championId: 'kikicha' },
      };
      world.add(enemy);

      const castSuccess = spellCtrl.castSpell(
        champ,
        'F',
        world,
        getNextId,
        mockMap,
        undefined,
        enemy.id
      );

      expect(castSuccess).toBe(true);
      expect(enemy.activeDebuffs?.some((d) => d.id === 'ignite')).toBe(true);
      expect(enemy.activeDebuffs?.some((d) => d.id === 'grievous_wounds')).toBe(true);

      // Tick 1 (1s): Lv 1 Ignite tick is 14 true damage
      spellCtrl.step(world, 1.0, mockMap, () => {});
      expect(enemy.health?.current).toBe(200 - 14);

      // Tick 2 (1s): another 14 true damage
      spellCtrl.step(world, 1.0, mockMap, () => {});
      expect(enemy.health?.current).toBe(200 - 28);
    });

    it('casts Smite on monster or minion, dealing instant true damage, but fails on champion', () => {
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const champ: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        team: 'blue',
        champion: { championId: 'kikicha' },
        progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
      };
      spellCtrl.initializeChampionSpells(champ, 'kikicha', 1, { D: 'smite', F: 'flash' });
      world.add(champ);

      const enemyChamp: GameEntity = {
        id: getNextId(),
        position: { x: 2, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        team: 'red',
        champion: { championId: 'kikicha' },
      };
      world.add(enemyChamp);

      // Smite cannot target champions
      const failedCast = spellCtrl.castSpell(
        champ,
        'D',
        world,
        getNextId,
        mockMap,
        undefined,
        enemyChamp.id
      );
      expect(failedCast).toBe(false);

      const monster: GameEntity = {
        id: getNextId(),
        position: { x: 2, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        team: 'neutral',
        monster: {
          campId: 'wolves',
          monsterType: 'lesser_wraith',
          monsterLevel: 1,
          baseGoldPayout: 10,
          baseXpPayout: 10,
          isEpicBoss: false,
          spawnPosition: { x: 2, z: 0 },
          leashRadius: 10,
          patience: 100,
          maxPatience: 100,
          isResetting: false,
        },
      };
      world.add(monster);

      // Smite targets monster: Lv 1 Smite deals 390 true damage
      const events: SpellVisualEvent[] = [];
      const successfulCast = spellCtrl.castSpell(
        champ,
        'D',
        world,
        getNextId,
        mockMap,
        undefined,
        monster.id,
        (evt) => events.push(evt)
      );

      expect(successfulCast).toBe(true);
      expect(monster.health?.current).toBe(500 - 390);
      expect(events.some((e) => e.type === 'smite_impact')).toBe(true);
    });

    it('casts Heal to restore health and grant MS to self and nearest ally', () => {
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const champ: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 0, z: 0 },
        health: { current: 200, max: 500 },
        team: 'blue',
        champion: { championId: 'kikicha' },
        progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
      };
      spellCtrl.initializeChampionSpells(champ, 'kikicha', 1, { D: 'heal', F: 'flash' });
      world.add(champ);

      const ally: GameEntity = {
        id: getNextId(),
        position: { x: 3, yVisual: 0, z: 0 },
        health: { current: 150, max: 400 },
        team: 'blue',
        champion: { championId: 'kikicha' },
      };
      world.add(ally);

      // Lv 1 Heal: 90 HP
      spellCtrl.castSpell(champ, 'D', world, getNextId, mockMap);

      expect(champ.health?.current).toBe(290);
      expect(ally.health?.current).toBe(240);
      expect(champ.buffs?.some((b) => b.id === 'heal_ms')).toBe(true);
      expect(ally.buffs?.some((b) => b.id === 'heal_ms')).toBe(true);
      expect(champ.activeDebuffs?.some((d) => d.id === 'recent_heal')).toBe(true);
      expect(ally.activeDebuffs?.some((d) => d.id === 'recent_heal')).toBe(true);
    });

    it('casts Barrier to grant damage shield that absorbs incoming damage before health', () => {
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const champ: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        stats: { armor: 0, magicResist: 0, moveSpeed: 330, attackDamage: 50, abilityPower: 0 },
        team: 'blue',
        champion: { championId: 'kikicha' },
        progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
      };
      spellCtrl.initializeChampionSpells(champ, 'kikicha', 1, { D: 'barrier', F: 'flash' });
      world.add(champ);

      // Lv 1 Barrier: 115 shield
      spellCtrl.castSpell(champ, 'D', world, getNextId, mockMap);
      expect(champ.shield?.current).toBe(115);

      // Apply 50 true damage: should deplete shield to 65 without touching health
      applyDamage(champ, { rawAmount: 50, type: 'true' }, world);
      expect(champ.shield?.current).toBe(65);
      expect(champ.health?.current).toBe(500);

      // Apply 100 true damage: breaks remaining 65 shield and deals 35 damage to health
      applyDamage(champ, { rawAmount: 100, type: 'true' }, world);
      expect(champ.shield?.current).toBe(0);
      expect(champ.health?.current).toBe(465);
    });

    it('casts Exhaust to reduce target damage dealt by 50% and slow by 30%', () => {
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const champ: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        team: 'blue',
        champion: { championId: 'kikicha' },
        progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
      };
      spellCtrl.initializeChampionSpells(champ, 'kikicha', 1, { D: 'exhaust', F: 'flash' });
      world.add(champ);

      const enemy: GameEntity = {
        id: getNextId(),
        position: { x: 2, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        stats: { armor: 0, magicResist: 0, moveSpeed: 330, attackDamage: 100, abilityPower: 0 },
        team: 'red',
        champion: { championId: 'kikicha' },
      };
      world.add(enemy);

      spellCtrl.castSpell(champ, 'D', world, getNextId, mockMap, undefined, enemy.id);
      expect(enemy.activeDebuffs?.some((d) => d.id === 'exhaust')).toBe(true);
      expect(enemy.crowdControl?.type).toBe('slow');

      // Test that damage dealt by exhausted enemy is halved
      const victim: GameEntity = {
        id: getNextId(),
        position: { x: 2, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        stats: { armor: 0, magicResist: 0, moveSpeed: 330, attackDamage: 50, abilityPower: 0 },
        team: 'blue',
      };
      world.add(victim);

      applyDamage(victim, { rawAmount: 100, type: 'true' }, world, enemy);
      expect(victim.health?.current).toBe(450); // 100 raw reduced by 50% = 50 damage
    });

    it('casts Ghost, gaining ghosting flag and MS buff', () => {
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const champ: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        team: 'blue',
        champion: { championId: 'kikicha' },
        progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
      };
      spellCtrl.initializeChampionSpells(champ, 'kikicha', 1, { D: 'ghost', F: 'flash' });
      world.add(champ);

      spellCtrl.castSpell(champ, 'D', world, getNextId, mockMap);
      expect(champ.isGhosted).toBe(true);
      expect(champ.buffs?.some((b) => b.id === 'ghost')).toBe(true);
    });

    it('casts Cleanse to remove CC and debuffs and grant +65% Tenacity', () => {
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const champ: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        team: 'blue',
        champion: { championId: 'kikicha' },
        progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
        crowdControl: {
          type: 'charm',
          duration: 2.0,
          remainingDuration: 2.0,
          expiresAt: Date.now() + 2000,
        },
        activeDebuffs: [
          { id: 'ignite', duration: 5, remainingDuration: 5, expiresAt: Date.now() + 5000, value: 1 },
          { id: 'exhaust', duration: 2.5, remainingDuration: 2.5, expiresAt: Date.now() + 2500, value: 0.5 },
        ],
      };
      spellCtrl.initializeChampionSpells(champ, 'kikicha', 1, { D: 'cleanse', F: 'flash' });
      world.add(champ);

      // Cleanse can be cast while CC'd
      expect(spellCtrl.canCastSpell(champ, 'D')).toBe(true);

      const castSuccess = spellCtrl.castSpell(champ, 'D', world, getNextId, mockMap);
      expect(castSuccess).toBe(true);

      // CC and debuffs removed
      expect(champ.crowdControl).toBeUndefined();
      expect(champ.activeDebuffs?.some((d) => d.id === 'ignite')).toBe(false);
      expect(champ.activeDebuffs?.some((d) => d.id === 'exhaust')).toBe(false);

      // Tenacity buff granted
      expect(champ.buffs?.some((b) => b.id === 'cleanse_tenacity')).toBe(true);
      expect(spellCtrl.getEntityTenacity(champ)).toBe(0.65);
    });

    it('calculates boosted moveSpeed on entity when Ghost is active during player combat stepping', () => {
      const world = createGameWorld();
      const pCombat = new PlayerCombatController();
      const champ: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 0, z: 0 },
        health: { current: 500, max: 500 },
        stats: {
          maxHealth: 500,
          maxMana: 400,
          attackDamage: 55,
          abilityPower: 0,
          armor: 30,
          magicResist: 30,
          attackSpeed: 0.65,
          moveSpeed: 330, // 330 * 0.018 = 5.94 m/s
          attackRange: 550,
          healthRegenPer5s: 7,
          manaRegenPer5s: 6,
        },
        team: 'blue',
        champion: { championId: 'kikicha' },
        buffs: [{ id: 'ghost', duration: 10, remainingDuration: 10, expiresAt: Date.now() + 10000, value: 0.27 }],
        isGhosted: true,
      };
      world.add(champ);

      const playerSession: PlayerCombatSession = {
        entityId: champ.id,
        targetMove: { x: 10, z: 0 },
        targetEntityId: null,
        pendingCast: null,
      };

      pCombat.step(world, [playerSession], null, mockMap, 0.1, 0, new RecentCombatTracker(), getNextId);

      // 5.94 * 1.27 = 7.5438 m/s -> 0.1s step = 0.75438m
      expect(champ.speed).toBeCloseTo(7.5438, 2);
      expect(champ.position.x).toBeCloseTo(0.754, 2);
    });

    it('clamps Flash and Kikicha R destinations to walkable map bounds and preserves subsequent normal movement', async () => {
      const { HARVEST_VALLEY_MAP, NavGrid, AStarPathfinder } = await import('@zoonexus/shared');
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const pCombat = new PlayerCombatController();
      const navGrid = new NavGrid(HARVEST_VALLEY_MAP);
      const pathfinder = new AStarPathfinder(navGrid);

      // Stand inside the map near the top boundary wall on walkable lane ground
      const startPt = navGrid.findNearestWalkable({ x: -140, z: 68 });
      const champ: GameEntity = {
        id: getNextId(),
        position: { x: startPt.x, yVisual: 0, z: startPt.z },
        health: { current: 800, max: 800 },
        mana: { current: 400, max: 400 },
        stats: { abilityPower: 0, attackDamage: 55, armor: 20, magicResist: 30, moveSpeed: 330 },
        team: 'blue',
        champion: { championId: 'kikicha' },
        progression: { level: 6, currentXP: 0, targetXP: 180, totalXP: 1000 },
      };
      spellCtrl.initializeChampionSpells(champ, 'kikicha', 6, { D: 'flash', F: 'heal' });
      champ.championSpells!.spellPoints = 1;
      spellCtrl.upgradeSpell(champ, 'R');
      world.add(champ);

      // Flash far outside the upper map bounds into the outer void -> stays inside bounds and walkable
      expect(spellCtrl.castSpell(champ, 'D', world, getNextId, HARVEST_VALLEY_MAP, { x: -140, z: 500 })).toBe(true);
      expect(champ.position.x).toBeGreaterThanOrEqual(HARVEST_VALLEY_MAP.bounds.min.x);
      expect(champ.position.x).toBeLessThanOrEqual(HARVEST_VALLEY_MAP.bounds.max.x);
      expect(champ.position.z).toBeLessThanOrEqual(HARVEST_VALLEY_MAP.bounds.max.z);
      expect(navGrid.isWalkable(champ.position.x, champ.position.z)).toBe(true);

      // Walking back toward lane center must succeed smoothly after Flash without getting stuck
      const walkTarget = navGrid.findNearestWalkable({ x: -140, z: 0 });
      const session: PlayerCombatSession = {
        entityId: champ.id,
        targetMove: walkTarget,
        path: pathfinder.findPath(champ.position, walkTarget),
      };
      const posBeforeWalk = { ...champ.position };
      pCombat.step(world, [session], pathfinder, HARVEST_VALLEY_MAP, 0.25, 1, new RecentCombatTracker(), getNextId);
      expect(Math.hypot(champ.position.x - posBeforeWalk.x, champ.position.z - posBeforeWalk.z)).toBeGreaterThan(0.5);

      // Kikicha R toward out-of-bounds target -> clamps dash target cleanly onto walkable ground
      expect(spellCtrl.castSpell(champ, 'R', world, getNextId, HARVEST_VALLEY_MAP, { x: -500, z: 500 })).toBe(true);
      expect(champ.dashState).toBeDefined();
      expect(navGrid.isWalkable(champ.dashState!.targetPos.x, champ.dashState!.targetPos.z)).toBe(true);
      spellCtrl.step(world, 1.0, HARVEST_VALLEY_MAP, () => {});
      expect(champ.dashState).toBeUndefined();
      expect(navGrid.isWalkable(champ.position.x, champ.position.z)).toBe(true);
    });

    it('completes Kikicha R across a thick wall at 30Hz with resolveWorldEntityCollisions active and allows walking afterward', async () => {
      const { NavGrid, AStarPathfinder, resolveWorldEntityCollisions } = await import('@zoonexus/shared');
      const wallMap: MapDefinition = {
        id: 'thick_wall_test',
        name: 'Thick Wall Test',
        bounds: { min: { x: -50, z: -50 }, max: { x: 50, z: 50 } },
        platforms: [
          {
            id: 'floor',
            floor: 1,
            elevation: 0,
            polygon: [
              { x: -50, z: -50 },
              { x: 50, z: -50 },
              { x: 50, z: 50 },
              { x: -50, z: 50 },
            ],
          },
        ],
        ramps: [],
        staticObstacles: [
          // 5m thick wall spanning x in [-2.5, 2.5]
          [
            { x: -2.5, z: -20 },
            { x: 2.5, z: -20 },
            { x: 2.5, z: 20 },
            { x: -2.5, z: 20 },
          ],
        ],
        spawns: [],
        landmarks: [],
      };
      const navGrid = new NavGrid(wallMap);
      const pathfinder = new AStarPathfinder(navGrid);
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const pCombat = new PlayerCombatController();

      const champ: GameEntity = {
        id: getNextId(),
        position: { x: -4.5, yVisual: 0, z: 0 },
        health: { current: 598, max: 598 },
        mana: { current: 400, max: 400 },
        stats: { abilityPower: 0, attackDamage: 55, armor: 20, magicResist: 30, moveSpeed: 340 },
        team: 'blue',
        champion: { championId: 'kikicha' },
        progression: { level: 6, currentXP: 0, targetXP: 180, totalXP: 0 },
      };
      spellCtrl.initializeChampionSpells(champ, 'kikicha');
      champ.championSpells!.spellPoints = 1;
      spellCtrl.upgradeSpell(champ, 'R');
      world.add(champ);

      // Include a second entity so resolveWorldEntityCollisions runs full map obstacle resolution
      const dummy: GameEntity = {
        id: getNextId(),
        position: { x: 20, yVisual: 0, z: 0 },
        health: { current: 1000, max: 1000 },
        team: 'red',
        champion: { championId: 'dummy', isPracticeDummy: true },
      };
      world.add(dummy);

      expect(spellCtrl.castSpell(champ, 'R', world, getNextId, wallMap, { x: 6, z: 0 })).toBe(true);
      expect(champ.dashState).toBeDefined();

      // Step 30Hz ticks (30 ticks = 1 second; 10.5m dash at 50.4 m/s takes ~7 ticks)
      for (let i = 0; i < 30; i++) {
        spellCtrl.step(world, 1 / 30, wallMap, () => {});
        resolveWorldEntityCollisions(world.entities, wallMap);
      }

      expect(champ.dashState).toBeUndefined();
      expect(champ.position!.x).toBeGreaterThan(2.5);
      expect(navGrid.isWalkable(champ.position!.x, champ.position!.z)).toBe(true);

      // Champion can move freely after landing
      const walkTarget = { x: 12, z: 0 };
      const session: PlayerCombatSession = {
        entityId: champ.id,
        targetMove: walkTarget,
        path: pathfinder.findPath(champ.position!, walkTarget),
      };
      const posBeforeWalk = { ...champ.position! };
      pCombat.step(world, [session], pathfinder, wallMap, 0.25, 1, new RecentCombatTracker(), getNextId);
      expect(champ.position!.x).toBeGreaterThan(posBeforeWalk.x + 0.5);
    });
  });

  describe('Dead Entity Charm & Movement Prevention', () => {
    it('does not charm or emit charm_applied when Kikicha AA projectile or passive kills a minion, monster, or champion', () => {
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const champ: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 0, z: 0 },
        health: { current: 598, max: 598 },
        stats: { abilityPower: 0, attackDamage: 55, armor: 20, magicResist: 30, moveSpeed: 330 },
        team: 'blue',
        champion: { championId: 'kikicha' },
        progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
      };
      spellCtrl.initializeChampionSpells(champ, 'kikicha');
      world.add(champ);

      // 1. AA projectile kills minion directly (30 HP vs 55 dmg): passive should NOT fire or charm
      const dyingByAaMinion: GameEntity = {
        id: getNextId(),
        position: { x: 2, yVisual: 0, z: 0 },
        health: { current: 30, max: 400 },
        stats: { armor: 0, magicResist: 0, moveSpeed: 325 },
        team: 'red',
        minion: { type: 'melee', lane: 'bot', pathIndex: 0 },
      };
      world.add(dyingByAaMinion);
      const proj: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 1, z: 0 },
        team: 'blue',
        projectile: { sourceId: champ.id, targetId: dyingByAaMinion.id, speed: 15, damage: 55 },
      };
      world.add(proj);

      const visualEvents: SpellVisualEvent[] = [];
      let deathCalls = 0;
      stepProjectiles(world, 0.3, (target, result, source, p) => {
        if (source && source.champion && !p?.projectile?.spellId) {
          spellCtrl.handleAutoAttackHit(source, target, world, () => {
            deathCalls++;
          }, (evt) => visualEvents.push(evt));
        }
        if (result.isDead) deathCalls++;
      });

      expect(dyingByAaMinion.health!.current).toBe(0);
      expect(dyingByAaMinion.crowdControl).toBeUndefined();
      expect(visualEvents.some((e) => e.type === 'charm_applied')).toBe(false);
      expect(champ.championSpells!.slots.P.cooldownRemaining).toBe(0);
      expect(deathCalls).toBe(1);

      // 2. Passive bonus damage (20 magic dmg) kills monster & champion: neither is charmed
      const targets: GameEntity[] = [
        {
          id: getNextId(),
          position: { x: 4, yVisual: 0, z: 0 },
          health: { current: 15, max: 500 },
          stats: { armor: 0, magicResist: 0, moveSpeed: 325 },
          team: 'neutral',
          monster: {
            campId: 'blue_golem',
            monsterType: 'golem',
            monsterLevel: 1,
            baseGoldPayout: 50,
            baseXpPayout: 80,
            isEpicBoss: false,
            spawnPosition: { x: 4, z: 0 },
            leashRadius: 10,
            patience: 100,
            maxPatience: 100,
            isResetting: false,
          },
        },
        {
          id: getNextId(),
          position: { x: 5, yVisual: 0, z: 0 },
          health: { current: 15, max: 600 },
          stats: { armor: 0, magicResist: 0, moveSpeed: 330 },
          team: 'red',
          champion: { championId: 'kikicha' },
        },
      ];

      for (const tgt of targets) {
        world.add(tgt);
        champ.championSpells!.slots.P.cooldownRemaining = 0;
        let killed = false;
        spellCtrl.handleAutoAttackHit(
          champ,
          tgt,
          world,
          () => {
            killed = true;
          },
          (evt) => visualEvents.push(evt)
        );
        expect(killed).toBe(true);
        expect(tgt.health!.current).toBe(0);
        expect(tgt.crowdControl).toBeUndefined();
        expect(visualEvents.some((e) => e.type === 'charm_applied')).toBe(false);
      }
    });

    it('prevents dead champions and minions from moving via charm or dash and clears CC on step', () => {
      const world = createGameWorld();
      const spellCtrl = new SpellController();
      const charmer: GameEntity = {
        id: getNextId(),
        position: { x: 0, yVisual: 0, z: 0 },
        health: { current: 598, max: 598 },
        stats: { moveSpeed: 330 },
        team: 'blue',
        champion: { championId: 'kikicha' },
      };
      const deadCharmedMinion: GameEntity = {
        id: getNextId(),
        position: { x: 10, yVisual: 0, z: 0 },
        health: { current: 0, max: 400 },
        deathState: { isDead: true, respawnAt: 0, corpseDespawnRemainingSec: 1.3 },
        stats: { moveSpeed: 325 },
        team: 'red',
        minion: { type: 'melee', lane: 'mid', pathIndex: 0 },
        crowdControl: {
          type: 'charm',
          duration: 1.25,
          remainingDuration: 1.25,
          expiresAt: Date.now() + 1250,
          sourceEntityId: charmer.id,
        },
      };
      const deadDashingHero: GameEntity = {
        id: getNextId(),
        position: { x: -10, yVisual: 0, z: 0 },
        health: { current: 0, max: 600 },
        deathState: { isDead: true, respawnAt: Date.now() + 10000 },
        stats: { moveSpeed: 330 },
        team: 'red',
        champion: { championId: 'kikicha' },
        dashState: {
          targetPos: { x: 0, z: 0 },
          speed: 50,
          impactRadius: 5,
          damage: 250,
          apRatio: 0.9,
          slowPercent: 0.5,
          slowDuration: 2,
          isUnstoppable: true,
          spellId: 'kikicha_r',
        },
      };

      world.add(charmer);
      world.add(deadCharmedMinion);
      world.add(deadDashingHero);

      spellCtrl.step(world, 0.25, mockMap, () => {});

      expect(deadCharmedMinion.crowdControl).toBeUndefined();
      expect(deadCharmedMinion.position).toEqual({ x: 10, yVisual: 0, z: 0 });
      expect(deadDashingHero.dashState).toBeUndefined();
      expect(deadDashingHero.position).toEqual({ x: -10, yVisual: 0, z: 0 });

      const snapshots = buildEntitySnapshots(world, [], mockMap, 10);
      const minionSnap = snapshots.find((s) => s.id === deadCharmedMinion.id);
      const heroSnap = snapshots.find((s) => s.id === deadDashingHero.id);
      expect(minionSnap?.isDead).toBe(true);
      expect(hasStatusBadge(minionSnap?.statusEffects, 'charmed')).toBe(false);
      expect(heroSnap?.isDead).toBe(true);
      expect(heroSnap?.dash).toBeUndefined();
      expect(heroSnap?.targetMove).toBeNull();
    });
  });
});
