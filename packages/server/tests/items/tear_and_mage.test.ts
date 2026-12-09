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

const TEAR_AND_MAGE_IDS = [
  '3070',
  '3003',
  '3040',
  '3004',
  '3042',
  '3010',
  '3001',
  '3027',
  '1083',
  '3802',
  '3052',
  '3191',
  '3090',
  '2420',
  '3285',
  '3907',
  '3145',
  '3146',
  '3030',
  '3152',
  '3102',
  '3104',
  '3116',
  '3136',
  '3151',
  '3165',
  '3170',
  '3905',
] as const;

const testedIds = new Set<string>();
const label = (id: string) => {
  testedIds.add(id);
  return `[${id}] ${ITEM_CATALOG_BY_ID[id]?.name ?? id}`;
};

function makeCallbacks(goldLog: number[] = []): ItemPassiveCallbacks {
  return {
    grantGold: (ent, amount) => {
      if (ent.wallet) ent.wallet.currentGold += amount;
      goldLog.push(amount);
    },
    onEntityDeath: (target) => {
      target.deathState = { isDead: true, respawnTimer: 10, deathPosition: { x: 0, z: 0 } };
    },
  };
}

function makeChamp(id = 1, team: 'blue' | 'red' = 'blue', x = 0, z = 0, level = 8): GameEntity {
  return {
    id,
    team,
    champion: { championId: 'kikicha', archetypeId: 'mage' },
    position: { x, yVisual: 0, z },
    health: { current: 1000, max: 1000 },
    mana: { current: 800, max: 800 },
    progression: { level, currentXP: 0, targetXP: 1000, totalXP: 3000 },
    wallet: { currentGold: 20000, totalGoldEarned: 20000, passiveGoldDebt: 0 },
    itemInventory: createInitialItemInventory(),
  };
}

function makeMinion(id = 60, team: 'blue' | 'red' = 'red', x = 2, z = 0): GameEntity {
  return {
    id,
    team,
    minion: { type: 'melee', lane: 'top', waveIndex: 1 },
    position: { x, yVisual: 0, z },
    health: { current: 300, max: 300 },
  };
}

