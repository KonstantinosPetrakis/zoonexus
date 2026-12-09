import { describe, expect, it } from 'vitest';
import {
  ATTACK_REVEAL_DURATION_SECONDS,
  AStarPathfinder,
  EntitySnapshot,
  GameEntity,
  GameWorld,
  MapDefinition,
  MeleeHitEffect,
  NavGrid,
  RecentCombatTracker,
  SpellVisualEvent,
  HARVEST_VALLEY_OBJECTIVES,
  HarvestValleyMapProvider,
  createGameWorld,
  mobaToMeters,
} from '@zoonexus/shared';
import { VisionManager } from '../src/vision/vision_manager';
import { buildTeamSnapshotPacket } from '../src/vision/snapshot_filter';
import { buildEntitySnapshots } from '../src/room/snapshot_builder';
import { PlayerCombatController, PlayerCombatSession } from '../src/combat/player_combat_controller';
import { MinionCombatController } from '../src/minions/minion_combat_controller';
import { TurretCombatController } from '../src/combat/turret_combat_controller';
import { SpellController } from '../src/spells/spell_controller';

function createTestVisionMap(): MapDefinition {
  const centerWallPoly = [
    { x: -1, z: -12 },
    { x: 1, z: -12 },
    { x: 1, z: 12 },
    { x: -1, z: 12 },
  ];
  return {
    id: 'vision_test_map',
    name: 'Vision Test Map',
    bounds: { min: { x: -100, z: -100 }, max: { x: 100, z: 100 } },
    floors: [{ floor: 1, elevation: 0, polygon: [] }],
    platforms: [],
    ramps: [],
    walls: [
      {
        id: 'center_wall',
        polygon: centerWallPoly,
      },
    ],
    staticObstacles: [centerWallPoly],
    spawns: [],
    landmarks: [
      {
        id: 'test_bush_1',
        type: 'bush',
        floor: 1,
        position: { x: 0, z: 25 },
        radius: 5,
        polygon: [
          { x: -4, z: 21 },
          { x: 4, z: 21 },
          { x: 4, z: 29 },
          { x: -4, z: 29 },
        ],
      },
      {
        id: 'test_bush_behind_wall',
        type: 'bush',
        floor: 1,
        position: { x: 6, z: 0 },
        radius: 3,
        polygon: [
          { x: 4, z: -3 },
          { x: 8, z: -3 },
          { x: 8, z: 3 },
          { x: 4, z: 3 },
        ],
      },
    ],
  };
}

function makeChampion(
  id: number,
  team: 'blue' | 'red',
  x: number,
  z: number,
  opts?: { dead?: boolean; attackRangeMoba?: number; attackDamage?: number }
): GameEntity {
  return {
    id,
    team,
    champion: { championId: 'kikicha' },
    position: { x, yVisual: 0, z },
    health: { current: 500, max: 600 },
    mana: { current: 300, max: 400 },
    stats: {
      attackDamage: opts?.attackDamage ?? 60,
      abilityPower: 0,
      armor: 25,
      magicResist: 30,
      moveSpeed: 340,
      tenacity: 0,
    },
    autoAttack: {
      attackRange: mobaToMeters(opts?.attackRangeMoba ?? 525),
      attackDamage: opts?.attackDamage ?? 60,
      attackSpeed: 1.0,
      cooldownRemaining: 0,
      windupSeconds: 0.2,
    },
    deathState: opts?.dead
      ? { isDead: true, respawnAt: Date.now() + 10000 }
      : { isDead: false, respawnAt: 0 },
  };
}

function makeTurret(id: number, team: 'blue' | 'red', x: number, z: number): GameEntity {
  return {
    id,
    team,
    position: { x, yVisual: 0, z },
    health: { current: 2400, max: 3000 },
    shield: { amount: 250, expiresAt: Date.now() + 5000 },
    objectiveState: {
      id: `${team}_top_turret`,
      type: 'outer_turret',
      team,
      destroyed: false,
      isActive: true,
    },
    autoAttack: {
      attackRange: mobaToMeters(HARVEST_VALLEY_OBJECTIVES.blue_top_turret.attackRange),
      attackDamage: 152,
      attackSpeed: 0.83,
      cooldownRemaining: 0,
      windupSeconds: 0,
    },
    combatTarget: { targetEntityId: 999 },
  };
}

