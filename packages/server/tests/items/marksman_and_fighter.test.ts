import { describe, expect, it } from 'vitest';
import { ITEM_CATALOG_BY_ID } from '@zoonexus/content';
import {
  applyDamage,
  createGameWorld,
  createInitialItemInventory,
  GameEntity,
  HARVEST_VALLEY_MAP,
} from '@zoonexus/shared';
import { ItemActiveEngine } from '../../src/items/active_engine';
import { ItemPassiveCallbacks, ItemPassiveEngine } from '../../src/items/passive_engine';
import { ShopManager } from '../../src/items/shop_manager';
import { VisionManager } from '../../src/vision/vision_manager';

const MARKSMAN_AND_FIGHTER_IDS = [
  '1043',
  '1054',
  '1056',
  '3031',
  '3044',
  '3057',
  '3025',
  '3078',
  '3100',
  '3077',
  '3074',
  '3748',
  '3085',
  '3091',
  '3115',
  '3124',
  '3153',
  '2015',
  '3087',
  '3094',
  '3095',
  '3022',
  '3033',
  '3123',
  '3071',
  '3072',
  '3134',
  '3142',
  '3147',
  '3814',
  '3144',
  '3155',
  '3156',
  '3161',
  '3508',
  '3812',
  '3140',
  '3139',
  '3046',
  '3053',
] as const;

const testedIds = new Set<string>();
const label = (id: string) => {
  testedIds.add(id);
  return `[${id}] ${ITEM_CATALOG_BY_ID[id]?.name ?? id}`;
};

function makeCallbacks(): ItemPassiveCallbacks {
  return {
    grantGold: (ent, amount) => {
      if (ent.wallet) ent.wallet.currentGold += amount;
    },
    onEntityDeath: (target) => {
      target.deathState = { isDead: true, respawnTimer: 10, deathPosition: { x: 0, z: 0 } };
    },
  };
}

function makeChamp(id = 1, team: 'blue' | 'red' = 'blue', x = 0, z = 0, level = 10): GameEntity {
  return {
    id,
    team,
    champion: { championId: 'kikicha', archetypeId: 'mage' },
    position: { x, yVisual: 0, z },
    health: { current: 1000, max: 1000 },
    mana: { current: 600, max: 600 },
    progression: { level, currentXP: 0, targetXP: 1000, totalXP: 4000 },
    wallet: { currentGold: 20000, totalGoldEarned: 20000, passiveGoldDebt: 0 },
    itemInventory: createInitialItemInventory(),
  };
}

function makeMinion(id = 70, team: 'blue' | 'red' = 'red', x = 2, z = 0): GameEntity {
  return {
    id,
    team,
    minion: { type: 'melee', lane: 'top', waveIndex: 1 },
    position: { x, yVisual: 0, z },
    health: { current: 400, max: 400 },
  };
}