describe('Individual Mechanics: Tear, Stacking, Stasis & Mage Items (28 items)', () => {
  it(`${label('3070')}: stacks max mana via Mana Charge and refunds 10% mana spent on spell cast`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    champ.itemInventory!.slots[0] = { itemId: '3070', quantity: 1, stacks: 0, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    champ.mana!.current = 400;

    passive.onSpellCast(champ, 'Q', 100, world, 1);
    expect(champ.itemInventory!.slots[0]?.stacks).toBeGreaterThan(0);
    expect(champ.mana!.current).toBeCloseTo(410, 1);
  });

  it(`${label('3003')}: grants 10% CDR + Awe AP (1% max mana) and evolves into 3040 at 750 stacks`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    champ.itemInventory!.slots[0] = { itemId: '3003', quantity: 1, stacks: 750, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);

    expect(champ.stats!.cooldownReduction).toBeCloseTo(0.1, 2);
    expect(champ.stats!.abilityPower).toBeGreaterThan(50);

    passive.step(world, 0.25, 1, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(champ.itemInventory!.slots[0]?.itemId).toBe('3040');
  });

  it(`${label('3040')}: grants 10% CDR, 3% mana Awe AP, and Active Mana Shield consuming 15% current mana`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    champ.itemInventory!.slots[0] = { itemId: '3040', quantity: 1, stacks: 750, cooldownRemaining: 0, maxCooldown: 120 };
    shop.recalculateStats(champ, world, 0);
    const manaBefore = champ.mana!.current;

    expect(champ.stats!.abilityPower).toBeGreaterThan(50 + champ.mana!.max * 0.025);
    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(champ.mana!.current).toBeCloseTo(manaBefore * 0.85, 1);
    expect(champ.itemShield?.generic?.current).toBeCloseTo(150 + manaBefore * 0.15, 1);
  });

  it(`${label('3004')}: grants Awe AD (2% max mana) + 15% refund and evolves into 3042 at 750 stacks`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    champ.itemInventory!.slots[0] = { itemId: '3004', quantity: 1, stacks: 750, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    const baseAd = ITEM_CATALOG_BY_ID['3004'].stats.attackDamage ?? 0;

    expect(champ.stats!.attackDamage).toBeGreaterThan(baseAd + champ.mana!.max * 0.02);
    champ.mana!.current = 400;
    passive.onSpellCast(champ, 'Q', 100, world, 1);
    expect(champ.mana!.current).toBeCloseTo(415, 1);

    passive.step(world, 0.25, 2, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(champ.itemInventory!.slots[0]?.itemId).toBe('3042');
  });

  it(`${label('3042')}: Shock drains 3% current mana on AA/single-target spell to deal 6% mana bonus physical damage`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    world.add(attacker);
    world.add(enemy);
    attacker.itemInventory!.slots[0] = { itemId: '3042', quantity: 1, stacks: 750, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const manaBefore = attacker.mana!.current;
    const enemyHpBefore = enemy.health!.current;

    passive.onAutoAttackHit(attacker, enemy, world, 1, makeCallbacks());
    expect(attacker.mana!.current).toBeCloseTo(manaBefore * 0.97, 1);
    expect(enemy.health!.current).toBeLessThan(enemyHpBefore);
  });

  it(`${label('3010')}: Eternity restores mana from damage taken and heals HP from mana spent`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    world.add(champ);
    world.add(enemy);
    champ.itemInventory!.slots[0] = { itemId: '3010', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    champ.stats!.magicResist = 0;
    champ.mana!.current = 200;
    champ.health!.current = 500;

    applyDamage(champ, { rawAmount: 200, type: 'magic', sourceEntityId: enemy.id }, world, enemy, { currentSimSec: 1 });
    expect(champ.mana!.current).toBeCloseTo(230, 1);

    champ.health!.current = 500;
    passive.onSpellCast(champ, 'Q', 100, world, 2);
    expect(champ.health!.current).toBeCloseTo(520, 1);
  });

  it(`${label('3001')}: combines Eternity with Abyssal Aura (+15% magic damage taken by nearby enemy champions)`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const tank = makeChamp(1, 'blue', 0, 0);
    const casterAlly = makeChamp(3, 'blue', 1, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    const noAbyssal = makeChamp(4, 'red', 60, 0);
    world.add(tank);
    world.add(casterAlly);
    world.add(enemy);
    world.add(noAbyssal);
    tank.itemInventory!.slots[0] = { itemId: '3001', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(tank, world, 0);
    shop.recalculateStats(casterAlly, world, 0);
    shop.recalculateStats(enemy, world, 0);
    shop.recalculateStats(noAbyssal, world, 0);

    const amplified = applyDamage(enemy, { rawAmount: 100, type: 'magic', sourceEntityId: casterAlly.id }, world, casterAlly);
    const normalHit = applyDamage(noAbyssal, { rawAmount: 100, type: 'magic', sourceEntityId: casterAlly.id }, world, casterAlly);
    expect(amplified.finalDamage).toBeCloseTo(normalHit.finalDamage * 1.15, 1);
  });

  it(`${label('3027')}: Timeless adds stacking HP, Mana, and AP every 60s up to 10 stacks`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    champ.itemInventory!.slots[0] = { itemId: '3027', quantity: 1, stacks: 0, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    const apBefore = champ.stats!.abilityPower;
    const hpBefore = champ.health!.max;

    passive.step(world, 60, 60, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(champ.itemInventory!.slots[0]?.stacks).toBe(1);
    expect(champ.stats!.abilityPower).toBeCloseTo(apBefore + 4, 1);
    expect(champ.health!.max).toBe(hpBefore + 20);
  });

  it(`${label('1083')}: grants +3 HP on-hit, +1g per minion kill, and +350g payout at 100 minion kills`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const goldLog: number[] = [];
    const cb = makeCallbacks(goldLog);
    const champ = makeChamp(1, 'blue', 0, 0);
    const minion = makeMinion();
    world.add(champ);
    world.add(minion);
    champ.itemInventory!.slots[0] = { itemId: '1083', quantity: 1, questProgress: 99, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    champ.health!.current = 400;

    passive.onAutoAttackHit(champ, minion, world, 1, cb);
    expect(champ.health!.current).toBe(403);

    passive.onUnitKilled(champ, minion, [], world, 2, cb);
    expect(champ.itemInventory!.slots[0]?.questProgress).toBe(100);
    expect(goldLog).toContain(1);
    expect(goldLog).toContain(350);
  });

  it(`${label('3802')}: grants +10% CDR and restores 20% max mana over 3s upon leveling up`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    champ.itemInventory!.slots[0] = { itemId: '3802', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    expect(champ.stats!.cooldownReduction).toBeCloseTo(0.1, 2);

    champ.mana!.current = 100;
    passive.onLevelUp(champ);
    passive.step(world, 3.0, 3, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(champ.mana!.current).toBeGreaterThan(100 + champ.mana!.max * 0.18);
  });

  it(`${label('3052')}: stacks bonus Health (+5 per kill) on unit kills up to cap`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0);
    const minion = makeMinion();
    world.add(champ);
    world.add(minion);
    champ.itemInventory!.slots[0] = { itemId: '3052', quantity: 1, stacks: 0, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    const hp0 = champ.health!.max;

    passive.onUnitKilled(champ, minion, [], world, 1, makeCallbacks());
    shop.recalculateStats(champ, world, 1);
    expect(champ.itemInventory!.slots[0]?.stacks).toBe(1);
    expect(champ.health!.max).toBe(hp0 + 5);
  });

  it(`${label('3191')}: stacks +0.5 Armor and +0.5 AP per unit kill`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0);
    const minion = makeMinion();
    world.add(champ);
    world.add(minion);
    champ.itemInventory!.slots[0] = { itemId: '3191', quantity: 1, stacks: 0, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    const ar0 = champ.stats!.armor;
    const ap0 = champ.stats!.abilityPower;

    passive.onUnitKilled(champ, minion, [], world, 1, makeCallbacks());
    shop.recalculateStats(champ, world, 1);
    expect(champ.stats!.armor).toBeCloseTo(ar0 + 0.5, 1);
    expect(champ.stats!.abilityPower).toBeCloseTo(ap0 + 0.5, 1);
  });

  it(`${label('3090')}: amplifies Total AP by +25% and activates 2.5s Stasis`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    champ.itemInventory!.slots[0] = { itemId: '3090', quantity: 1, cooldownRemaining: 0, maxCooldown: 120 };
    shop.recalculateStats(champ, world, 0);
    const baseAp = ITEM_CATALOG_BY_ID['3090'].stats.abilityPower ?? 0;

    expect(champ.stats!.abilityPower).toBeCloseTo(baseAp * 1.25, 1);
    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 10, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(champ.stasisUntilSimSec).toBeCloseTo(12.5, 2);

    // Invulnerable during Stasis
    const hitDuringStasis = applyDamage(champ, { rawAmount: 500, type: 'true', sourceEntityId: 99 }, world, undefined, { currentSimSec: 11 });
    expect(hitDuringStasis.finalDamage).toBe(0);
  });

  it(`${label('2420')}: activates 2.5s Stasis once and transforms into Broken item 2421`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    champ.itemInventory!.slots[0] = { itemId: '2420', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);

    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 5, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(champ.stasisUntilSimSec).toBeCloseTo(7.5, 2);
    expect(champ.itemInventory!.slots[0]?.itemId).toBe('2421');
  });

  it(`${label('3285')}: grants +10% CDR and discharges Echo splash magic damage on spell hit at 100 charges`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0);
    const target = makeChamp(2, 'red', 2, 0);
    const nearbyEnemy = makeChamp(3, 'red', 4, 0);
    world.add(caster);
    world.add(target);
    world.add(nearbyEnemy);
    caster.itemInventory!.slots[0] = { itemId: '3285', quantity: 1, stacks: 100, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(caster, world, 0);
    shop.recalculateStats(target, world, 0);
    shop.recalculateStats(nearbyEnemy, world, 0);
    const targetHp0 = target.health!.current;
    const nearbyHp0 = nearbyEnemy.health!.current;

    expect(caster.stats!.cooldownReduction).toBeCloseTo(0.1, 2);
    passive.onSpellHit(caster, target, 100, world, 1, true, makeCallbacks());
    expect(target.health!.current).toBeLessThan(targetHp0);
    expect(nearbyEnemy.health!.current).toBeLessThan(nearbyHp0);
  });

  it(`${label('3907')}: accumulates charges on spell casts and grants bonus AP + decaying MS on Active`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0);
    const ally = makeChamp(2, 'blue', 2, 0);
    world.add(champ);
    world.add(ally);
    champ.itemInventory!.slots[0] = { itemId: '3907', quantity: 1, stacks: 0, cooldownRemaining: 0, maxCooldown: 60 };
    shop.recalculateStats(champ, world, 0);

    passive.onSpellCast(ally, 'Q', 50, world, 1);
    expect(champ.itemInventory!.slots[0]?.stacks).toBeGreaterThan(0);

    champ.itemInventory!.slots[0]!.stacks = 100;
    const apBefore = champ.stats!.abilityPower;
    const msBefore = champ.stats!.moveSpeed;
    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 2, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(champ.stats!.abilityPower).toBeGreaterThan(apBefore);
    expect(champ.stats!.moveSpeed).toBeGreaterThan(msBefore);
  });

  it(`${label('3145')}: deals Magic Bolt bonus magic damage on AA with 40s cooldown`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 2, 0);
    world.add(caster);
    world.add(enemy);
    caster.itemInventory!.slots[0] = { itemId: '3145', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(caster, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    passive.onAutoAttackHit(caster, enemy, world, 1, makeCallbacks());
    const dmg1 = enemyHp0 - enemy.health!.current;
    expect(dmg1).toBeGreaterThan(0);

    enemy.health!.current = enemyHp0;
    passive.onAutoAttackHit(caster, enemy, world, 2, makeCallbacks());
    expect(enemy.health!.current).toBe(enemyHp0);
  });

  it(`${label('3146')}: heals 15% damage dealt (Omnivamp) and casts Lightning Bolt magic dmg + 40% slow`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 5, 0);
    world.add(caster);
    world.add(enemy);
    caster.itemInventory!.slots[0] = { itemId: '3146', quantity: 1, cooldownRemaining: 0, maxCooldown: 40 };
    shop.recalculateStats(caster, world, 0);
    shop.recalculateStats(enemy, world, 0);
    caster.health!.current = 500;
    const enemyHp0 = enemy.health!.current;

    const cb = makeCallbacks();
    expect(active.useItemSlot({ entity: caster, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: cb, targetEntityId: enemy.id })).toBe(true);
    expect(enemy.health!.current).toBeLessThan(enemyHp0 - 150);
    expect(enemy.crowdControl?.slowPercent).toBeCloseTo(0.4, 2);

    applyDamage(enemy, { rawAmount: 100, type: 'magic', sourceEntityId: caster.id }, world, caster, { currentSimSec: 1 });
    expect(caster.health!.current).toBeGreaterThan(505);
  });

  it(`${label('3030')}: grants +10% CDR and fires Icy Cone damaging and slowing enemies by 65%`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 5, 0);
    world.add(caster);
    world.add(enemy);
    caster.itemInventory!.slots[0] = { itemId: '3030', quantity: 1, cooldownRemaining: 0, maxCooldown: 40 };
    shop.recalculateStats(caster, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    expect(caster.stats!.cooldownReduction).toBeCloseTo(0.1, 2);
    expect(active.useItemSlot({ entity: caster, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: makeCallbacks(), targetPos: enemy.position })).toBe(true);
    expect(enemy.health!.current).toBeLessThan(enemyHp0);
    expect(enemy.crowdControl?.slowPercent).toBeCloseTo(0.65, 2);
  });

  it(`${label('3152')}: dashes toward target location and blasts nearby enemies with Fire Bolts`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', -140, 0);
    const enemy = makeChamp(2, 'red', -134, 0);
    world.add(caster);
    world.add(enemy);
    caster.itemInventory!.slots[0] = { itemId: '3152', quantity: 1, cooldownRemaining: 0, maxCooldown: 40 };
    shop.recalculateStats(caster, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    expect(active.useItemSlot({ entity: caster, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: makeCallbacks(), targetPos: { x: -134, z: 0 } })).toBe(true);
    expect(caster.position!.x).toBeGreaterThan(-137);
    expect(enemy.health!.current).toBeLessThan(enemyHp0);
  });

  it('keeps Hextech GLP-800 [3030], Hextech Protobelt-01 [3152], and Hextech Gunblade [3146] cooldowns independent', () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', -140, 0);
    const enemy = makeChamp(2, 'red', -134, 0);
    world.add(caster);
    world.add(enemy);
    caster.itemInventory!.slots[0] = { itemId: '3030', quantity: 1, cooldownRemaining: 0, maxCooldown: 40 };
    caster.itemInventory!.slots[1] = { itemId: '3152', quantity: 1, cooldownRemaining: 0, maxCooldown: 40 };
    caster.itemInventory!.slots[2] = { itemId: '3146', quantity: 1, cooldownRemaining: 0, maxCooldown: 40 };
    shop.recalculateStats(caster, world, 0);

    expect(active.useItemSlot({ entity: caster, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: makeCallbacks(), targetPos: { x: -134, z: 0 } })).toBe(true);
    expect(caster.itemInventory!.slots[0]!.cooldownRemaining).toBe(40);
    expect(caster.itemInventory!.slots[1]!.cooldownRemaining).toBe(0);
    expect(caster.itemInventory!.slots[2]!.cooldownRemaining).toBe(0);

    expect(active.useItemSlot({ entity: caster, slotIndex: 1, world, map: HARVEST_VALLEY_MAP, currentSimSec: 2, shopManager: shop, callbacks: makeCallbacks(), targetPos: { x: -134, z: 0 } })).toBe(true);
    expect(caster.itemInventory!.slots[1]!.cooldownRemaining).toBe(40);
    expect(caster.itemInventory!.slots[2]!.cooldownRemaining).toBe(0);
  });

  it(`${label('3102')}: grants passive Spell Shield that blocks incoming ability damage and recharges`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', -170.63, -2.81);
    const enemy = makeChamp(2, 'red', 0, 0);
    world.add(champ);
    world.add(enemy);
    shop.buyItem(champ, '3102', world, HARVEST_VALLEY_MAP, 0);
    expect(champ.spellShield?.sourceItemId).toBe('3102');

    // Non-AA spell damage blocked completely
    const blocked = applyDamage(champ, { rawAmount: 250, type: 'magic', sourceEntityId: enemy.id, isAutoAttack: false }, world, enemy, { currentSimSec: 1 });
    expect(blocked.finalDamage).toBe(0);
    expect(champ.spellShield).toBeUndefined();

    // After 40s out of combat passive step restores Banshee shield
    champ.itemInventory!.lastDamagedTimeSimSec = 0;
    passive.step(world, 41, 42, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(champ.spellShield?.sourceItemId).toBe('3102');
  });

  it(`${label('3104')}: grants bonus AP per team-controlled Harvest Valley altar`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 0, 0);
    const altar: GameEntity = {
      id: 77,
      team: 'neutral',
      position: { x: -10, yVisual: 0, z: 0 },
      altarState: {
        altarId: 'west_altar',
        controllingTeam: 'blue',
        capProgress: 1,
        capturingTeam: null,
        lockRemaining: 0,
      },
    };
    world.add(champ);
    world.add(altar);

    champ.itemInventory!.slots[0] = { itemId: '3104', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    const baseAp = ITEM_CATALOG_BY_ID['3104'].stats.abilityPower ?? 0;
    expect(champ.stats!.abilityPower).toBe(baseAp + 15);

    // Controlling a second altar grants +10% total AD & AP in addition to Pillager's +15 AP per altar
    const eastAltar: GameEntity = {
      id: 78,
      team: 'neutral',
      position: { x: 10, yVisual: 0, z: 0 },
      altarState: {
        id: 'altar_east',
        state: 'LOCKED_POST_CAPTURE',
        controllingTeam: 'blue',
        capturingTeam: null,
        captureProgress: 1,
        lockoutRemainingSec: 90,
        radius: 10.54,
      },
    };
    world.add(eastAltar);
    const adBefore = champ.stats!.attackDamage;
    shop.recalculateStats(champ, world, 0);
    expect(champ.stats!.abilityPower).toBeCloseTo((baseAp + 30) * 1.1, 1);
    expect(champ.stats!.attackDamage).toBeCloseTo(adBefore * 1.1, 1);
  });

  it(`${label('3116')}: Rylai spells slow struck enemies by 20% for 1s`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(caster);
    world.add(enemy);
    caster.itemInventory!.slots[0] = { itemId: '3116', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(caster, world, 0);

    passive.onSpellHit(caster, enemy, 80, world, 1, true, makeCallbacks());
    expect(enemy.crowdControl?.type).toBe('slow');
    expect(enemy.crowdControl?.slowPercent).toBeCloseTo(0.2, 2);
  });

  it(`${label('3136')}: builds Madness stacks in champion combat granting up to +10% damage amp`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0);
    world.add(caster);
    caster.itemInventory!.slots[0] = { itemId: '3136', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };

    for (let t = 1; t <= 5; t++) {
      caster.itemInventory!.lastCombatTimeSimSec = t;
      passive.step(world, 1.0, t, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    }
    expect(caster.itemInventory!.hauntingMadnessStacks).toBe(5);
    expect(caster.stats!.madnessDamageAmp).toBeCloseTo(0.1, 2);
  });

  it(`${label('3151')}: Torment applies % max HP burn debuff on spell hits (ticks over 3s) alongside Madness`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(caster);
    world.add(enemy);
    caster.itemInventory!.slots[0] = { itemId: '3151', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(caster, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    passive.onSpellHit(caster, enemy, 100, world, 1, true, makeCallbacks());
    expect(enemy.activeDebuffs?.some((d) => d.id === 'liandrys_burn')).toBe(true);

    passive.step(world, 1.0, 2, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(enemy.health!.current).toBeLessThan(enemyHp0);
  });

  it(`${label('3165')}: grants +15 Flat Magic Pen and inflicts Grievous Wounds on spell hit`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(caster);
    world.add(enemy);
    caster.itemInventory!.slots[0] = { itemId: '3165', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(caster, world, 0);

    expect(caster.stats!.magicPenFlat).toBe(15);
    passive.onSpellHit(caster, enemy, 80, world, 1, true, makeCallbacks());
    expect(enemy.activeDebuffs?.some((d) => d.id === 'grievous_wounds')).toBe(true);
  });

  it(`${label('3170')}: grants unique +35% Tenacity`, () => {
    const shop = new ShopManager();
    const champ = makeChamp();
    champ.itemInventory!.slots[0] = { itemId: '3170', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ);
    expect(champ.stats!.tenacity).toBeCloseTo(0.35, 2);
  });

  it(`${label('3905')}: spawns 2 Twin Ghosts on Active that seek, reveal, and slow nearby enemy champions`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 6, 0);
    world.add(caster);
    world.add(enemy);
    caster.itemInventory!.slots[0] = { itemId: '3905', quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
    shop.recalculateStats(caster, world, 0);

    const cb = makeCallbacks();
    expect(active.useItemSlot({ entity: caster, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 10, shopManager: shop, callbacks: cb })).toBe(true);
    for (let i = 0; i < 6; i++) {
      active.step(world, 0.25, 10 + (i + 1) * 0.25, cb);
    }
    expect(enemy.crowdControl?.type).toBe('slow');
  });

  it('covers all 28 Tear, Stacking, Stasis & Mage item IDs explicitly', () => {
    expect(testedIds.size).toBe(TEAR_AND_MAGE_IDS.length);
  });
});
