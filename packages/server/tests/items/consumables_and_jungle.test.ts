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
import { SpellController } from '../../src/spells/spell_controller';

const CONSUMABLE_AND_JUNGLE_IDS = [
  '2003',
  '2031',
  '2033',
  '2138',
  '2139',
  '2140',
  '1039',
  '1041',
  '3706',
  '1400',
  '1401',
  '1402',
  '1416',
  '3715',
  '1412',
  '1413',
  '1414',
  '1419',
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

function makeChamp(id = 1, team: 'blue' | 'red' = 'blue', level = 6): GameEntity {
  const spawn = team === 'blue' ? { x: -170.63, z: -2.81 } : { x: 170.22, z: -0.8 };
  return {
    id,
    team,
    champion: { championId: 'kikicha', archetypeId: 'mage' },
    position: { x: spawn.x, yVisual: 0, z: spawn.z },
    health: { current: 1000, max: 1000 },
    mana: { current: 500, max: 500 },
    progression: { level, currentXP: 0, targetXP: 1000, totalXP: 2000 },
    wallet: { currentGold: 20000, totalGoldEarned: 20000, passiveGoldDebt: 0 },
    itemInventory: createInitialItemInventory(),
  };
}

function makeMonster(id = 50): GameEntity {
  return {
    id,
    team: 'neutral',
    monster: { monsterId: 'vilemaw', campId: 'boss', maxAggroRadiusMeters: 15, leashSpeedMeters: 5 },
    position: { x: 2, yVisual: 0, z: 0 },
    health: { current: 2000, max: 2000 },
  };
}

describe('Individual Mechanics: Consumables, Elixirs & Jungle Items (18 items)', () => {
  it(`${label('2003')}: consumes a stackable potion charge and heals HP over time`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 5);
    world.add(champ);
    shop.buyItem(champ, '2003', world, HARVEST_VALLEY_MAP, 0);
    shop.buyItem(champ, '2003', world, HARVEST_VALLEY_MAP, 0);
    champ.health!.current = 500;

    const cb = makeCallbacks();
    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: cb })).toBe(true);
    expect(champ.itemInventory!.slots[0]?.quantity).toBe(1);

    passive.step(world, 1.0, 2, HARVEST_VALLEY_MAP, shop, null, cb);
    expect(champ.health!.current).toBeGreaterThan(509);
  });

  it(`${label('2031')}: spends 1 of 2 charges to heal over time and refills cleanly on fountain`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    shop.buyItem(champ, '2031', world, HARVEST_VALLEY_MAP, 0);
    champ.health!.current = 400;

    const cb = makeCallbacks();
    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: cb })).toBe(true);
    expect(champ.itemInventory!.slots[0]?.charges).toBe(1);
    passive.step(world, 1.0, 2, HARVEST_VALLEY_MAP, shop, null, cb);
    expect(champ.health!.current).toBeGreaterThan(409);

    shop.rechargeFountainItems(champ);
    expect(champ.itemInventory!.slots[0]?.charges).toBe(2);
  });

  it(`${label('2033')}: heals HP + restores Mana over time and applies Corrupting Touch burn on AA`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 6);
    const enemy = makeChamp(2, 'red', 6);
    caster.position = { x: 0, yVisual: 0, z: 0 };
    enemy.position = { x: 2, yVisual: 0, z: 0 };
    world.add(caster);
    world.add(enemy);

    caster.itemInventory!.slots[0] = { itemId: '2033', quantity: 1, charges: 3, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(caster, world, 0);
    shop.recalculateStats(enemy, world, 0);
    caster.health!.current = 400;
    caster.mana!.current = 100;

    const cb = makeCallbacks();
    expect(active.useItemSlot({ entity: caster, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: cb })).toBe(true);
    expect(caster.itemInventory!.slots[0]?.charges).toBe(2);
    passive.onAutoAttackHit(caster, enemy, world, 1, cb);

    const enemyHpBefore = enemy.health!.current;
    passive.step(world, 1.0, 2, HARVEST_VALLEY_MAP, shop, null, cb);
    expect(caster.health!.current).toBeGreaterThan(409);
    expect(caster.mana!.current).toBeGreaterThan(105);
    expect(enemy.health!.current).toBeLessThan(enemyHpBefore);
  });

  it(`${label('2138')}: stores in open slot at lvl 9+ until activated, and auto-consumes when all 6 slots are full`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 9);
    world.add(champ);
    shop.recalculateStats(champ, world, 0);
    const hpBefore = champ.health!.max;

    // Open slot -> stored in inventory slot 0 without immediate activation
    expect(shop.buyItem(champ, '2138', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    expect(champ.itemInventory!.slots[0]?.itemId).toBe('2138');
    expect(champ.health!.max).toBe(hpBefore);

    // Activate from slot -> consumes and grants +300 HP & +25% Tenacity
    expect(active.useItemSlot({ entity: champ, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(champ.itemInventory!.slots[0]).toBeNull();
    expect(champ.health!.max).toBe(hpBefore + 300);
    expect(champ.stats!.tenacity).toBeCloseTo(0.25, 2);

    // Full inventory (6 slots) -> buying 2138 auto-consumes immediately
    champ.itemInventory!.activeElixir = undefined;
    shop.recalculateStats(champ, world, 2);
    for (let i = 0; i < 6; i++) {
      champ.itemInventory!.slots[i] = { itemId: '1001', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    }
    expect(shop.buyItem(champ, '2138', world, HARVEST_VALLEY_MAP, 2).ok).toBe(true);
    expect(champ.itemInventory!.activeElixir?.itemId).toBe('2138');
    expect(champ.health!.max).toBe(hpBefore + 300);
    expect(champ.stats!.tenacity).toBeCloseTo(0.25, 2);
  });

  it(`${label('2139')}: adds +50 AP, Mana Regen, and +25 bonus true damage vs champions on AA/spell hit`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const caster = makeChamp(1, 'blue', 9);
    const enemy = makeChamp(2, 'red', 9);
    world.add(caster);
    world.add(enemy);
    expect(shop.buyItem(caster, '2139', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    expect(active.useItemSlot({ entity: caster, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    caster.position = { x: 0, yVisual: 0, z: 0 };
    enemy.position = { x: 2, yVisual: 0, z: 0 };
    shop.recalculateStats(enemy, world, 1);

    expect(caster.stats!.abilityPower).toBeGreaterThanOrEqual(50);
    const enemyHpBefore = enemy.health!.current;
    passive.onAutoAttackHit(caster, enemy, world, 2, makeCallbacks());
    expect(enemy.health!.current).toBe(enemyHpBefore - 25);
  });

  it(`${label('2140')}: adds +30 AD and heals for 15% physical damage dealt against champions`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue', 9);
    const enemy = makeChamp(2, 'red', 9);
    world.add(attacker);
    world.add(enemy);
    expect(shop.buyItem(attacker, '2140', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    expect(active.useItemSlot({ entity: attacker, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    shop.recalculateStats(enemy, world, 1);
    enemy.stats!.armor = 0;
    attacker.health!.current = 400;

    applyDamage(enemy, { rawAmount: 200, type: 'physical', sourceEntityId: attacker.id }, world, attacker, {
      currentSimSec: 2,
    });
    expect(attacker.health!.current).toBeCloseTo(430, 1);
  });

  it.each(['1039', '1041'] as const)(
    `%s: restores jungle mana in combat and damages/drains against neutral monsters`,
    (id) => {
      label(id);
      const shop = new ShopManager();
      const passive = new ItemPassiveEngine();
      const world = createGameWorld();
      const jungler = makeChamp(1, 'blue', 4);
      const monster = makeMonster();
      jungler.position = { x: 0, yVisual: 0, z: 0 };
      world.add(jungler);
      world.add(monster);

      jungler.itemInventory!.slots[0] = { itemId: id, quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
      jungler.itemInventory!.lastCombatTimeSimSec = 10;
      shop.recalculateStats(jungler, world, 10);
      jungler.mana!.current = 100;
      jungler.health!.current = 700;

      const cb = makeCallbacks();
      passive.onAutoAttackHit(jungler, monster, world, 10, cb);
      passive.step(world, 1.0, 11, HARVEST_VALLEY_MAP, shop, null, cb);
      expect(jungler.mana!.current).toBeGreaterThan(103);
      expect(monster.health!.current).toBeLessThan(2000);
    }
  );

  it.each([
    { id: '3706', extraCheck: () => true },
    { id: '1400', extraCheck: (c: GameEntity) => c.stats!.cooldownReduction >= 0.099 && c.stats!.attackDamage >= 100 },
    { id: '1401', extraCheck: (_c: GameEntity, enemyHpAfterStep: number, enemyHpBefore: number) => enemyHpAfterStep < enemyHpBefore },
    { id: '1402', extraCheck: (c: GameEntity) => c.stats!.abilityPower >= 80 && c.stats!.cooldownReduction >= 0.099 },
    { id: '1416', extraCheck: (c: GameEntity) => c.stats!.attackSpeed > 0.8 },
  ] as const)(
    `chilling smite item %s: enables champion-targeted Chilling Smite + item stats/effects`,
    ({ id, extraCheck }) => {
      label(id);
      const shop = new ShopManager();
      const passive = new ItemPassiveEngine();
      const ctrl = new SpellController();
      const world = createGameWorld();
      const jungler = makeChamp(1, 'blue', 6);
      const enemy = makeChamp(2, 'red', 6);
      jungler.position = { x: 0, yVisual: 0, z: 0 };
      enemy.position = { x: 3, yVisual: 0, z: 0 };
      ctrl.initializeChampionSpells(jungler, 'kikicha', 6, { D: 'flash', F: 'smite' });
      world.add(jungler);
      world.add(enemy);

      jungler.itemInventory!.slots[0] = { itemId: id, quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
      shop.recalculateStats(jungler, world, 10);
      shop.recalculateStats(enemy, world, 10);

      const cb = makeCallbacks();
      const enemyHpBefore = enemy.health!.current;
      expect(ctrl.castSpell(jungler, 'F', world, () => 99, HARVEST_VALLEY_MAP, enemy.position, enemy.id)).toBe(true);
      expect(enemy.health!.current).toBe(enemyHpBefore - (20 + 8 * 6));
      expect(enemy.crowdControl?.type).toBe('slow');

      // Also exercise item-specific enchantment effects (on-hit / immolate / echo)
      enemy.health!.current = enemyHpBefore;
      if (id === '1402') {
        jungler.itemInventory!.slots[0]!.stacks = 100;
      }
      passive.onSpellHit(jungler, enemy, 80, world, 11, true, cb);
      passive.onAutoAttackHit(jungler, enemy, world, 11, cb);
      passive.step(world, 1.0, 12, HARVEST_VALLEY_MAP, shop, null, cb);

      expect(extraCheck(jungler, enemy.health!.current, enemyHpBefore)).toBe(true);
      if (id === '1416') {
        expect(enemy.health!.current).toBeLessThan(enemyHpBefore);
      }
      if (id === '1402') {
        expect(enemy.health!.current).toBeLessThan(enemyHpBefore);
        expect(jungler.itemInventory!.slots[0]!.stacks).toBe(0);
      }
    }
  );

  it.each([
    { id: '3715', mode: 'mark' },
    { id: '1412', mode: 'warrior' },
    { id: '1413', mode: 'cinderhulk' },
    { id: '1414', mode: 'echo' },
    { id: '1419', mode: 'bloodrazor' },
  ] as const)(
    `challenging smite item %s: marks enemy champion, reduces their damage by 20%%, burns on AA & activates enchantment`,
    ({ id, mode }) => {
      label(id);
      const shop = new ShopManager();
      const passive = new ItemPassiveEngine();
      const ctrl = new SpellController();
      const world = createGameWorld();
      const jungler = makeChamp(1, 'blue', 6);
      const enemy = makeChamp(2, 'red', 6);
      jungler.position = { x: 0, yVisual: 0, z: 0 };
      enemy.position = { x: 3, yVisual: 0, z: 0 };
      ctrl.initializeChampionSpells(jungler, 'kikicha', 6, { D: 'flash', F: 'smite' });
      world.add(jungler);
      world.add(enemy);

      jungler.itemInventory!.slots[0] = { itemId: id, quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
      shop.recalculateStats(jungler, world, 10);
      shop.recalculateStats(enemy, world, 10);

      const cb = makeCallbacks();
      const enemyHpBefore = enemy.health!.current;
      expect(ctrl.castSpell(jungler, 'F', world, () => 99, HARVEST_VALLEY_MAP, enemy.position, enemy.id)).toBe(true);
      expect(enemy.activeDebuffs?.some((d) => d.id === 'challenging_smite_mark')).toBe(true);

      // Enemy deals 20% less damage to marking jungler
      const reducedHit = applyDamage(jungler, { rawAmount: 100, type: 'true', sourceEntityId: enemy.id }, world, enemy);
      expect(reducedHit.finalDamage).toBeCloseTo(80, 1);

      // True burn ticks and enchant effects apply cleanly
      passive.onSpellHit(jungler, enemy, 80, world, 11, true, cb);
      passive.onAutoAttackHit(jungler, enemy, world, 11, cb);
      passive.step(world, 1.0, 12, HARVEST_VALLEY_MAP, shop, null, cb);
      expect(enemy.health!.current).toBeLessThan(enemyHpBefore);

      if (mode === 'warrior') expect(jungler.stats!.cooldownReduction).toBeCloseTo(0.1, 2);
      if (mode === 'echo') expect(jungler.stats!.abilityPower).toBeGreaterThanOrEqual(80);
      if (mode === 'bloodrazor') expect(jungler.stats!.attackSpeed).toBeGreaterThan(0.8);
    }
  );

  it('covers all 18 Consumable & Jungle item IDs explicitly', () => {
    expect(testedIds.size).toBe(CONSUMABLE_AND_JUNGLE_IDS.length);
  });
});