function makeMinion(id: number, team: 'blue' | 'red', x: number, z: number): GameEntity {
  return {
    id,
    team,
    minion: { lane: 'top', type: 'melee' },
    position: { x, yVisual: 0, z },
    health: { current: 477, max: 477 },
    stats: {
      attackDamage: 12,
      abilityPower: 0,
      armor: 0,
      magicResist: 0,
      moveSpeed: 325,
      tenacity: 0,
    },
    autoAttack: {
      attackRange: mobaToMeters(110),
      attackDamage: 12,
      attackSpeed: 1.25,
      cooldownRemaining: 0,
      windupSeconds: 0.2,
    },
    deathState: { isDead: false, respawnAt: 0 },
  };
}

function toRawSnapshots(world: GameWorld): EntitySnapshot[] {
  return world.entities
    .filter((e) => !!e.position)
    .map((e) => {
      let entityType: EntitySnapshot['entityType'] = 'champion';
      if (e.objectiveState) entityType = 'objective';
      else if (e.projectile) entityType = 'projectile';
      else if (e.minion) entityType = 'minion';
      else if (e.altarState) entityType = 'altar';
      else if (e.monster) entityType = 'monster';

      return {
        id: e.id,
        position: e.position!,
        team: e.team,
        entityType,
        health: e.health ? Math.round(e.health.current) : undefined,
        maxHealth: e.health ? Math.round(e.health.max) : undefined,
        shield: e.shield ? Math.round(e.shield.amount) : undefined,
        targetEntityId: e.combatTarget?.targetEntityId,
        objectiveId: e.objectiveState?.id,
        isActive: e.objectiveState?.isActive,
        isDead: e.deathState?.isDead ?? e.objectiveState?.destroyed,
        altarId: e.altarState?.id,
        altarState: e.altarState?.state,
        altarProgress: e.altarState?.captureProgress,
        altarLockoutSec: e.altarState?.lockoutRemainingSec,
        controllingTeam: e.altarState?.controllingTeam,
        monsterType: e.monster?.monsterType,
        monsterLevel: e.monster?.monsterLevel,
      };
    });
}

function buildFilteredForTeam(
  world: GameWorld,
  visionManager: VisionManager,
  viewerTeam: 'blue' | 'red',
  gameTimeSeconds: number,
  meleeHits: MeleeHitEffect[] = [],
  spellEvents: SpellVisualEvent[] = []
) {
  const opposingTeam = viewerTeam === 'blue' ? 'red' : 'blue';
  const entityById = new Map<number, GameEntity>();
  for (const e of world.entities) entityById.set(e.id, e);

  const viewerVis = visionManager.computeTeamVisibility(world, viewerTeam, gameTimeSeconds);
  const opposingVis = visionManager.computeTeamVisibility(world, opposingTeam, gameTimeSeconds);

  return buildTeamSnapshotPacket(
    1,
    Date.now(),
    gameTimeSeconds,
    1,
    toRawSnapshots(world),
    entityById,
    meleeHits,
    spellEvents,
    viewerTeam,
    viewerVis,
    opposingVis,
    visionManager
  );
}

