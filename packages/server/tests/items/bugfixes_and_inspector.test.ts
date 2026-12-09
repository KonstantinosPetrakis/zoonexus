import { describe, expect, it } from 'vitest';
import {
  BROKEN_STOPWATCH_ITEM_ID,
  computeChampionStats,
  createGameWorld,
  createInitialItemInventory,
  executeAutoAttack,
  GameEntity,
  hasStatusBadge,
  MAGE_BASELINE_ARCHETYPE,
  mobaToMeters,
  RecentCombatTracker,
  SpellVisualEvent,
  STOPWATCH_ITEM_ID,
  HARVEST_VALLEY_MAP,
} from '@zoonexus/shared';
import { ITEM_CATALOG_BY_ID } from '@zoonexus/content';
import { ItemActiveEngine } from '../../src/items/active_engine';
import { ItemPassiveCallbacks, ItemPassiveEngine } from '../../src/items/passive_engine';
import { ShopManager } from '../../src/items/shop_manager';
import { buildEntitySnapshots } from '../../src/room/snapshot_builder';

function makeChamp(id: number, team: 'blue' | 'red', x: number, z: number): GameEntity {
  const base = computeChampionStats(MAGE_BASELINE_ARCHETYPE, 11);
  return {
    id,
    team,
    position: { x, yVisual: 0, z },
    velocity: { vx: 0, vz: 0 },
    health: { current: base.maxHealth, max: base.maxHealth },
    mana: { current: base.maxMana, max: base.maxMana },
    stats: {
      attackDamage: base.attackDamage,
      abilityPower: 0,
      armor: base.armor,
      magicResist: base.magicResist,
      moveSpeed: base.moveSpeed,
      healthRegenPer5s: base.healthRegenPer5s,
      manaRegenPer5s: base.manaRegenPer5s,
      attackRange: base.attackRange,
      attackSpeed: base.attackSpeed,
    },
    wallet: { currentGold: 5000, totalGoldEarned: 5000, passiveGoldDebt: 0 },
    progression: { level: 11, currentXP: 0, targetXP: 1000, totalXP: 5000 },
    champion: { championId: 'kikicha' },
    itemInventory: createInitialItemInventory(),
    autoAttack: {
      attackRange: mobaToMeters(base.attackRange),
      attackDamage: base.attackDamage,
      cooldownRemaining: 0,
      attackSpeed: base.attackSpeed,
      projectileSpeed: 20,
    },
  };
}

function makeCallbacks(vfxOut: SpellVisualEvent[] = []): ItemPassiveCallbacks {
  return {
    grantGold: (ent, amount) => {
      if (ent.wallet) ent.wallet.currentGold += amount;
    },
    onEntityDeath: () => {},
    onVisualEvent: (evt) => vfxOut.push(evt),
  };
}