describe('Individual Mechanics: Marksman, Fighter, Crit, On-Hit & Lethality Items (40 items)', () => {
  it(`${label('1043')}: deals +15 bonus physical damage on-hit`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '1043', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    expect(enemy.health!.current).toBeLessThan(enemyHp0);
  });

  it(`${label('1054')}: grants +5 minion on-hit physical damage and HoT regen after taking champion damage`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const holder = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    const minion = makeMinion();
    world.add(holder);
    world.add(enemy);
    world.add(minion);
    holder.itemInventory!.slots[0] = { itemId: '1054', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(holder, world, 0);

    const cb = makeCallbacks();
    passive.onAutoAttackHit(holder, minion, world, 1, cb);
    expect(minion.health!.current).toBeLessThan(400);

    holder.health!.current = 400;
    passive.onDamageReceivedPost(holder, enemy, 'physical', true, 60, world, 1, cb);
    passive.step(world, 2.0, 3, HARVEST_VALLEY_MAP, shop, null, cb);
    expect(holder.health!.current).toBeGreaterThan(405);
  });

  it(`${label('1056')}: grants +5 bonus physical damage on-hit against minions`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const holder = makeChamp(1, 'blue', 0, 0);
    const minion = makeMinion();
    world.add(holder);
    world.add(minion);
    holder.itemInventory!.slots[0] = { itemId: '1056', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(holder, world, 0);

    passive.onAutoAttackHit(holder, minion, world, 1, makeCallbacks());
    expect(minion.health!.current).toBe(395);
  });

  it(`${label('3031')}: boosts Critical Strike Damage Multiplier from 2.0x to 2.25x`, () => {
    const shop = new ShopManager();
    const champ = makeChamp();
    champ.itemInventory!.slots[0] = { itemId: '3031', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ);
    expect(champ.stats!.critDamageMultiplier).toBeCloseTo(2.25, 2);
  });

  it(`${label('3044')}: Rage grants +20 MS on AA and +60 MS upon killing a unit`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const minion = makeMinion();
    world.add(attacker);
    world.add(minion);
    attacker.itemInventory!.slots[0] = { itemId: '3044', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    const msBase = attacker.stats!.moveSpeed;

    passive.onAutoAttackHit(attacker, minion, world, 1, makeCallbacks());
    shop.recalculateStats(attacker, world, 1);
    expect(attacker.stats!.moveSpeed).toBeGreaterThan(msBase);

    const msHit = attacker.stats!.moveSpeed;
    passive.onUnitKilled(attacker, minion, [], world, 1, makeCallbacks());
    shop.recalculateStats(attacker, world, 1);
    expect(attacker.stats!.moveSpeed).toBeGreaterThan(msHit);
  });

  it(`${label('3057')}: Spellblade primes after spell cast and deals +100% base AD physical damage on next AA`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3057', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    passive.onSpellCast(attacker, 'Q', 50, world, 1);
    expect(attacker.itemInventory?.spellbladeReadyUntilSimSec).toBeGreaterThan(1);
    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    expect(enemy.health!.current).toBeLessThan(enemyHp0 - 20);
    expect(attacker.itemInventory?.spellbladeReadyUntilSimSec).toBeUndefined();
  });

  it(`${label('3025')}: Spellblade creates AoE icy field damaging and slowing nearby enemies by 30%`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const primary = makeChamp(2, 'red', 2, 0);
    const bystander = makeChamp(3, 'red', 3, 0);
    world.add(attacker);
    world.add(primary);
    world.add(bystander);
    attacker.itemInventory!.slots[0] = { itemId: '3025', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(primary, world, 0);
    shop.recalculateStats(bystander, world, 0);
    const pri0 = primary.health!.current;
    const by0 = bystander.health!.current;

    passive.onSpellCast(attacker, 'Q', 50, world, 1);
    passive.onAutoAttackHit(attacker, primary, world, 1, makeCallbacks());
    expect(primary.health!.current).toBeLessThan(pri0 - 20);
    expect(bystander.health!.current).toBeLessThan(by0 - 20);
    expect(primary.crowdControl?.slowPercent).toBeCloseTo(0.3, 2);
  });

  it(`${label('3078')}: grants both Rage MS and +200% base AD Spellblade proc`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3078', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const msBase = attacker.stats!.moveSpeed;
    const enemyHp0 = enemy.health!.current;

    passive.onSpellCast(attacker, 'Q', 50, world, 1);
    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    shop.recalculateStats(attacker, world, 1);
    expect(enemy.health!.current).toBeLessThan(enemyHp0 - 80);
    expect(attacker.stats!.moveSpeed).toBeGreaterThan(msBase);
  });

  it(`${label('3100')}: Lich Bane Spellblade deals 75% base AD + 50% AP magic damage on next AA`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3100', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    passive.onSpellCast(attacker, 'Q', 50, world, 1);
    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    expect(enemy.health!.current).toBeLessThan(enemyHp0 - 50);
  });

  it.each(['3077', '3074'] as const)(
    `%s: Cleave damages nearby secondary enemies on melee AA and Crescent active hits AoE`,
    (id) => {
      label(id);
      const shop = new ShopManager();
      const passive = new ItemPassiveEngine();
      const active = new ItemActiveEngine();
      const world = createGameWorld();
      const attacker = makeChamp(1, 'blue', 0, 0);
      const primary = makeChamp(2, 'red', 2, 0);
      const secondary = makeChamp(3, 'red', 3, 0);
      world.add(attacker);
      world.add(primary);
      world.add(secondary);
      attacker.itemInventory!.slots[0] = { itemId: id, quantity: 1, cooldownRemaining: 0, maxCooldown: 10 };
      shop.recalculateStats(attacker, world, 0);
      shop.recalculateStats(primary, world, 0);
      shop.recalculateStats(secondary, world, 0);
      attacker.stats!.attackRange = 175; // Melee holder
      const secHp0 = secondary.health!.current;

      const vfxEvents: Array<{ behaviorId: string; isActive?: boolean }> = [];
      const cb: ItemPassiveCallbacks = {
        ...makeCallbacks(),
        onVisualEvent: (evt) => {
          if (evt.type === 'item_active_vfx') {
            vfxEvents.push({ behaviorId: evt.behaviorId, isActive: evt.isActive });
          }
        },
      };
      passive.onAutoAttackHit(attacker, primary, world, 1, cb);
      expect(secondary.health!.current).toBeLessThan(secHp0);
      expect(vfxEvents).toContainEqual({ behaviorId: 'cleave_tiamat', isActive: false });

      vfxEvents.length = 0;
      const secBeforeActive = secondary.health!.current;
      expect(active.useItemSlot({ entity: attacker, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 2, shopManager: shop, callbacks: cb })).toBe(true);
      expect(secondary.health!.current).toBeLessThan(secBeforeActive);
      expect(vfxEvents).toContainEqual({ behaviorId: 'active_crescent_tiamat', isActive: true });
    }
  );

  it(`${label('3748')}: Titanic Cleave damages nearby enemies by max HP and Active Crescent deals 40 + 10% max HP`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const primary = makeChamp(2, 'red', 2, 0);
    const secondary = makeChamp(3, 'red', 3, 0);
    world.add(attacker);
    world.add(primary);
    world.add(secondary);
    attacker.itemInventory!.slots[0] = { itemId: '3748', quantity: 1, cooldownRemaining: 0, maxCooldown: 20 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(primary, world, 0);
    shop.recalculateStats(secondary, world, 0);
    const secHp0 = secondary.health!.current;

    const vfxEvents: Array<{ behaviorId: string; isActive?: boolean }> = [];
    const cb: ItemPassiveCallbacks = {
      ...makeCallbacks(),
      onVisualEvent: (evt) => {
        if (evt.type === 'item_active_vfx') {
          vfxEvents.push({ behaviorId: evt.behaviorId, isActive: evt.isActive });
        }
      },
    };
    passive.onAutoAttackHit(attacker, primary, world, 1, cb);
    expect(secondary.health!.current).toBeLessThan(secHp0);
    expect(vfxEvents).toContainEqual({ behaviorId: 'cleave_titanic', isActive: false });

    vfxEvents.length = 0;
    const secBeforeActive = secondary.health!.current;
    expect(active.useItemSlot({ entity: attacker, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 2, shopManager: shop, callbacks: cb })).toBe(true);
    // Titanic Active empowers next AA around target rather than damaging immediately on self cast
    expect(attacker.buffs?.some((b) => b.id === 'item_titanic_crescent')).toBe(true);
    expect(secondary.health!.current).toBe(secBeforeActive);
    expect(vfxEvents).toHaveLength(0);
    passive.onAutoAttackHit(attacker, primary, world, 2.2, cb);
    expect(secondary.health!.current).toBeLessThan(secBeforeActive);
    expect(attacker.buffs?.some((b) => b.id === 'item_titanic_crescent')).toBe(false);
    expect(vfxEvents).toContainEqual({ behaviorId: 'cleave_titanic', isActive: true });
  });

  it(`${label('3085')}: Runaan bolts strike nearby secondary enemies when ranged champion auto-attacks`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const primary = makeChamp(2, 'red', 5, 0);
    const nearby1 = makeChamp(3, 'red', 6, 1);
    const nearby2 = makeChamp(4, 'red', 6, -1);
    world.add(attacker);
    world.add(primary);
    world.add(nearby1);
    world.add(nearby2);
    attacker.itemInventory!.slots[0] = { itemId: '3085', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(primary, world, 0);
    shop.recalculateStats(nearby1, world, 0);
    shop.recalculateStats(nearby2, world, 0);
    const n1Hp0 = nearby1.health!.current;
    const n2Hp0 = nearby2.health!.current;

    passive.onAutoAttackHit(attacker, primary, world, 1, makeCallbacks());
    expect(nearby1.health!.current).toBeLessThan(n1Hp0);
    expect(nearby2.health!.current).toBeLessThan(n2Hp0);
  });

  it(`${label('3091')}: deals scaling magic damage on-hit and heals holder when below 50% HP`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0, 12);
    const enemy = makeChamp(2, 'red', 2, 0, 12);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3091', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    attacker.health!.current = attacker.health!.max * 0.3;
    const enemyHp0 = enemy.health!.current;

    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    expect(enemy.health!.current).toBeLessThan(enemyHp0);
    expect(attacker.health!.current).toBeGreaterThan(attacker.health!.max * 0.3);
  });

  it(`${label('3115')}: grants +20% CDR and deals 15 + 15% AP magic damage on-hit`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3115', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    expect(attacker.stats!.cooldownReduction).toBeCloseTo(0.2, 2);
    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    expect(enemy.health!.current).toBeLessThan(enemyHp0 - 15);
  });

  it(`${label('3124')}: grants +15% Dual Pen, builds AS stacks on AA, and doubles on-hit effects via Phantom Hit`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3124', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    attacker.itemInventory!.slots[1] = { itemId: '1043', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    expect(attacker.stats!.armorPenPercent).toBeCloseTo(0.15, 2);
    expect(attacker.stats!.magicPenPercent).toBeCloseTo(0.15, 2);

    const baseAs = attacker.stats!.attackSpeed;
    const cb = makeCallbacks();
    for (let i = 0; i < 6; i++) {
      passive.onAutoAttackHit(attacker, enemy, world, 1 + i * 0.5, cb);
    }
    shop.recalculateStats(attacker, world, 4);
    expect(attacker.itemInventory!.guinsooStacks).toBe(6);
    expect(attacker.stats!.attackSpeed).toBeGreaterThan(baseAs);

    // At 6 stacks, Phantom Hit triggers every 3rd hit doubling on-hit damage (reset HP carefully!)
    const hits: number[] = [];
    for (let k = 0; k < 3; k++) {
      const pre = enemy.health!.current;
      passive.onAutoAttackHit(attacker, enemy, world, 4.1 + k * 0.1, cb);
      hits.push(pre - enemy.health!.current);
    }
    expect(Math.max(...hits)).toBeGreaterThan(Math.min(...hits));
  });

  it(`${label('3153')}: deals 8% current HP physical on-hit and Active deals 100 magic + steals 25% MS`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3153', quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const msBefore = attacker.stats!.moveSpeed;
    const enemyHp0 = enemy.health!.current;

    const cb = makeCallbacks();
    passive.onAutoAttackHit(attacker, enemy, world, 1, cb);
    expect(enemy.health!.current).toBeLessThan(enemyHp0 - 30);

    const hpAfterAa = enemy.health!.current;
    expect(active.useItemSlot({ entity: attacker, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 2, shopManager: shop, callbacks: cb, targetEntityId: enemy.id })).toBe(true);
    shop.recalculateStats(attacker, world, 2);
    expect(enemy.health!.current).toBeLessThan(hpAfterAa);
    expect(enemy.crowdControl?.slowPercent).toBeCloseTo(0.25, 2);
    expect(attacker.stats!.moveSpeed).toBeGreaterThan(msBefore);
  });

  it(`${label('2015')}: charges Energized stacks while moving and procs bonus magic damage at 100 stacks`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 10, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '2015', quantity: 1, stacks: 0, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    const cb = makeCallbacks();
    // Move organically in steps (<15m/step) to build 100 Energized stacks
    passive.step(world, 0.25, 1, HARVEST_VALLEY_MAP, shop, null, cb);
    for (let s = 1; s <= 5; s++) {
      attacker.position!.x = s * 9;
      passive.step(world, 0.25, 1 + s * 0.25, HARVEST_VALLEY_MAP, shop, null, cb);
    }
    expect(attacker.itemInventory!.slots[0]?.stacks).toBe(100);

    passive.onAutoAttackHit(attacker, enemy, world, 3, cb);
    expect(enemy.health!.current).toBeLessThan(enemyHp0 - 20);
    expect(attacker.itemInventory!.slots[0]?.stacks).toBe(0);
  });

  it(`${label('3087')}: Energized Shiv chain lightning strikes up to 5 nearby enemies`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy1 = makeChamp(2, 'red', 3, 0);
    const enemy2 = makeChamp(3, 'red', 5, 0);
    world.add(attacker);
    world.add(enemy1);
    world.add(enemy2);
    attacker.itemInventory!.slots[0] = { itemId: '3087', quantity: 1, stacks: 100, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy1, world, 0);
    shop.recalculateStats(enemy2, world, 0);
    const hp1 = enemy1.health!.current;
    const hp2 = enemy2.health!.current;

    passive.onAutoAttackHit(attacker, enemy1, world, 1, makeCallbacks());
    expect(enemy1.health!.current).toBeLessThan(hp1 - 40);
    expect(enemy2.health!.current).toBeLessThan(hp2 - 40);
  });

  it(`${label('3094')}: grants +150 bonus attack range when Energized and consumes charge on AA for magic dmg`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 5, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3094', quantity: 1, stacks: 0, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    const normalRange = attacker.stats!.attackRange;

    attacker.itemInventory!.slots[0]!.stacks = 100;
    shop.recalculateStats(attacker, world, 1);
    expect(attacker.stats!.attackRange).toBeCloseTo(normalRange + 150, 1);

    shop.recalculateStats(enemy, world, 1);
    const enemyHp0 = enemy.health!.current;
    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    shop.recalculateStats(attacker, world, 1);
    expect(enemy.health!.current).toBeLessThan(enemyHp0 - 30);
    expect(attacker.stats!.attackRange).toBeCloseTo(normalRange, 1);
  });

  it(`${label('3095')}: Energized Stormrazor deals bonus magic dmg and applies 75% decaying slow`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3095', quantity: 1, stacks: 100, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    expect(enemy.health!.current).toBeLessThan(enemyHp0 - 30);
    expect(enemy.crowdControl?.slowPercent).toBeCloseTo(0.75, 2);
    expect(enemy.crowdControl?.decay).toBe(true);
  });

  it(`${label('3022')}: Frozen Mallet basic attacks slow enemy targets`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3022', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);

    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    expect(enemy.crowdControl?.type).toBe('slow');
  });

  it(`${label('3033')}: grants +25% Armor Pen and applies Grievous Wounds on physical damage`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3033', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);

    expect(attacker.stats!.armorPenPercent).toBeCloseTo(0.25, 2);
    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    expect(enemy.activeDebuffs?.some((d) => d.id === 'grievous_wounds')).toBe(true);
  });

  it(`${label('3123')}: applies physical Grievous Wounds on AA`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3123', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);

    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    expect(enemy.activeDebuffs?.some((d) => d.id === 'grievous_wounds')).toBe(true);
  });

  it(`${label('3071')}: grants Rage MS on hit and Carves 4% Armor shred per stack up to 24%`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3071', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    const cb = makeCallbacks();

    for (let i = 0; i < 6; i++) {
      passive.onAutoAttackHit(attacker, enemy, world, 1 + i * 0.2, cb);
    }
    const shred = enemy.activeDebuffs?.find((d) => d.id === 'black_cleaver_shred');
    expect(shred?.value).toBeCloseTo(0.24, 2);
  });

  it(`${label('3072')}: provides 20% Lifesteal and turns excess AA lifesteal into Overheal decaying shield`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0, 10);
    const enemy = makeChamp(2, 'red', 2, 0, 10);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3072', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    enemy.stats!.armor = 0;
    attacker.health!.current = attacker.health!.max;

    expect(attacker.stats!.lifeSteal).toBeCloseTo(0.2, 2);
    applyDamage(enemy, { rawAmount: 200, type: 'physical', sourceEntityId: attacker.id, isAutoAttack: true }, world, attacker, { currentSimSec: 1 });
    expect(attacker.itemInventory!.overhealShield ?? 0).toBeCloseTo(40, 1);
  });

  it(`${label('3134')}: grants +10 Lethality and primes Headhunter bonus physical damage on next spell after a kill`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0, 18);
    const minion = makeMinion();
    const enemy = makeChamp(2, 'red', 3, 0, 10);
    world.add(attacker);
    world.add(minion);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3134', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;
    expect(attacker.stats!.armorPenFlat).toBe(10);

    const cb = makeCallbacks();
    passive.onUnitKilled(attacker, minion, [], world, 1, cb);
    expect(attacker.buffs?.some((b) => b.id === 'item_headhunter_ready')).toBe(true);

    passive.onSpellHit(attacker, enemy, 80, world, 2, true, cb);
    expect(enemy.health!.current).toBeLessThan(enemyHp0);
    expect(attacker.buffs?.some((b) => b.id === 'item_headhunter_ready')).toBe(false);
  });

  it(`${label('3142')}: grants +18 Lethality, +40 OOC MS, and +20% MS + Ghosted active`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0, 18);
    world.add(champ);
    shop.recalculateStats(champ, world, 20);
    const baseMs = champ.stats!.moveSpeed;

    champ.itemInventory!.slots[0] = { itemId: '3142', quantity: 1, cooldownRemaining: 0, maxCooldown: 45 };
    shop.recalculateStats(champ, world, 20);
    expect(champ.stats!.armorPenFlat).toBe(18);
    const oocMs = champ.stats!.moveSpeed;
    expect(oocMs).toBeCloseTo(baseMs + 40, 1);

    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 21, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(champ.isGhosted).toBe(true);
    expect(champ.stats!.moveSpeed).toBeGreaterThan(oocMs);
  });

  it(`${label('3147')}: grants +21 Lethality and triggers Nightstalker unseen bonus physical dmg + 99% slow`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const vision = new VisionManager(HARVEST_VALLEY_MAP);
    const attacker = makeChamp(1, 'blue', -140, 0, 18);
    const enemy = makeChamp(2, 'red', 140, 0, 18);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3147', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;
    expect(attacker.stats!.armorPenFlat).toBe(21);

    const cb = makeCallbacks();
    passive.step(world, 0.25, 1, HARVEST_VALLEY_MAP, shop, vision, cb);
    expect(attacker.buffs?.some((b) => b.id === 'item_nightstalker_ready')).toBe(true);

    attacker.position = { x: 138, yVisual: 0, z: 0 };
    passive.onAutoAttackHit(attacker, enemy, world, 2, cb);
    expect(enemy.health!.current).toBeLessThan(enemyHp0 - 20);
    expect(enemy.crowdControl?.slowPercent).toBeCloseTo(0.99, 2);
  });

  it(`${label('3814')}: grants +18 Lethality and Active Spell Shield blocking hostile spell damage`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0, 18);
    const enemy = makeChamp(2, 'red', 3, 0, 18);
    world.add(champ);
    world.add(enemy);
    champ.itemInventory!.slots[0] = { itemId: '3814', quantity: 1, cooldownRemaining: 0, maxCooldown: 40 };
    shop.recalculateStats(champ, world, 0);
    expect(champ.stats!.armorPenFlat).toBe(18);

    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 5, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(champ.spellShield?.sourceItemId).toBe('3814');
    const blocked = applyDamage(champ, { rawAmount: 300, type: 'magic', sourceEntityId: enemy.id }, world, enemy, { currentSimSec: 6 });
    expect(blocked.finalDamage).toBe(0);
    expect(champ.spellShield).toBeUndefined();
  });

  it(`${label('3144')}: Bilgewater Cutlass active deals 100 magic damage and slows target by 25%`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(caster);
    world.add(enemy);
    caster.itemInventory!.slots[0] = { itemId: '3144', quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
    shop.recalculateStats(caster, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    expect(active.useItemSlot({ entity: caster, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: makeCallbacks(), targetEntityId: enemy.id })).toBe(true);
    expect(enemy.health!.current).toBeLessThan(enemyHp0);
    expect(enemy.crowdControl?.slowPercent).toBeCloseTo(0.25, 2);
  });

  it(`${label('3155')}: triggers Lifeline magic shield when dropping below 30% HP from magic damage`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const defender = makeChamp(1, 'blue', 0, 0, 10);
    const enemy = makeChamp(2, 'red', 3, 0, 10);
    world.add(defender);
    world.add(enemy);
    defender.itemInventory!.slots[0] = { itemId: '3155', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(defender, world, 0);
    defender.health!.current = defender.health!.max * 0.25;

    passive.onDamageReceivedPost(defender, enemy, 'magic', false, 100, world, 5, makeCallbacks());
    expect(defender.itemShield?.magic?.current ?? 0).toBeGreaterThan(0);
  });

  it(`${label('3156')}: triggers Lifeline magic shield and Lifegrip AD + Omnivamp buffs below 30% HP`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const defender = makeChamp(1, 'blue', 0, 0, 12);
    const enemy = makeChamp(2, 'red', 3, 0, 12);
    world.add(defender);
    world.add(enemy);
    defender.itemInventory!.slots[0] = { itemId: '3156', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(defender, world, 0);
    defender.health!.current = defender.health!.max * 0.25;

    passive.onDamageReceivedPost(defender, enemy, 'magic', false, 100, world, 5, makeCallbacks());
    expect(defender.itemShield?.magic?.current ?? 0).toBeGreaterThan(0);
    expect(defender.buffs?.some((b) => b.id === 'item_maw_lifegrip')).toBe(true);
  });

  it(`${label('3161')}: Awakened Dragon primes after casting R and reduces Q/W/E cooldowns by 20% remaining per AA`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0, 11);
    const enemy = makeChamp(2, 'red', 2, 0, 11);
    caster.championSpells = {
      spellPoints: 0,
      passiveMilestone: 1,
      summonerSpells: { D: 'flash', F: 'ignite' },
      slots: {
        P: { rank: 1, cooldownRemaining: 0, maxCooldown: 16 },
        Q: { rank: 3, cooldownRemaining: 10, maxCooldown: 10 },
        W: { rank: 2, cooldownRemaining: 10, maxCooldown: 12 },
        E: { rank: 2, cooldownRemaining: 10, maxCooldown: 14 },
        R: { rank: 2, cooldownRemaining: 0, maxCooldown: 80 },
        D: { rank: 1, cooldownRemaining: 0, maxCooldown: 300 },
        F: { rank: 1, cooldownRemaining: 0, maxCooldown: 180 },
      },
    };
    world.add(caster);
    world.add(enemy);
    caster.itemInventory!.slots[0] = { itemId: '3161', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(caster, world, 0);

    passive.onSpellCast(caster, 'R', 100, world, 1);
    expect(caster.buffs?.some((b) => b.id === 'item_shojin_primed')).toBe(true);
    expect(caster.buffs?.some((b) => b.id === 'item_awakened_dragon')).toBe(false);

    passive.onAutoAttackHit(caster, enemy, world, 2, makeCallbacks());
    expect(caster.buffs?.some((b) => b.id === 'item_awakened_dragon')).toBe(true);
    expect(caster.itemInventory!.passiveCooldowns?.['shojin_awakened_dragon']).toBe(30);
    expect(caster.championSpells!.slots.Q.cooldownRemaining).toBeCloseTo(8, 1);
  });

  it(`${label('3508')}: grants +20% CDR and restores 1.5% missing mana on each AA`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3508', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    expect(attacker.stats!.cooldownReduction).toBeCloseTo(0.2, 2);

    attacker.mana!.current = 100;
    const expectedRestore = (attacker.mana!.max - 100) * 0.015;
    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    expect(attacker.mana!.current).toBeCloseTo(100 + expectedRestore, 1);
  });

  it(`${label('3812')}: grants 15% Omnivamp and staggers 30% of incoming burst damage into a 3s true bleed`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const defender = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    world.add(defender);
    world.add(enemy);
    defender.itemInventory!.slots[0] = { itemId: '3812', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(defender, world, 0);
    expect(defender.stats!.omnivamp).toBeCloseTo(0.15, 2);

    defender.stats!.armor = 0;
    const hpBefore = defender.health!.current;
    const hit = applyDamage(defender, { rawAmount: 100, type: 'physical', sourceEntityId: enemy.id }, world, enemy, { currentSimSec: 1 });
    expect(hit.finalDamage).toBeCloseTo(100, 1);
    expect(hpBefore - defender.health!.current).toBeCloseTo(70, 1);
    expect(defender.bleedDamagePool?.remainingDamage).toBeCloseTo(30, 1);

    const hpAfterBurst = defender.health!.current;
    passive.step(world, 1.5, 2.5, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(defender.health!.current).toBeLessThan(hpAfterBurst);
  });

  it(`${label('3140')}: Quicksilver active cleanses Crowd Control and Grievous Wounds`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0);
    world.add(champ);
    champ.itemInventory!.slots[0] = { itemId: '3140', quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
    shop.recalculateStats(champ, world, 0);
    champ.crowdControl = { type: 'stun', sourceEntityId: 99, duration: 2, remainingDuration: 2, expiresAt: Date.now() + 2000 };
    champ.activeDebuffs = [{ id: 'grievous_wounds', duration: 3, remainingDuration: 3, value: 0.4, sourceEntityId: 99 }];

    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 5, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(champ.crowdControl).toBeUndefined();
    expect(champ.activeDebuffs.some((d) => d.id === 'grievous_wounds')).toBe(false);
  });

  it(`${label('3139')}: Scimitar active cleanses Crowd Control and grants +50% Move Speed burst`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0);
    world.add(champ);
    champ.itemInventory!.slots[0] = { itemId: '3139', quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
    shop.recalculateStats(champ, world, 0);
    const baseMs = champ.stats!.moveSpeed;
    champ.crowdControl = { type: 'root', sourceEntityId: 99, duration: 2, remainingDuration: 2, expiresAt: Date.now() + 2000 };

    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 5, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(champ.crowdControl).toBeUndefined();
    expect(champ.stats!.moveSpeed).toBeGreaterThan(baseMs);
  });

  it(`${label('3046')}: Spectral Waltz grants +7% MS & Ghosting on AA, plus Lifeline shield below 30% HP`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0, 12);
    const enemy = makeChamp(2, 'red', 2, 0, 12);
    world.add(champ);
    world.add(enemy);
    champ.itemInventory!.slots[0] = { itemId: '3046', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    const baseMs = champ.stats!.moveSpeed;

    const cb = makeCallbacks();
    passive.onAutoAttackHit(champ, enemy, world, 1, cb);
    shop.recalculateStats(champ, world, 1);
    expect(champ.stats!.moveSpeed).toBeGreaterThan(baseMs);
    expect(champ.isGhosted).toBe(true);

    champ.health!.current = champ.health!.max * 0.25;
    passive.onDamageReceivedPost(champ, enemy, 'physical', true, 100, world, 2, cb);
    expect(champ.itemShield?.generic?.current ?? 0).toBeGreaterThan(0);
  });

  it(`${label('3053')}: adds +50% Base AD and triggers Lifeline Shield + Tenacity Fury below 30% HP`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0, 12);
    const enemy = makeChamp(2, 'red', 2, 0, 12);
    world.add(champ);
    world.add(enemy);
    shop.recalculateStats(champ, world, 0);
    const baseAd = champ.stats!.attackDamage;

    champ.itemInventory!.slots[0] = { itemId: '3053', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    expect(champ.stats!.attackDamage).toBeCloseTo(baseAd * 1.5, 1);

    champ.health!.current = champ.health!.max * 0.25;
    passive.onDamageReceivedPost(champ, enemy, 'physical', true, 100, world, 2, makeCallbacks());
    expect(champ.itemShield?.generic?.current ?? 0).toBeGreaterThan(0);
    expect(champ.buffs?.some((b) => b.id === 'item_steraks_fury')).toBe(true);
  });

  it('covers all 40 Marksman & Fighter item IDs explicitly', () => {
    expect(testedIds.size).toBe(MARKSMAN_AND_FIGHTER_IDS.length);
  });
});
