import { describe, expect, it } from 'vitest';
import {
  applyComputedChampionStats,
  applyDamage,
  createGameWorld,
  GameEntity,
  GameWorld,
  MapDefinition,
  mobaToMeters,
  RecentCombatTracker,
  SpellVisualEvent,
} from '@zoonexus/shared';
import {
  getChampionArchetype,
  ITEM_CATALOG_BY_ID,
  ITEM_MECHANICS_BY_ID,
} from '@zoonexus/content';
import { PlayerCombatController, PlayerCombatSession } from '../src/combat/player_combat_controller';
import { spawnPracticeDummies, stepPracticeDummies } from '../src/combat/practice_dummy';
import { ShopManager } from '../src/items/shop_manager';
import { buildEntitySnapshots } from '../src/room/snapshot_builder';
import { SpellController } from '../src/spells/spell_controller';

const testMap: MapDefinition = {
  id: 'test_map',
  name: 'Test Map',
  bounds: { min: { x: -200, z: -200 }, max: { x: 200, z: 200 } },
  floors: [{ floor: 1, elevation: 0, polygon: [] }],
  platforms: [],
  ramps: [],
  walls: [],
  staticObstacles: [],
  spawns: [],
  landmarks: [],
};

function createHeroEntity(
  id: number,
  championId: 'ignatius' | 'lily' | 'kikicha',
  team: 'blue' | 'red',
  x: number,
  z: number,
  level: number,
  spellCtrl: SpellController
): GameEntity {
  const arch = getChampionArchetype(championId);
  const entity: GameEntity = {
    id,
    position: { x, yVisual: 0, z },
    team,
    champion: { championId },
    progression: { level, currentXP: 0, targetXP: 280, totalXP: 0 },
    health: { current: arch.health.base, max: arch.health.base },
    mana: { current: arch.mana.base, max: arch.mana.base },
    autoAttack: {
      attackRange: mobaToMeters(arch.attackRange),
      attackDamage: arch.attackDamage.base,
      cooldownRemaining: 0,
      attackSpeed: arch.attackSpeed.base,
      projectileSpeed: mobaToMeters(arch.projectileSpeed),
      windupDuration: arch.windupDuration,
    },
    stats: {
      attackDamage: arch.attackDamage.base,
      abilityPower: 0,
      armor: arch.armor.base,
      magicResist: arch.magicResist.base,
      moveSpeed: arch.moveSpeed,
      attackSpeed: arch.attackSpeed.base,
      attackRange: arch.attackRange,
      bonusHealth: 0,
      bonusAttackDamage: 0,
    },
  };
  applyComputedChampionStats({
    entity,
    archetype: arch,
    catalog: ITEM_CATALOG_BY_ID,
    mechanicsById: ITEM_MECHANICS_BY_ID,
  });
  entity.health = { current: entity.health!.max, max: entity.health!.max };
  entity.mana = { current: entity.mana!.max, max: entity.mana!.max };
  spellCtrl.initializeChampionSpells(entity, championId, level);
  return entity;
}

function calculateAndApplySpeed(entity: GameEntity): number {
  const arch = getChampionArchetype(entity.champion!.championId);
  applyComputedChampionStats({
    entity,
    archetype: arch,
    catalog: ITEM_CATALOG_BY_ID,
    mechanicsById: ITEM_MECHANICS_BY_ID,
  });
  return entity.stats!.moveSpeed;
}

function advanceTicks(
  spellCtrl: SpellController,
  world: GameWorld,
  steps: number,
  dt: number,
  nextId: () => number,
  events: SpellVisualEvent[]
): void {
  const entityById = new Map<number, GameEntity>(world.entities.map((e) => [e.id, e]));
  for (let i = 0; i < steps; i++) {
    for (const e of world.entities) entityById.set(e.id, e);
    spellCtrl.step(
      world,
      dt,
      testMap,
      () => {},
      (evt) => events.push(evt),
      entityById,
      (caster, activeCast) => {
        spellCtrl.castSpell(
          caster,
          activeCast.slot,
          world,
          nextId,
          testMap,
          activeCast.targetPos,
          activeCast.targetEntityId,
          (evt) => events.push(evt),
          undefined,
          undefined,
          undefined,
          entityById,
          undefined,
          { skipAnimationCallback: true, bypassCcCheck: true }
        );
      },
      nextId
    );
  }
}

