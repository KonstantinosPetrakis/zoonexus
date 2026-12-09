import { afterEach, describe, expect, it } from 'vitest';
import {
  applyDamage,
  createGameWorld,
  GameEntity,
  isEnemyTargetable,
  isObjectiveActive,
  isPointOnAlliedFountain,
  mobaToMeters,
  RecentCombatTracker,
  resolveWorldEntityCollisions,
  selectTurretTarget,
  HARVEST_VALLEY_MAP,
  HARVEST_VALLEY_OBJECTIVES,
} from '@zoonexus/shared';
import {
  getPracticeWaveClashWaveCount,
  isPracticeClashSustainEnabled,
  isPracticeModeEnabled,
  PRACTICE_DUMMY_RESET_SECONDS,
  PRACTICE_START_TIME_SECONDS,
  PRACTICE_STARTING_GOLD,
  spawnPracticeDummies,
  spawnPracticeWaveClash,
  stepPracticeClashSustain,
  stepPracticeDummies,
} from '../src/combat/practice_dummy';
import { TurretCombatController } from '../src/combat/turret_combat_controller';
import { MatchRoom } from '../src/room/match_room';
import { VisionManager } from '../src/vision/vision_manager';

describe('PRACTICE_MODE & Target Dummy Simulation', () => {
  const originalPracticeMode = process.env.PRACTICE_MODE;
  const originalWaveClashWaves = process.env.PRACTICE_WAVE_CLASH_WAVES;
  const originalClashSustain = process.env.PRACTICE_CLASH_SUSTAIN;

  afterEach(() => {
    if (originalPracticeMode === undefined) {
      delete process.env.PRACTICE_MODE;
    } else {
      process.env.PRACTICE_MODE = originalPracticeMode;
    }
    if (originalWaveClashWaves === undefined) {
      delete process.env.PRACTICE_WAVE_CLASH_WAVES;
    } else {
      process.env.PRACTICE_WAVE_CLASH_WAVES = originalWaveClashWaves;
    }
    if (originalClashSustain === undefined) {
      delete process.env.PRACTICE_CLASH_SUSTAIN;
    } else {
      process.env.PRACTICE_CLASH_SUSTAIN = originalClashSustain;
    }
  });

  it('enables practice mode only when PRACTICE_MODE=true and sets 100k gold constant', () => {
    delete process.env.PRACTICE_MODE;
    expect(isPracticeModeEnabled()).toBe(false);

    process.env.PRACTICE_MODE = 'false';
    expect(isPracticeModeEnabled()).toBe(false);

    process.env.PRACTICE_MODE = 'true';
    expect(isPracticeModeEnabled()).toBe(true);
    expect(PRACTICE_STARTING_GOLD).toBe(100000);
  });

  it('spawns one opposing-team dummy inside each spawn without granting enemy vision', () => {
    const world = createGameWorld();
    let nextId = 100;
    const dummies = spawnPracticeDummies(world, HARVEST_VALLEY_MAP, () => nextId++, 1);

    expect(dummies).toHaveLength(2);
    const blueSpawnDummy = dummies.find((d) => d.practiceDummy?.spawnTeam === 'blue')!;
    const redSpawnDummy = dummies.find((d) => d.practiceDummy?.spawnTeam === 'red')!;

    expect(blueSpawnDummy.team).toBe('red');
    expect(redSpawnDummy.team).toBe('blue');
    expect(isPointOnAlliedFountain(blueSpawnDummy.position!, 'blue', HARVEST_VALLEY_MAP)).toBe(true);
    expect(isPointOnAlliedFountain(redSpawnDummy.position!, 'red', HARVEST_VALLEY_MAP)).toBe(true);

    const vm = new VisionManager(HARVEST_VALLEY_MAP);
    expect(vm.collectTeamObservers(world, 'blue')).toHaveLength(0);
    expect(vm.collectTeamObservers(world, 'red')).toHaveLength(0);
  });

  it('is immune to objective damage and ignored by fountain obelisk and turrets', () => {
    const world = createGameWorld();
    let nextId = 100;
    const dummies = spawnPracticeDummies(world, HARVEST_VALLEY_MAP, () => nextId++, 1);
    const blueSpawnDummy = dummies.find((d) => d.practiceDummy?.spawnTeam === 'blue')!;

    const def = HARVEST_VALLEY_OBJECTIVES.blue_fountain_turret;
    const lm = HARVEST_VALLEY_MAP.landmarks.find((l) => l.id === 'blue_fountain_turret')!;
    const blueObelisk: GameEntity = {
      id: 9001,
      team: 'blue',
      position: { x: lm.position.x, z: lm.position.z, yVisual: lm.height },
      health: { current: def.maxHealth, max: def.maxHealth },
      objectiveState: {
        id: def.id,
        type: def.type,
        team: 'blue',
        isActive: isObjectiveActive(def.id, new Set()),
        destroyed: false,
        untargetable: def.untargetable,
      },
      autoAttack: {
        attackRange: mobaToMeters(def.attackRange),
        attackDamage: def.attackDamage,
        cooldownRemaining: 0,
        attackSpeed: def.attackSpeed,
        projectileSpeed: 0,
      },
    };
    world.add(blueObelisk);

    const tracker = new RecentCombatTracker();
    expect(selectTurretTarget(blueObelisk, undefined, world, tracker, 1)).toBeNull();

    const turretCtrl = new TurretCombatController();
    turretCtrl.step(world, 0.5, 1, tracker, () => nextId++);
    expect(blueSpawnDummy.health!.current).toBe(blueSpawnDummy.health!.max);

    // Direct objective damage also deals 0
    const objHit = applyDamage(
      blueSpawnDummy,
      { rawAmount: 1000, type: 'true', bypassProtections: true },
      world,
      blueObelisk
    );
    expect(objHit.finalDamage).toBe(0);
    expect(blueSpawnDummy.health!.current).toBe(blueSpawnDummy.health!.max);
  });

  it('never dies at 0 HP, stays targetable/collidable, and resets to 100% HP after >5s OOC', () => {
    const world = createGameWorld();
    let nextId = 100;
    const dummies = spawnPracticeDummies(world, HARVEST_VALLEY_MAP, () => nextId++, 1);
    const dummy = dummies.find((d) => d.practiceDummy?.spawnTeam === 'blue')!;

    const blueChamp: GameEntity = {
      id: 1,
      team: 'blue',
      champion: { championId: 'kikicha' },
      position: { x: dummy.position!.x, z: dummy.position!.z, yVisual: 6.0 },
      health: { current: 600, max: 600 },
      stats: { attackDamage: 50, abilityPower: 0, armor: 30, magicResist: 30, moveSpeed: 340 },
    };
    world.add(blueChamp);

    // Overkill damage clamps HP at 0 and never kills
    const res1 = applyDamage(dummy, { rawAmount: 5000, type: 'true' }, world, blueChamp, {
      currentSimSec: 10,
    });
    expect(res1.isDead).toBe(false);
    expect(dummy.health!.current).toBe(0);
    expect(dummy.deathState?.isDead).toBeFalsy();
    expect(isEnemyTargetable(dummy, 'blue')).toBe(true);

    // Remains collidable at 0 HP
    resolveWorldEntityCollisions(world.entities, HARVEST_VALLEY_MAP);
    expect(
      Math.hypot(blueChamp.position!.x - dummy.position!.x, blueChamp.position!.z - dummy.position!.z)
    ).toBeGreaterThan(0.5);

    // Hitting the 0-HP dummy at t=14s refreshes the OOC timer (even without currentSimSec on applyDamage)
    const res2 = applyDamage(dummy, { rawAmount: 100, type: 'true' }, world, blueChamp);
    expect(res2.isDead).toBe(false);
    expect(dummy.health!.current).toBe(0);
    stepPracticeDummies(world, 14);
    expect(dummy.health!.current).toBe(0);

    // At exactly 5.0s OOC (t=19.0s), still at 0 HP (>5s required)
    stepPracticeDummies(world, 14 + PRACTICE_DUMMY_RESET_SECONDS);
    expect(dummy.health!.current).toBe(0);

    // At >5.0s OOC (t=19.1s), restores 100% HP
    stepPracticeDummies(world, 19.1);
    expect(dummy.health!.current).toBe(dummy.health!.max);
  });

  it('averages opposing team HP/Armor/MR and mirrors active players when opposing team is empty', () => {
    const world = createGameWorld();
    let nextId = 100;
    const dummies = spawnPracticeDummies(world, HARVEST_VALLEY_MAP, () => nextId++, 1);
    const blueSpawnDummy = dummies.find((d) => d.practiceDummy?.spawnTeam === 'blue')!; // Red team dummy
    const redSpawnDummy = dummies.find((d) => d.practiceDummy?.spawnTeam === 'red')!;   // Blue team dummy

    // Solo Blue player (Red team empty -> Red dummy mirrors Blue player's stats)
    const blueSolo: GameEntity = {
      id: 1,
      team: 'blue',
      champion: { championId: 'kikicha' },
      position: { x: -170, z: 0, yVisual: 6.0 },
      health: { current: 2000, max: 2000 },
      stats: { attackDamage: 60, abilityPower: 0, armor: 100, magicResist: 80, moveSpeed: 340 },
    };
    world.add(blueSolo);

    stepPracticeDummies(world, 1);
    expect(blueSpawnDummy.health!.max).toBe(2000);
    expect(blueSpawnDummy.stats!.armor).toBe(100);
    expect(blueSpawnDummy.stats!.magicResist).toBe(80);
    expect(redSpawnDummy.health!.max).toBe(2000);

    // Add two Red champions -> Blue's Red-team dummy averages Red team; Red's Blue-team dummy uses Blue team
    const red1: GameEntity = {
      id: 2,
      team: 'red',
      champion: { championId: 'kikicha' },
      position: { x: 170, z: 0, yVisual: 6.0 },
      health: { current: 1000, max: 1000 },
      stats: { attackDamage: 60, abilityPower: 0, armor: 40, magicResist: 30, moveSpeed: 340 },
    };
    const red2: GameEntity = {
      id: 3,
      team: 'red',
      champion: { championId: 'kikicha' },
      position: { x: 170, z: 2, yVisual: 6.0 },
      health: { current: 3000, max: 3000 },
      stats: { attackDamage: 60, abilityPower: 0, armor: 120, magicResist: 90, moveSpeed: 340 },
    };
    world.add(red1);
    world.add(red2);

    stepPracticeDummies(world, 2);
    expect(blueSpawnDummy.health!.max).toBe(2000);
    expect(blueSpawnDummy.health!.current).toBe(2000);
    expect(blueSpawnDummy.stats!.armor).toBe(80);
    expect(blueSpawnDummy.stats!.magicResist).toBe(60);

    expect(redSpawnDummy.health!.max).toBe(2000);
    expect(redSpawnDummy.stats!.armor).toBe(100);
    expect(redSpawnDummy.stats!.magicResist).toBe(80);
  });

  it('fast-forwards PRACTICE_MODE matches to 3:00 with minions, jungle, relic, and unlocked wells', async () => {
    process.env.PRACTICE_MODE = 'true';
    const room = new MatchRoom('practice_3m_test');
    await room.initialize();
    room.startGame({ startTickLoop: false });

    try {
      expect(room.getGameTimeSeconds()).toBeGreaterThanOrEqual(PRACTICE_START_TIME_SECONDS - 1e-6);
      const world = room.getWorld();

      const altars = world.entities.filter((e) => Boolean(e.altarState));
      expect(altars.length).toBeGreaterThan(0);
      for (const altar of altars) {
        expect(altar.altarState?.state).toBe('UNLOCKED');
      }

      const relics = world.entities.filter((e) => Boolean(e.relicState));
      expect(relics.length).toBeGreaterThan(0);
      expect(relics.some((r) => r.relicState?.state === 'AVAILABLE')).toBe(true);

      const monsters = world.entities.filter((e) => Boolean(e.monster));
      expect(monsters.length).toBeGreaterThan(0);

      const minions = world.entities.filter((e) => Boolean(e.minion));
      expect(minions.length).toBeGreaterThan(0);

      const dummies = world.entities.filter((e) => Boolean(e.champion?.isPracticeDummy));
      expect(dummies).toHaveLength(2);
    } finally {
      room.dispose();
    }
  });

  it('spawns 4 waves per team (56 minions) and sustains clash participants when enabled', () => {
    process.env.PRACTICE_MODE = 'true';
    process.env.PRACTICE_WAVE_CLASH_WAVES = '4';
    process.env.PRACTICE_CLASH_SUSTAIN = 'true';

    expect(getPracticeWaveClashWaveCount()).toBe(4);
    expect(isPracticeClashSustainEnabled()).toBe(true);

    const world = createGameWorld();
    let nextId = 500;
    const minions = spawnPracticeWaveClash(world, HARVEST_VALLEY_MAP, () => nextId++);
    expect(minions).toHaveLength(56);
    expect(minions.filter((m) => m.team === 'blue')).toHaveLength(28);
    expect(minions.filter((m) => m.team === 'red')).toHaveLength(28);

    const champ: GameEntity = {
      id: nextId++,
      team: 'blue',
      champion: { championId: 'ignatius' },
      position: { x: 0, z: -63, yVisual: 0 },
      health: { current: 200, max: 2000 },
      mana: { current: 50, max: 1000 },
    };
    world.add(champ);
    minions[0]!.health!.current = 100;

    stepPracticeClashSustain(world);
    expect(champ.health!.current).toBe(2000);
    expect(champ.mana!.current).toBe(1000);
    expect(minions[0]!.health!.current).toBe(minions[0]!.health!.max);
  });
});