describe('Item Bugfixes, Visual Payloads & Unit Inspector Snapshots', () => {
  it('applies Thornmail and Cold Steel on melee minions and jungle monsters while ignoring turrets', () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const vfx: SpellVisualEvent[] = [];
    const cb = makeCallbacks(vfx);
    const tracker = new RecentCombatTracker();

    const tank = makeChamp(1, 'blue', 0, 0);
    tank.itemInventory!.slots[0] = { itemId: '3075', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    tank.itemInventory!.slots[1] = { itemId: '3082', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(tank, world, 0);

    const meleeMinion: GameEntity = {
      id: 10,
      team: 'red',
      position: { x: 1, yVisual: 0, z: 0 },
      health: { current: 400, max: 400 },
      stats: { attackDamage: 20, abilityPower: 0, armor: 0, magicResist: 0, moveSpeed: 325 },
      minion: { type: 'melee', lane: 'top' },
      autoAttack: { attackRange: 2.2, attackDamage: 20, cooldownRemaining: 0, attackSpeed: 1, projectileSpeed: 0 },
    };
    const monster: GameEntity = {
      id: 11,
      team: 'neutral',
      position: { x: 1.2, yVisual: 0, z: 0 },
      health: { current: 800, max: 800 },
      stats: { attackDamage: 30, abilityPower: 0, armor: 0, magicResist: 0, moveSpeed: 330 },
      monster: {
        campId: 'blue_golem',
        monsterType: 'golem',
        monsterLevel: 3,
        isEpicBoss: false,
        spawnPosition: { x: 1.2, z: 0 },
        leashRadius: 10,
        patience: 100,
        maxPatience: 100,
        isResetting: false,
      },
      autoAttack: { attackRange: 2.5, attackDamage: 30, cooldownRemaining: 0, attackSpeed: 0.8, projectileSpeed: 0 },
    };
    const turret: GameEntity = {
      id: 12,
      team: 'red',
      position: { x: 4, yVisual: 0, z: 0 },
      health: { current: 2500, max: 2500 },
      objectiveState: { id: 'red_top_outer_turret', type: 'outer_turret', team: 'red', isActive: true, destroyed: false },
    };
    world.add(tank);
    world.add(meleeMinion);
    world.add(monster);
    world.add(turret);

    let seqId = 100;
    const forwardPostDamage = (tgt: GameEntity, src: GameEntity | undefined, dmg: { type: 'magic' | 'physical' | 'true'; isAutoAttack?: boolean }, res: { finalDamage: number }) => {
      if (res.finalDamage > 0 && tgt.champion) {
        passive.onDamageReceivedPost(tgt, src, dmg.type, Boolean(dmg.isAutoAttack), res.finalDamage, world, 1, cb);
      }
    };

    executeAutoAttack({ attacker: meleeMinion, target: tank, nextEntityId: () => seqId++, world, combatTracker: tracker, currentSimTime: 1, onPostDamage: (t, s, d, r) => forwardPostDamage(t, s, d, r) });
    executeAutoAttack({ attacker: monster, target: tank, nextEntityId: () => seqId++, world, combatTracker: tracker, currentSimTime: 1, onPostDamage: (t, s, d, r) => forwardPostDamage(t, s, d, r) });
    passive.onDamageReceivedPost(tank, turret, 'physical', true, 120, world, 1, cb);

    expect(meleeMinion.health!.current).toBeLessThan(400);
    expect(monster.health!.current).toBeLessThan(800);
    expect(meleeMinion.activeDebuffs?.some((d) => d.id === 'cold_steel_as_slow')).toBe(true);
    expect(monster.activeDebuffs?.some((d) => d.id === 'cold_steel_as_slow')).toBe(true);
    expect(turret.health!.current).toBe(2500);
    expect(vfx.some((e) => e.type === 'item_active_vfx' && e.behaviorId === 'thorns_reflect')).toBe(true);
  });

  it('clears Youmuu ghosting when its active expires and never ghosts on Scimitar/Mikaels/BotRK', () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0);
    world.add(champ);

    champ.itemInventory!.slots[0] = { itemId: '3139', quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
    champ.crowdControl = { type: 'slow', slowPercent: 0.4, duration: 2, expiresAt: Date.now() + 2000 };
    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    passive.step(world, 0.1, 1.1, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(champ.isGhosted).toBe(false);

    champ.itemInventory!.slots[1] = { itemId: '3142', quantity: 1, cooldownRemaining: 0, maxCooldown: 45 };
    expect(active.useItemSlot({ entity: champ, slotIndex: 1, world, map: HARVEST_VALLEY_MAP, currentSimSec: 2, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    passive.step(world, 0.1, 2.1, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(champ.isGhosted).toBe(true);

    // Simulate Youmuu MS buff expiring -> ghosting must clear immediately
    champ.buffs = (champ.buffs ?? []).filter((b) => b.id !== 'item_youmuus_ms');
    passive.step(world, 0.1, 9.0, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(champ.isGhosted).toBe(false);
  });

  it('consumes Rapid Firecannon range on attack launch and spawns Runaan secondary bolts without double-procs', () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const cb = makeCallbacks();
    const adc = makeChamp(1, 'blue', 0, 0);
    const target = makeChamp(2, 'red', 12, 0);
    const extra1 = makeChamp(3, 'red', 13, 1);
    const extra2 = makeChamp(4, 'red', 13, -1);
    world.add(adc);
    world.add(target);
    world.add(extra1);
    world.add(extra2);

    adc.itemInventory!.slots[0] = { itemId: '3094', quantity: 1, stacks: 100, cooldownRemaining: 0, maxCooldown: 0 };
    adc.itemInventory!.slots[1] = { itemId: '3085', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(adc, world, 0);
    shop.recalculateStats(target, world, 0);
    const rangeWithRfc = adc.stats!.attackRange!;
    expect(rangeWithRfc).toBeGreaterThan(adc.progression!.level > 0 ? 525 : 525);

    let nextId = 500;
    const primaryProj = executeAutoAttack({
      attacker: adc,
      target,
      nextEntityId: () => nextId++,
      world,
      currentSimTime: 1,
      onAttackExecuted: (att, tgt, proj) => passive.onAttackExecuted(att, tgt, proj, world, 1, () => nextId++, shop, cb),
    });
    expect(primaryProj).not.toBeNull();
    expect(adc.itemInventory!.slots[0]!.stacks).toBe(0);
    expect(adc.stats!.attackRange).toBeLessThan(rangeWithRfc);
    expect(primaryProj!.projectile!.energizedProc?.isRfc).toBe(true);

    const runaanBolts = world.entities.filter((e) => e.projectile?.spellId === 'runaans_bolt');
    expect(runaanBolts).toHaveLength(2);

    const extra1HpBefore = extra1.health!.current;
    passive.onAutoAttackHit(adc, target, world, 1.5, cb, { projectile: primaryProj! });
    // Primary hit should NOT deal duplicate instant Runaan damage since bolts were launched as projectiles
    expect(extra1.health!.current).toBe(extra1HpBefore);
  });

  it('replaces Stopwatch with Broken Stopwatch preserving shop discount and emits Twin Shadows ghosts', () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 6, 0);
    caster.position = { ...HARVEST_VALLEY_MAP.spawns[0]!.position, yVisual: 6 };
    world.add(caster);
    world.add(enemy);

    expect(shop.buyItem(caster, STOPWATCH_ITEM_ID, world, HARVEST_VALLEY_MAP, 0).ok).toBe(true);
    expect(active.useItemSlot({ entity: caster, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(caster.itemInventory!.slots[0]?.itemId).toBe(BROKEN_STOPWATCH_ITEM_ID);
    expect(caster.stasisUntilSimSec).toBeCloseTo(3.5, 2);

    const stopwatchParent = Object.values(ITEM_CATALOG_BY_ID).find(
      (it) => it.gold.purchasable && it.childItemIds.includes(STOPWATCH_ITEM_ID)
    )!;
    caster.wallet!.currentGold = 6000;
    const goldBeforeParent = caster.wallet!.currentGold;
    const upgradeRes = shop.buyItem(caster, stopwatchParent.id, world, HARVEST_VALLEY_MAP, 5);
    expect(upgradeRes.ok).toBe(true);
    if (upgradeRes.ok) {
      // Broken Stopwatch (2421) grants the exact Stopwatch component discount toward its parent item
      const stopwatchCost = ITEM_CATALOG_BY_ID[STOPWATCH_ITEM_ID]!.gold.total;
      expect(goldBeforeParent - caster.wallet!.currentGold).toBe(stopwatchParent.gold.total - stopwatchCost);
    }

    caster.itemInventory!.slots[1] = { itemId: '3905', quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
    let seqId = 900;
    expect(active.useItemSlot({ entity: caster, slotIndex: 1, world, map: HARVEST_VALLEY_MAP, currentSimSec: 6, shopManager: shop, callbacks: makeCallbacks(), nextEntityId: () => seqId++ })).toBe(true);
    expect(world.entities.some((e) => e.projectile?.spellId === 'item_spooky_ghost')).toBe(true);
  });

  it('populates clean slot counts, passive cooldowns, statuses, modelScale, and NPC inspector stats in snapshots', () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const cb = makeCallbacks();
    const hero = makeChamp(1, 'blue', HARVEST_VALLEY_MAP.spawns[0]!.position.x, HARVEST_VALLEY_MAP.spawns[0]!.position.z);
    hero.position!.yVisual = 6;
    const burningEnemy = makeChamp(2, 'red', 3, 0);
    const minion: GameEntity = {
      id: 20,
      team: 'red',
      position: { x: 5, yVisual: 0, z: 0 },
      health: { current: 300, max: 300 },
      stats: { attackDamage: 15, abilityPower: 0, armor: 5, magicResist: 2, moveSpeed: 325 },
      minion: { type: 'ranged', lane: 'top' },
      autoAttack: { attackRange: mobaToMeters(550), attackDamage: 15, cooldownRemaining: 0, attackSpeed: 0.7, projectileSpeed: 12 },
    };
    world.add(hero);
    world.add(burningEnemy);
    world.add(minion);

    expect(shop.buyItem(hero, '1036', world, HARVEST_VALLEY_MAP, 0).ok).toBe(true);
    hero.itemInventory!.slots[0] = { itemId: '1036', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    hero.itemInventory!.slots[1] = { itemId: '2003', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    hero.itemInventory!.slots[2] = { itemId: '3151', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    hero.itemInventory!.slots[3] = { itemId: '3094', quantity: 1, stacks: 99.8, cooldownRemaining: 0, maxCooldown: 0 };
    hero.itemInventory!.slots[4] = { itemId: '3083', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    hero.itemInventory!.lastDamagedTimeSimSec = 8;
    hero.itemInventory!.hauntingMadnessStacks = 4;
    hero.buffs = [
      { id: 'item_pot_health', duration: 15, remainingDuration: 9.2, expiresAt: Date.now() + 9200 },
      { id: 'item_gargoyle_metallicize', duration: 4, remainingDuration: 2.5, expiresAt: Date.now() + 2500, value: 1.4 },
    ];
    passive.onSpellHit(hero, burningEnemy, 50, world, 10, true, cb);

    const snaps = buildEntitySnapshots(world, [{ entityId: hero.id }], HARVEST_VALLEY_MAP, 10, Date.now());
    const heroSnap = snaps.find((s) => s.id === hero.id)!;
    const enemySnap = snaps.find((s) => s.id === burningEnemy.id)!;
    const minionSnap = snaps.find((s) => s.id === minion.id)!;

    expect(heroSnap.modelScale).toBe(1.25);
    expect(heroSnap.statusEffects?.activePotion?.itemId).toBe('2003');
    expect(hasStatusBadge(enemySnap.statusEffects, 'burning')).toBe(true);
    expect(minionSnap.stats?.attackRange).toBe(550);
    expect(minionSnap.stats?.attackSpeed).toBe(0.7);

    const longSword = heroSnap.inventory!.find((s) => s.slotIndex === 0)!;
    const potion = heroSnap.inventory!.find((s) => s.slotIndex === 1)!;
    const guise = heroSnap.inventory!.find((s) => s.slotIndex === 2)!;
    const rfc = heroSnap.inventory!.find((s) => s.slotIndex === 3)!;
    const warmog = heroSnap.inventory!.find((s) => s.slotIndex === 4)!;

    expect(longSword.countText).toBeUndefined();
    expect(potion.countText).toBe('1');
    expect(guise.countText).toBe('8%');
    expect(rfc.stacks).toBe(99);
    expect(rfc.countText).toBe('99');
    expect(warmog.passiveCooldownRemaining).toBeCloseTo(4, 1);
    expect(warmog.passiveMaxCooldown).toBe(6);
  });

  it('emits Redemption ground telegraph and detonation VFX at elevated floor height (yVisual = 6 on spawn)', () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const vfx: SpellVisualEvent[] = [];
    const cb = makeCallbacks(vfx);
    const spawnPos = HARVEST_VALLEY_MAP.spawns[0]!.position;
    const caster = makeChamp(1, 'blue', spawnPos.x, spawnPos.z);
    caster.position!.yVisual = 6;
    world.add(caster);
    caster.itemInventory!.slots[0] = { itemId: '3107', quantity: 1, cooldownRemaining: 0, maxCooldown: 120 };
    shop.recalculateStats(caster, world, 0);

    expect(
      active.useItemSlot({
        entity: caster,
        slotIndex: 0,
        world,
        map: HARVEST_VALLEY_MAP,
        currentSimSec: 1,
        shopManager: shop,
        callbacks: cb,
        targetPos: { x: spawnPos.x, z: spawnPos.z },
      })
    ).toBe(true);

    const startEvt = vfx.find(
      (e): e is Extract<SpellVisualEvent, { type: 'item_active_vfx' }> =>
        e.type === 'item_active_vfx' && e.behaviorId === 'active_redemption_start'
    );
    expect(startEvt).toBeDefined();
    expect(startEvt!.position.yVisual).toBeCloseTo(6, 1);

    active.step(world, 2.6, 3.6, cb);
    const detEvt = vfx.find(
      (e): e is Extract<SpellVisualEvent, { type: 'item_active_vfx' }> =>
        e.type === 'item_active_vfx' && e.behaviorId === 'active_redemption_detonate'
    );
    expect(detEvt).toBeDefined();
    expect(detEvt!.position.yVisual).toBeCloseTo(6, 1);
  });
});