describe('Ignatius & Lily Authoritative Server Simulation', () => {
  it('executes Ignatius melee auto-attacks without projectiles', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const combat = new PlayerCombatController();
    const tracker = new RecentCombatTracker();
    let seq = 1;
    const nextId = () => seq++;

    const ignatius = createHeroEntity(nextId(), 'ignatius', 'blue', 0, 0, 1, spellCtrl);
    const enemy = createHeroEntity(nextId(), 'lily', 'red', 2.0, 0, 1, spellCtrl);
    enemy.stats!.armor = 0;
    world.add(ignatius);
    world.add(enemy);

    const session: PlayerCombatSession = {
      entityId: ignatius.id,
      targetMove: null,
      targetEntityId: enemy.id,
    };
    const startHp = enemy.health!.current;
    for (let i = 0; i < 6; i++) {
      combat.step(world, [session], null, testMap, 0.1, i * 0.1, tracker, nextId, () => {});
    }

    expect(world.entities.some((e) => Boolean(e.projectile))).toBe(false);
    expect(enemy.health!.current).toBeLessThan(startHp);
  });

  it('runs Ignatius Q 3s following cone with per-stack damage + Passive Smothering Ash', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const events: SpellVisualEvent[] = [];
    let seq = 1;
    const nextId = () => seq++;

    const ignatius = createHeroEntity(nextId(), 'ignatius', 'blue', 0, 0, 7, spellCtrl);
    const frontEnemy = createHeroEntity(nextId(), 'kikicha', 'red', 0, 6, 7, spellCtrl);
    const behindEnemy = createHeroEntity(nextId(), 'lily', 'red', 0, -6, 7, spellCtrl);
    frontEnemy.stats!.magicResist = 0;
    world.add(ignatius);
    world.add(frontEnemy);
    world.add(behindEnemy);

    spellCtrl.upgradeSpell(ignatius, 'Q');
    const hpBefore = frontEnemy.health!.current;
    const behindBefore = behindEnemy.health!.current;

    expect(
      spellCtrl.startSpellCast(ignatius, 'Q', world, nextId, testMap, { x: 0, z: 8 }, undefined, (evt) =>
        events.push(evt)
      )
    ).toBe(true);

    // Instant cast (0s windup): cone zone is active immediately and deals 1-stack tick (12 * 0.25 = 3 dmg)
    const afterTick1 = frontEnemy.health!.current;
    expect(hpBefore - afterTick1).toBeCloseTo(3.0, 2);
    expect(behindEnemy.health!.current).toBe(behindBefore);
    expect(frontEnemy.activeDebuffs?.some((d) => d.id === 'flame_spout_burn')).toBe(true);
    const ash = frontEnemy.activeDebuffs?.find((d) => d.id === 'smothering_ash');
    expect(ash?.value).toBeCloseTo(0.1, 3); // Level 7 milestone = 10%
    expect(events.some((e) => e.type === 'cone_blast' && e.followCaster === true && e.duration === 3.0)).toBe(true);

    // Verify Smothering Ash reduces frontEnemy outgoing damage by 10%
    ignatius.stats!.armor = 0;
    const dmgRes = applyDamage(
      ignatius,
      { rawAmount: 100, type: 'true', sourceEntityId: frontEnemy.id },
      world,
      frontEnemy
    );
    expect(dmgRes.finalDamage).toBeCloseTo(90, 2);

    // Advance 1.75s (7 ticks of 0.25s) so stacks ramp from 1 -> 2 -> 3
    advanceTicks(spellCtrl, world, 7, 0.25, nextId, events);
    const burn = frontEnemy.activeDebuffs?.find((d) => d.id === 'flame_spout_burn');
    expect(burn?.stacks).toBe(3);

    // Move Ignatius closer to behindEnemy and turn facing -Z: behindEnemy now enters following cone!
    ignatius.position!.z = -2;
    ignatius.facingDir = { x: 0, z: -1 };
    advanceTicks(spellCtrl, world, 2, 0.25, nextId, events);
    expect(behindEnemy.health!.current).toBeLessThan(behindBefore);
    expect(behindEnemy.activeDebuffs?.some((d) => d.id === 'flame_spout_burn')).toBe(true);
  });

  it('keeps Ignatius W fixed on cast ground and pulls minions & champions with E while ignoring turrets', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const events: SpellVisualEvent[] = [];
    let seq = 1;
    const nextId = () => seq++;

    const ignatius = createHeroEntity(nextId(), 'ignatius', 'blue', 0, 0, 5, spellCtrl);
    const ally = createHeroEntity(nextId(), 'lily', 'blue', 3, 0, 5, spellCtrl);
    const minion: GameEntity = {
      id: nextId(),
      position: { x: 0, yVisual: 0, z: 8 },
      team: 'red',
      minion: { type: 'melee', lane: 'mid' },
      health: { current: 500, max: 500 },
      stats: { attackDamage: 12, abilityPower: 0, armor: 0, magicResist: 0, moveSpeed: 325 },
    };
    const enemyChamp = createHeroEntity(nextId(), 'kikicha', 'red', 0, 12, 5, spellCtrl);
    const turret: GameEntity = {
      id: nextId(),
      position: { x: 0, yVisual: 0, z: 10 },
      team: 'red',
      objectiveState: { id: 'red_mid_outer', type: 'outer_turret', isActive: true, destroyed: false },
      health: { current: 3000, max: 3000 },
    };

    world.add(ignatius);
    world.add(ally);
    world.add(minion);
    world.add(enemyChamp);
    world.add(turret);

    spellCtrl.upgradeSpell(ignatius, 'W');
    spellCtrl.upgradeSpell(ignatius, 'E');

    // Cast W at (0, 0) then walk Ignatius far away; zone must stay at (0, 0) and keep shielding ally
    spellCtrl.castSpell(ignatius, 'W', world, nextId, testMap, undefined, undefined, (evt) => events.push(evt));
    const zone = world.entities.find((e) => e.persistentZoneState?.spellId === 'ignatius_w')!;
    expect(zone).toBeDefined();
    expect(zone.persistentZoneState?.followSource).toBe(false);
    ignatius.position!.x = 30;
    advanceTicks(spellCtrl, world, 2, 0.1, nextId, events);
    expect(zone.position!.x).toBe(0);
    // Max-HP scaled Taric-style shield (70 + 8% Max HP)
    expect(ally.shield?.current ?? 0).toBeCloseTo(70 + ignatius.health!.max * 0.08, 1);

    // Move Ignatius back to (0, 0) and fire E (+Z): grabs BOTH minion and enemyChamp, leaves turret untouched
    ignatius.position!.x = 0;
    const turretHp = turret.health!.current;
    spellCtrl.castSpell(ignatius, 'E', world, nextId, testMap, { x: 0, z: 20 }, undefined, (evt) =>
      events.push(evt)
    );
    advanceTicks(spellCtrl, world, 10, 0.08, nextId, events);

    expect(minion.position!.z).toBeLessThan(8);
    expect(enemyChamp.position!.z).toBeLessThan(12);
    expect(turret.health!.current).toBe(turretHp);
    expect(events.some((e) => e.type === 'tether_update')).toBe(true);
  });

  it('cancels Ignatius R Infernal Quagmire immediately when interrupted and removes its zone', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const events: SpellVisualEvent[] = [];
    let seq = 1;
    const nextId = () => seq++;

    const ignatius = createHeroEntity(nextId(), 'ignatius', 'blue', 0, 0, 6, spellCtrl);
    const enemy = createHeroEntity(nextId(), 'kikicha', 'red', 0, 4, 6, spellCtrl);
    world.add(ignatius);
    world.add(enemy);

    spellCtrl.upgradeSpell(ignatius, 'R');
    spellCtrl.castSpell(ignatius, 'R', world, nextId, testMap, undefined, undefined, (evt) => events.push(evt));
    expect(ignatius.channelState).toBeDefined();
    expect(world.entities.some((e) => e.persistentZoneState?.spellId === 'ignatius_r')).toBe(true);
    expect(events.some((e) => e.type === 'zone_start' && e.spellId === 'ignatius_r')).toBe(true);

    spellCtrl.cancelChannel(ignatius, world, (evt) => events.push(evt));
    expect(ignatius.channelState).toBeUndefined();
    expect(world.entities.some((e) => e.persistentZoneState?.spellId === 'ignatius_r')).toBe(false);
    expect(events.some((e) => e.type === 'zone_end' && e.spellId === 'ignatius_r')).toBe(true);

    // Also verify natural expiry of Ignatius W emits zone_end so client loops stop cleanly
    events.length = 0;
    spellCtrl.upgradeSpell(ignatius, 'W');
    spellCtrl.castSpell(ignatius, 'W', world, nextId, testMap, undefined, undefined, (evt) => events.push(evt));
    expect(world.entities.some((e) => e.persistentZoneState?.spellId === 'ignatius_w')).toBe(true);
    advanceTicks(spellCtrl, world, 30, 0.1, nextId, events);
    expect(world.entities.some((e) => e.persistentZoneState?.spellId === 'ignatius_w')).toBe(false);
    expect(events.some((e) => e.type === 'zone_end' && e.spellId === 'ignatius_w')).toBe(true);
  });

  it('does not kill or pull a Practice Dummy during Ignatius R Infernal Quagmire', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const shopManager = new ShopManager();
    spellCtrl.setItemHooks({
      onStatsDirty: (entity) => shopManager.recalculateStats(entity, world, 10),
    });
    const events: SpellVisualEvent[] = [];
    let seq = 1;
    const nextId = () => seq++;

    const ignatius = createHeroEntity(nextId(), 'ignatius', 'blue', 0, 0, 18, spellCtrl);
    world.add(ignatius);
    const dummies = spawnPracticeDummies(world, testMap, nextId, 18);
    const redDummy = dummies.find((d) => d.team === 'red')!;
    redDummy.position = { x: 0, yVisual: 0, z: 3 };

    stepPracticeDummies(world, 10, 18);
    const startMaxHp = redDummy.health!.max;
    const startZ = redDummy.position.z;

    spellCtrl.upgradeSpell(ignatius, 'R');
    spellCtrl.castSpell(ignatius, 'R', world, nextId, testMap, undefined, undefined, (evt) => events.push(evt));

    for (let i = 0; i < 25; i++) {
      advanceTicks(spellCtrl, world, 1, 0.1, nextId, events);
      stepPracticeDummies(world, 10 + (i + 1) * 0.1, 18);
    }

    expect(redDummy.health!.max).toBe(startMaxHp);
    expect(redDummy.health!.current).toBeGreaterThan(startMaxHp * 0.8);
    expect(redDummy.position.z).toBe(startZ);
  });

  it('triggers Lily P carrot pickup (mana + 3-attack AS + 1s CD refund), E move/damage penalty, and W trap root/reveal', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const events: SpellVisualEvent[] = [];
    let seq = 1;
    const nextId = () => seq++;

    const lily = createHeroEntity(nextId(), 'lily', 'blue', 0, 0, 6, spellCtrl);
    const enemy = createHeroEntity(nextId(), 'ignatius', 'red', 10, 0, 6, spellCtrl);
    world.add(lily);
    world.add(enemy);

    spellCtrl.upgradeSpell(lily, 'Q');
    spellCtrl.upgradeSpell(lily, 'W');
    spellCtrl.upgradeSpell(lily, 'E');

    // Spend mana & put Q on cooldown before passive carrot spawns
    lily.mana!.current = 100;
    lily.championSpells!.slots.Q.cooldownRemaining = 5;
    advanceTicks(spellCtrl, world, 1, 0.1, nextId, events);

    const carrot = world.entities.find((e) => e.deployableState?.kind === 'harvest_carrot')!;
    expect(carrot).toBeDefined();
    const carrotSnap = buildEntitySnapshots(world, [], testMap, 0, 0).find((s) => s.id === carrot.id);
    expect(carrotSnap?.untargetable).toBe(true);
    expect(carrotSnap?.ownerEntityId).toBe(lily.id);
    lily.position!.x = carrot.position!.x;
    lily.position!.z = carrot.position!.z;
    advanceTicks(spellCtrl, world, 1, 0.1, nextId, events);

    expect(lily.mana!.current).toBeGreaterThan(100);
    expect(lily.championSpells!.slots.Q.cooldownRemaining).toBeLessThanOrEqual(4.0);
    expect(lily.buffs?.find((b) => b.id === 'fresh_harvest')?.stacks).toBe(3);

    // 3 auto attacks consume all Fresh Harvest stacks
    spellCtrl.handleAutoAttackExecuted(lily);
    spellCtrl.handleAutoAttackExecuted(lily);
    spellCtrl.handleAutoAttackExecuted(lily);
    expect(lily.buffs?.find((b) => b.id === 'fresh_harvest')).toBeUndefined();

    // Carrot Feast E heals missing HP and halves MS bonus upon taking champion damage
    lily.health!.current = Math.round(lily.health!.max * 0.4);
    const hpBeforeE = lily.health!.current;
    spellCtrl.castSpell(lily, 'E', world, nextId, testMap, undefined, undefined, (evt) => events.push(evt));
    expect(lily.health!.current).toBeGreaterThan(hpBeforeE);
    const feastBefore = lily.buffs!.find((b) => b.id === 'carrot_feast')!;
    expect(feastBefore.value).toBeCloseTo(0.35, 2);

    const msBeforeHit = calculateAndApplySpeed(lily);
    spellCtrl.handleDamageReceived(lily, enemy, { rawAmount: 50, type: 'magic' }, 50);
    expect(feastBefore.reducedByChampionDamage).toBe(true);
    const msAfterHit = calculateAndApplySpeed(lily);
    expect(msAfterHit).toBeLessThan(msBeforeHit);

    // W Burrow Trap holds max 2 charges, arms in 1s, then roots & reveals enemy stepping onto it
    expect(lily.championSpells!.slots.W.charges).toBe(2);
    spellCtrl.castSpell(lily, 'W', world, nextId, testMap, { x: 8, z: 0 });
    expect(lily.championSpells!.slots.W.charges).toBe(1);
    const trap = world.entities.find((e) => e.deployableState?.kind === 'burrow_trap')!;
    expect(trap.deployableState?.isArmed).toBe(false);

    advanceTicks(spellCtrl, world, 12, 0.1, nextId, events);
    expect(trap.deployableState?.isArmed).toBe(true);

    enemy.position!.x = trap.position!.x;
    enemy.position!.z = trap.position!.z;
    advanceTicks(spellCtrl, world, 1, 0.1, nextId, events);

    expect(enemy.crowdControl?.type).toBe('root');
    expect(events.some((e) => e.type === 'trap_triggered')).toBe(true);
  });

  it('scales Lily Q by distance and explodes Lily R only on the first enemy champion hit with 70% splash', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const events: SpellVisualEvent[] = [];
    let seq = 1;
    const nextId = () => seq++;

    const lily = createHeroEntity(nextId(), 'lily', 'blue', 0, 0, 6, spellCtrl);
    const enemyMinion: GameEntity = {
      id: nextId(),
      position: { x: 0, yVisual: 0, z: 6 },
      team: 'red',
      minion: { type: 'melee', lane: 'mid' },
      health: { current: 500, max: 500 },
      stats: { attackDamage: 12, abilityPower: 0, armor: 0, magicResist: 0, moveSpeed: 325 },
    };
    const primaryChamp = createHeroEntity(nextId(), 'kikicha', 'red', 0, 26, 6, spellCtrl);
    const splashChamp = createHeroEntity(nextId(), 'ignatius', 'red', 4.5, 26, 6, spellCtrl);
    primaryChamp.stats!.armor = 0;
    splashChamp.stats!.armor = 0;
    primaryChamp.health!.current = Math.round(primaryChamp.health!.max * 0.5);
    splashChamp.health!.current = primaryChamp.health!.current;
    splashChamp.health!.max = primaryChamp.health!.max;

    world.add(lily);
    world.add(enemyMinion);
    world.add(primaryChamp);
    world.add(splashChamp);

    spellCtrl.upgradeSpell(lily, 'Q');
    spellCtrl.upgradeSpell(lily, 'R');

    // Q at long distance hits enemyMinion with >1.0x scaling
    const minionBefore = enemyMinion.health!.current;
    spellCtrl.castSpell(lily, 'Q', world, nextId, testMap, { x: 0, z: 15 });
    advanceTicks(spellCtrl, world, 5, 0.08, nextId, events);
    expect(enemyMinion.health!.current).toBeLessThan(minionBefore - 40);

    // Respawn / heal minion and launch Global Carrot Barrage R: passes through minion and hits primaryChamp
    enemyMinion.health!.current = 500;
    const pBefore = primaryChamp.health!.current;
    const sBefore = splashChamp.health!.current;
    spellCtrl.castSpell(lily, 'R', world, nextId, testMap, { x: 0, z: 30 }, undefined, (evt) =>
      events.push(evt)
    );
    advanceTicks(spellCtrl, world, 10, 0.08, nextId, events);

    expect(enemyMinion.health!.current).toBe(500); // Ignored non-champion blocker!
    const primaryDmg = pBefore - primaryChamp.health!.current;
    const splashDmg = sBefore - splashChamp.health!.current;
    expect(primaryDmg).toBeGreaterThan(200);
    expect(splashDmg / primaryDmg).toBeCloseTo(0.7, 2);
    expect(events.some((e) => e.type === 'projectile_explode' && e.spellId === 'lily_r')).toBe(true);

    // Point-blank Lily R emits projectile_flight when hitting on spawn tick before snapshot
    events.length = 0;
    lily.championSpells!.slots.R.cooldownRemaining = 0;
    primaryChamp.position!.x = 0;
    primaryChamp.position!.z = 1.0;
    spellCtrl.castSpell(lily, 'R', world, nextId, testMap, { x: 0, z: 5 }, undefined, (evt) =>
      events.push(evt)
    );
    advanceTicks(spellCtrl, world, 1, 0.033, nextId, events);
    expect(events.some((e) => e.type === 'projectile_flight' && e.spellId === 'lily_r')).toBe(true);
  });

  it('prevents Lily W Burrow Trap from proccing on enemy minions or jungle monsters', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const events: SpellVisualEvent[] = [];
    let seq = 1;
    const nextId = () => seq++;

    const lily = createHeroEntity(nextId(), 'lily', 'blue', 0, 0, 6, spellCtrl);
    const enemyMinion: GameEntity = {
      id: nextId(),
      position: { x: 8, yVisual: 0, z: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'mid' },
      health: { current: 500, max: 500 },
      stats: { attackDamage: 12, abilityPower: 0, armor: 0, magicResist: 0, moveSpeed: 325 },
    };
    const jungleMonster: GameEntity = {
      id: nextId(),
      position: { x: 8, yVisual: 0, z: 0 },
      team: 'neutral',
      monster: {
        monsterType: 'giant_wolf',
        campId: 'blue_wolves',
        monsterLevel: 1,
        spawnPos: { x: 8, z: 0 },
        aggroRadius: 8,
        leashRadius: 12,
        patience: 100,
        maxPatience: 100,
        state: 'IDLE',
        resetGraceRemaining: 0,
        regenTimer: 0,
      },
      health: { current: 1200, max: 1200 },
      stats: { attackDamage: 30, abilityPower: 0, armor: 10, magicResist: 10, moveSpeed: 350 },
    };
    const enemyChamp = createHeroEntity(nextId(), 'ignatius', 'red', 30, 0, 6, spellCtrl);

    world.add(lily);
    world.add(enemyMinion);
    world.add(jungleMonster);
    world.add(enemyChamp);

    spellCtrl.upgradeSpell(lily, 'W');
    spellCtrl.castSpell(lily, 'W', world, nextId, testMap, { x: 8, z: 0 });
    const trap = world.entities.find((e) => e.deployableState?.kind === 'burrow_trap')!;
    expect(trap).toBeDefined();

    // Advance past arm delay (1.0s) while enemy minion and neutral monster stand directly on the trap
    advanceTicks(spellCtrl, world, 15, 0.1, nextId, events);
    expect(trap.deployableState?.isArmed).toBe(true);
    expect(world.entities.some((e) => e.id === trap.id)).toBe(true);
    expect(enemyMinion.crowdControl).toBeUndefined();
    expect(jungleMonster.crowdControl).toBeUndefined();
    expect(events.some((e) => e.type === 'trap_triggered')).toBe(false);

    // Enemy champion stepping onto the armed trap triggers it normally
    enemyChamp.position!.x = trap.position!.x;
    enemyChamp.position!.z = trap.position!.z;
    advanceTicks(spellCtrl, world, 1, 0.1, nextId, events);
    expect(enemyChamp.crowdControl?.type).toBe('root');
    expect(world.entities.some((e) => e.id === trap.id)).toBe(false);
    expect(events.some((e) => e.type === 'trap_triggered')).toBe(true);
  });
});