describe('Server-Authoritative Fog of War & Zero Leakage', () => {
  it('strips unseen enemies behind walls and inside bushes from team snapshots', () => {
    const map = createTestVisionMap();
    const vm = new VisionManager(map);
    const world = createGameWorld();

    // Blue champ on left side of wall (-6, -8)
    const blueChamp = makeChampion(1, 'blue', -6, -8);
    // Red champ 1 on right side behind center_wall (6, -8) -> outside any bush, distance 12m (<24.3m sight), but center_wall blocks LoS!
    const redWalled = makeChampion(2, 'red', 6, -8);
    // Red champ 2 inside test_bush_1 (0, 25), Blue champ standing at (-8, 25) outside bush
    const blueOutsideBush = makeChampion(3, 'blue', -8, 25);
    const redInBush = makeChampion(4, 'red', 0, 25);

    world.add(blueChamp);
    world.add(redWalled);
    world.add(blueOutsideBush);
    world.add(redInBush);

    const blueSnap = buildFilteredForTeam(world, vm, 'blue', 10);
    const visibleIds = blueSnap.entities.map((e) => e.id);

    expect(visibleIds).toContain(1);
    expect(visibleIds).toContain(3);
    expect(visibleIds).not.toContain(2);
    expect(visibleIds).not.toContain(4);

    // Check Red's own snapshot: Red inside bush has isInBush=true, isRevealedInBush=false
    const redSnap = buildFilteredForTeam(world, vm, 'red', 10);
    const redInBushSnap = redSnap.entities.find((e) => e.id === 4);
    expect(redInBushSnap?.statusEffects?.isInBush).toBe(true);
    expect(redInBushSnap?.statusEffects?.isRevealedInBush).toBe(false);
  });

  it('shares vision union with allies inside the same bush and marks revealed status', () => {
    const map = createTestVisionMap();
    const vm = new VisionManager(map);
    const world = createGameWorld();

    const blueScout = makeChampion(1, 'blue', -2, 24); // inside test_bush_1
    const blueDistantAlly = makeChampion(2, 'blue', -80, -80);
    const redInBush = makeChampion(3, 'red', 2, 26); // also inside test_bush_1

    world.add(blueScout);
    world.add(blueDistantAlly);
    world.add(redInBush);

    const blueSnap = buildFilteredForTeam(world, vm, 'blue', 15);
    const spottedRed = blueSnap.entities.find((e) => e.id === 3);
    expect(spottedRed).toBeDefined();
    expect(spottedRed?.statusEffects?.isInBush).toBe(true);
    expect(spottedRed?.statusEffects?.isRevealedInBush).toBe(true);

    // Red's own snapshot should report isRevealedInBush=true because Blue can see them
    const redSnap = buildFilteredForTeam(world, vm, 'red', 15);
    const selfRed = redSnap.entities.find((e) => e.id === 3);
    expect(selfRed?.statusEffects?.isInBush).toBe(true);
    expect(selfRed?.statusEffects?.isRevealedInBush).toBe(true);
  });

  it('masks live HP/shield/target on fogged objectives and hides active altar progress', () => {
    const map = createTestVisionMap();
    const vm = new VisionManager(map);
    const world = createGameWorld();

    const blueChamp = makeChampion(1, 'blue', -90, 0);
    const farRedTurret = makeTurret(10, 'red', 80, 0); // far outside 24.3m sight
    const nearbyBlueTurret = makeTurret(11, 'blue', -80, 0); // team owns it
    const redInVisionTurret = makeTurret(12, 'red', -75, 0); // inside blueChamp vision
    const farAltar: GameEntity = {
      id: 20,
      position: { x: 80, yVisual: 0, z: 50 },
      altarState: {
        id: 'west_altar',
        state: 'CAPTURING',
        controllingTeam: 'red',
        capturingTeam: 'blue',
        captureProgress: 0.68,
        lockoutRemainingSec: 42,
        radius: 12.52,
      },
    };
    const farJungleMonster: GameEntity = {
      id: 30,
      position: { x: 80, yVisual: 0, z: -50 },
      health: { current: 800, max: 800 },
      monster: { campId: 'wolves', monsterType: 'giant_wolf', monsterLevel: 2, leashOrigin: { x: 80, z: -50 }, patience: 100, maxPatience: 100 },
    };

    world.add(blueChamp);
    world.add(farRedTurret);
    world.add(nearbyBlueTurret);
    world.add(redInVisionTurret);
    world.add(farAltar);
    world.add(farJungleMonster);

    const blueSnap = buildFilteredForTeam(world, vm, 'blue', 20);

    const foggedTurretSnap = blueSnap.entities.find((e) => e.id === 10);
    expect(foggedTurretSnap).toBeDefined();
    expect(foggedTurretSnap?.isFogged).toBe(true);
    expect(foggedTurretSnap?.health).toBeUndefined();
    expect(foggedTurretSnap?.maxHealth).toBeUndefined();
    expect(foggedTurretSnap?.shield).toBeUndefined();
    expect(foggedTurretSnap?.targetEntityId).toBeUndefined();

    const visibleRedTurretSnap = blueSnap.entities.find((e) => e.id === 12);
    expect(visibleRedTurretSnap?.isFogged).toBe(false);
    expect(visibleRedTurretSnap?.health).toBe(2400);
    expect(visibleRedTurretSnap?.shield).toBe(250);
    expect(visibleRedTurretSnap?.targetEntityId).toBe(999);

    const altarSnap = blueSnap.entities.find((e) => e.id === 20);
    expect(altarSnap).toBeDefined();
    expect(altarSnap?.altarState).toBe('UNLOCKED'); // CAPTURING masked!
    expect(altarSnap?.altarProgress).toBeUndefined();
    expect(altarSnap?.altarCapturingTeam).toBeUndefined();
    expect(altarSnap?.altarLockoutSec).toBeUndefined();

    // Jungle monster in fog omitted
    expect(blueSnap.entities.find((e) => e.id === 30)).toBeUndefined();
  });

  it('filters meleeHits and sanitizes flash_blink and spellEvents outside team vision', () => {
    const map = createTestVisionMap();
    const vm = new VisionManager(map);
    const world = createGameWorld();

    const blueChamp = makeChampion(1, 'blue', -50, 0);
    const hiddenRed = makeChampion(2, 'red', 50, 0);
    const visibleRed = makeChampion(3, 'red', -42, 0);

    world.add(blueChamp);
    world.add(hiddenRed);
    world.add(visibleRed);

    const meleeHits: MeleeHitEffect[] = [
      { id: 1, attackerPos: { x: 50, z: 0 }, targetPos: { x: 52, z: 0 } }, // hidden
      { id: 2, attackerPos: { x: -50, z: 0 }, targetPos: { x: -42, z: 0 } }, // visible
    ];
    const spellEvents: SpellVisualEvent[] = [
      { type: 'flash_blink', origin: { x: 50, z: 0 }, destination: { x: 60, z: 0 } }, // both hidden -> strip
      { type: 'flash_blink', origin: { x: 80, z: 0 }, destination: { x: -42, z: 0 } }, // origin hidden -> clamp origin to dest
      { type: 'ignite_applied', targetId: 2, duration: 5 }, // hidden entity
      { type: 'charm_applied', targetId: 3, duration: 1.5 }, // visible entity
      { type: 'ground_aoe_start', id: 9, position: { x: 65, yVisual: 0, z: 10 }, radius: 3, delaySeconds: 0.7 }, // hidden
    ];

    const blueSnap = buildFilteredForTeam(world, vm, 'blue', 30, meleeHits, spellEvents);

    expect(blueSnap.meleeHits).toHaveLength(1);
    expect(blueSnap.meleeHits?.[0]?.id).toBe(2);

    expect(blueSnap.spellEvents).toHaveLength(2);
    expect(blueSnap.spellEvents?.[0]).toEqual({
      type: 'flash_blink',
      origin: { x: -42, z: 0 },
      destination: { x: -42, z: 0 },
    });
    expect(blueSnap.spellEvents?.[1]).toEqual({
      type: 'charm_applied',
      targetId: 3,
      duration: 1.5,
    });
  });

  it('reveals bush attacker + allies in same bush for 4.5s and hides again after expiry', () => {
    const map = createTestVisionMap();
    const vm = new VisionManager(map);
    const world = createGameWorld();

    const blueVictim = makeChampion(1, 'blue', -8, 25);
    const redAttacker = makeChampion(2, 'red', 0, 25); // inside test_bush_1
    const redBushAlly = makeChampion(3, 'red', 2, 27); // same test_bush_1
    const redOtherPlace = makeChampion(4, 'red', 80, 80); // outside bush

    world.add(blueVictim);
    world.add(redAttacker);
    world.add(redBushAlly);
    world.add(redOtherPlace);

    // Before attacking: neither Red attacker nor Red ally is visible to Blue
    let blueSnap = buildFilteredForTeam(world, vm, 'blue', 50);
    expect(blueSnap.entities.map((e) => e.id)).not.toContain(2);
    expect(blueSnap.entities.map((e) => e.id)).not.toContain(3);

    // Red attacks Blue from inside test_bush_1 at t=50
    vm.recordAttackReveal(redAttacker, blueVictim, world, 50);

    blueSnap = buildFilteredForTeam(world, vm, 'blue', 52);
    expect(blueSnap.entities.map((e) => e.id)).toContain(2);
    expect(blueSnap.entities.map((e) => e.id)).toContain(3);
    expect(blueSnap.entities.map((e) => e.id)).not.toContain(4);
    expect(blueSnap.revealZones).toHaveLength(1);

    // After ATTACK_REVEAL_DURATION_SECONDS (t = 50 + 4.5 = 54.5), expired reveals drop
    vm.pruneExpired(50 + ATTACK_REVEAL_DURATION_SECONDS);
    blueSnap = buildFilteredForTeam(world, vm, 'blue', 50 + ATTACK_REVEAL_DURATION_SECONDS);
    expect(blueSnap.entities.map((e) => e.id)).not.toContain(2);
    expect(blueSnap.entities.map((e) => e.id)).not.toContain(3);
    expect(blueSnap.revealZones).toBeUndefined();
  });

  it('does NOT reveal an attacker to enemy team when hitting neutral jungle monsters', () => {
    const map = createTestVisionMap();
    const vm = new VisionManager(map);
    const world = createGameWorld();

    const blueVision = makeChampion(1, 'blue', -90, 0);
    const redJungler = makeChampion(2, 'red', 75, 0);
    const neutralMonster: GameEntity = {
      id: 3,
      team: 'neutral',
      position: { x: 77, yVisual: 0, z: 0 },
      health: { current: 500, max: 500 },
      monster: { campId: 'wraiths', monsterType: 'wraith', monsterLevel: 1, leashOrigin: { x: 77, z: 0 }, patience: 100, maxPatience: 100 },
    };

    world.add(blueVision);
    world.add(redJungler);
    world.add(neutralMonster);

    vm.recordAttackReveal(redJungler, neutralMonster, world, 60);

    const blueSnap = buildFilteredForTeam(world, vm, 'blue', 61);
    expect(blueSnap.entities.map((e) => e.id)).not.toContain(2);
    expect(blueSnap.revealZones).toBeUndefined();
  });

  it('applies Turret True Sight within 1100 units unless blocked by a wall', () => {
    const map = createTestVisionMap();
    const vm = new VisionManager(map);
    const world = createGameWorld();

    // Blue turret at (-10, 25) -> distance 10m to test_bush_1 center (0, 25).
    // Turret True Sight = 1100 MOBA units = 19.8m. No wall at z=25!
    const blueTurretOpen = makeTurret(1, 'blue', -10, 25);
    const redInBushOpen = makeChampion(2, 'red', 0, 25);

    // Blue turret 2 at (-6, 0) -> distance 12m to test_bush_behind_wall (6, 0), BUT center_wall blocks X=0!
    const blueTurretWalled = makeTurret(3, 'blue', -6, 0);
    const redInWalledBush = makeChampion(4, 'red', 6, 0);

    world.add(blueTurretOpen);
    world.add(redInBushOpen);
    world.add(blueTurretWalled);
    world.add(redInWalledBush);

    const blueVis = vm.computeTeamVisibility(world, 'blue', 10);
    expect(blueVis.canSeeEntity(redInBushOpen)).toBe(true);
    expect(blueVis.canSeeEntity(redInWalledBush)).toBe(false);
  });

  it('cancels chase, minion aggro, turret aggro, and targeted casts when target enters fog/bush', () => {
    const map = createTestVisionMap();
    const vm = new VisionManager(map);
    const world = createGameWorld();
    const combatTracker = new RecentCombatTracker();
    const navGrid = new NavGrid(map);
    const pathfinder = new AStarPathfinder(navGrid);

    const blueChamp = makeChampion(1, 'blue', -8, 25);
    const redChamp = makeChampion(2, 'red', 0, 25); // inside test_bush_1!
    const blueMinion = makeMinion(3, 'blue', -7, 25);
    const blueTurret = makeTurret(4, 'blue', -6, 0); // walled from test_bush_behind_wall
    const redBehindWall = makeChampion(5, 'red', 6, 0);
    blueTurret.combatTarget = { targetEntityId: 5 };

    const spellCtrl = new SpellController();
    spellCtrl.initializeChampionSpells(blueChamp, 'kikicha', 6);
    spellCtrl.upgradeSpell(blueChamp, 'Q');

    world.add(blueChamp);
    world.add(redChamp);
    world.add(blueMinion);
    world.add(blueTurret);
    world.add(redBehindWall);

    let nextId = 100;
    const canSee = (team: 'blue' | 'red', target: GameEntity) =>
      vm.computeTeamVisibility(world, team, 20).canSeeEntity(target);

    // 1. Player chase/pendingCast cancels when target hides in bush
    const session: PlayerCombatSession = {
      entityId: 1,
      targetEntityId: 2,
      targetMove: { x: 0, z: 25 },
      pendingCast: { slot: 'Q', targetEntityId: 2, rangeMeters: mobaToMeters(575) },
    };
    const playerCombat = new PlayerCombatController();
    playerCombat.step(
      world,
      [session],
      pathfinder,
      map,
      1 / 30,
      20,
      combatTracker,
      () => nextId++,
      () => undefined,
      undefined,
      undefined,
      undefined,
      canSee
    );
    expect(session.targetEntityId).toBeNull();
    expect(session.pendingCast).toBeNull();

    // 2. Targeted spell Q cast against unseen target fails
    const castOk = spellCtrl.castSpell(
      blueChamp,
      'Q',
      world,
      () => nextId++,
      map,
      undefined,
      2,
      undefined,
      undefined,
      (caster, tgt) => canSee(caster.team as 'blue' | 'red', tgt)
    );
    expect(castOk).toBe(false);

    // 3. Minion ignores unseen enemy champion in bush
    const minionCombat = new MinionCombatController();
    minionCombat.step(
      world,
      pathfinder,
      map,
      1 / 30,
      20,
      combatTracker,
      () => nextId++,
      () => undefined,
      undefined,
      canSee
    );
    expect(blueMinion.combatTarget).toBeUndefined();

    // 4. Turret drops target behind wall when LoS blocked
    const turretCombat = new TurretCombatController();
    turretCombat.step(world, 1 / 30, 20, combatTracker, () => nextId++, canSee);
    expect(blueTurret.combatTarget).toBeUndefined();
  });

  it('drops vision immediately upon unit death', () => {
    const map = createTestVisionMap();
    const vm = new VisionManager(map);
    const world = createGameWorld();

    const blueScout = makeChampion(1, 'blue', -80, 0, { dead: true });
    const redEnemy = makeChampion(2, 'red', -75, 0);

    world.add(blueScout);
    world.add(redEnemy);

    const blueSnap = buildFilteredForTeam(world, vm, 'blue', 40);
    expect(blueSnap.entities.map((e) => e.id)).not.toContain(2);
  });

  it('integrates with real Harvest Valley map bush polygons without hardcoding', async () => {
    const provider = new HarvestValleyMapProvider();
    const map = await provider.loadMap('harvest_valley');
    const vm = new VisionManager(map);
    const world = createGameWorld();

    const botBush = map.landmarks.find((l) => l.id === 'bot_bush_1');
    expect(botBush?.polygon?.length).toBeGreaterThanOrEqual(3);

    const insidePt = { x: botBush!.position.x, z: botBush!.position.z };
    expect(vm.getContainingBushId(insidePt)).toBe('bot_bush_1');

    const redHiddenInBotBush = makeChampion(1, 'red', insidePt.x, insidePt.z);
    const blueOutside = makeChampion(2, 'blue', insidePt.x - 10, insidePt.z);
    world.add(redHiddenInBotBush);
    world.add(blueOutside);

    const blueVis = vm.computeTeamVisibility(world, 'blue', 100);
    expect(blueVis.canSeeEntity(redHiddenInBotBush)).toBe(false);
  });

  it('grants vision from alive invulnerable/active objectives on Harvest Valley, and drops vision when destroyed', async () => {
    const provider = new HarvestValleyMapProvider();
    const map = await provider.loadMap('harvest_valley');
    const vm = new VisionManager(map);
    const world = createGameWorld();

    let entityId = 1;
    for (const [objId, objDef] of Object.entries(HARVEST_VALLEY_OBJECTIVES)) {
      const lm = map.landmarks.find((l) => l.id === objId);
      expect(lm).toBeDefined();
      world.add({
        id: entityId++,
        team: objDef.team,
        position: { x: lm!.position.x, z: lm!.position.z, yVisual: lm!.height },
        objectiveState: {
          id: objDef.id,
          type: objDef.type,
          team: objDef.team,
          destroyed: false,
          // Tier-locked inner objectives start with isActive=false even though alive
          isActive: objDef.type === 'outer_turret',
        },
      });
    }

    const observers = vm.collectTeamObservers(world, 'blue');
    expect(observers).toHaveLength(9); // all 9 alive blue objectives (2 outer, 2 inhib turrets, 2 inhibs, nexus turret, nexus, fountain obelisk)

    const vis = vm.computeTeamVisibility(world, 'blue', 10);
    const blueNexusLm = map.landmarks.find((l) => l.id === 'blue_nexus')!;
    const blueTopInhibLm = map.landmarks.find((l) => l.id === 'blue_top_inhibitor')!;
    const blueTopTurretLm = map.landmarks.find((l) => l.id === 'blue_top_turret')!;

    expect(vis.canSeePoint(blueNexusLm.position)).toBe(true);
    expect(vis.canSeePoint({ x: blueNexusLm.position.x + 5, z: blueNexusLm.position.z })).toBe(true);
    expect(vis.canSeePoint(blueTopInhibLm.position)).toBe(true);
    expect(vis.canSeePoint(blueTopTurretLm.position)).toBe(true);

    // Destroying blue_top_turret stops it from granting vision
    const outerTurret = world.entities.find(
      (e) => e.objectiveState?.id === 'blue_top_turret'
    )!;
    outerTurret.objectiveState!.destroyed = true;
    outerTurret.objectiveState!.isActive = false;

    const afterDestroyObservers = vm.collectTeamObservers(world, 'blue');
    expect(afterDestroyObservers).toHaveLength(8);

    const afterDestroyVis = vm.computeTeamVisibility(world, 'blue', 11);
    expect(afterDestroyVis.canSeePoint(blueTopTurretLm.position)).toBe(false);
  });

  it('keeps enemy minion/monster CS hidden in fog while broadcasting public KDA on scoreboardKda', () => {
    const map = createTestVisionMap();
    const vm = new VisionManager(map);
    const world = createGameWorld();

    const blueChamp = makeChampion(1, 'blue', -80, 0);
    blueChamp.combatStats = { kills: 1, deaths: 0, assists: 2, minionKills: 12, monsterKills: 3 };

    const redHiddenChamp = makeChampion(2, 'red', 80, 0);
    redHiddenChamp.combatStats = { kills: 2, deaths: 1, assists: 0, minionKills: 25, monsterKills: 6 };

    world.add(blueChamp);
    world.add(redHiddenChamp);

    const rawSnapshots = buildEntitySnapshots(world, [], map, 120, 120000);
    const blueVis = vm.computeTeamVisibility(world, 'blue', 120);
    const redVis = vm.computeTeamVisibility(world, 'red', 120);
    const entityById = new Map(world.entities.map((e) => [e.id, e]));
    const blueSnap = buildTeamSnapshotPacket(
      1,
      120000,
      120,
      1,
      rawSnapshots,
      entityById,
      [],
      [],
      'blue',
      blueVis,
      redVis,
      vm
    );
    expect(blueSnap.entities.map((e) => e.id)).toEqual([1]);
    expect(blueSnap.entities[0]?.minionKills).toBe(12);
    expect(blueSnap.entities[0]?.monsterKills).toBe(3);
    expect(blueSnap.scoreboardKda).toEqual([
      { entityId: 1, playerId: undefined, championId: 'kikicha', team: 'blue', kills: 1, deaths: 0, assists: 2 },
      { entityId: 2, playerId: undefined, championId: 'kikicha', team: 'red', kills: 2, deaths: 1, assists: 0 },
    ]);
    const hiddenEntry = blueSnap.scoreboardKda?.find((e) => e.entityId === 2);
    expect(hiddenEntry).toBeDefined();
    expect('minionKills' in hiddenEntry!).toBe(false);
    expect('monsterKills' in hiddenEntry!).toBe(false);
  });

  it('hides armed enemy burrow traps in normal vision unless revealed by true sight and filters new spell events', () => {
    const map = createTestVisionMap();
    const vm = new VisionManager(map);
    const world = createGameWorld();

    const blueChamp = makeChampion(1, 'blue', -60, 0);
    const blueTurret: GameEntity = {
      id: 10,
      position: { x: -30, yVisual: 0, z: 0 },
      team: 'blue',
      objectiveState: { id: 'blue_mid_outer', type: 'outer_turret', isActive: true, destroyed: false },
      health: { current: 2400, max: 2400 },
    };
    const armedTrapNormalSight: GameEntity = {
      id: 201,
      position: { x: -55, yVisual: 0, z: 0 }, // Within blueChamp normal sight (20m), outside turret true sight (distance 25m > 21.9m)
      team: 'red',
      deployableState: {
        kind: 'burrow_trap',
        ownerId: 99,
        team: 'red',
        spellId: 'lily_w',
        radius: 1.9,
        remainingLifetime: 40,
        armRemaining: 0,
        isArmed: true,
        createdAtSimSec: 5,
        rank: 1,
      },
    };
    const armedTrapTrueSight: GameEntity = {
      id: 202,
      position: { x: -26, yVisual: 0, z: 0 }, // Inside blue outer turret true sight
      team: 'red',
      deployableState: {
        kind: 'burrow_trap',
        ownerId: 99,
        team: 'red',
        spellId: 'lily_w',
        radius: 1.9,
        remainingLifetime: 40,
        armRemaining: 0,
        isArmed: true,
        createdAtSimSec: 5,
        rank: 1,
      },
    };
    world.add(blueChamp);
    world.add(blueTurret);
    world.add(armedTrapNormalSight);
    world.add(armedTrapTrueSight);

    const spellEvents: SpellVisualEvent[] = [
      {
        type: 'cone_blast',
        casterId: 99,
        origin: { x: 80, yVisual: 0, z: 80 },
        direction: { x: 1, z: 0 },
        range: 10.5,
        angleDeg: 65,
        spellId: 'ignatius_q',
      },
      {
        type: 'zone_start',
        id: 300,
        casterId: 99,
        position: { x: 80, yVisual: 0, z: 80 },
        radius: 9,
        duration: 2.5,
        spellId: 'ignatius_w',
      },
      { type: 'zone_end', id: 300, spellId: 'ignatius_w' },
      {
        type: 'projectile_explode',
        position: { x: 80, yVisual: 0, z: 80 },
        radius: 7,
        spellId: 'lily_r',
      },
      {
        type: 'cone_blast',
        casterId: 1,
        origin: { x: -50, yVisual: 0, z: 0 },
        direction: { x: 1, z: 0 },
        range: 10.5,
        angleDeg: 65,
        spellId: 'ignatius_q',
      },
    ];

    const rawSnapshots = buildEntitySnapshots(world, [], map, 20, 20000);
    const blueVis = vm.computeTeamVisibility(world, 'blue', 20);
    const redVis = vm.computeTeamVisibility(world, 'red', 20);
    const entityById = new Map(world.entities.map((e) => [e.id, e]));
    const blueSnap = buildTeamSnapshotPacket(
      1,
      20000,
      20,
      1,
      rawSnapshots,
      entityById,
      [],
      spellEvents,
      'blue',
      blueVis,
      redVis,
      vm
    );

    expect(blueSnap.entities.find((e) => e.id === 201)).toBeUndefined();
    expect(blueSnap.entities.find((e) => e.id === 202)).toBeDefined();
    expect(blueSnap.spellEvents).toHaveLength(2);
    expect(blueSnap.spellEvents?.map((e) => e.type)).toEqual(['zone_end', 'cone_blast']);
  });
});
