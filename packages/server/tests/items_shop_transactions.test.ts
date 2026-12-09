import { describe, expect, it } from 'vitest';
import { ITEM_CATALOG_BY_ID } from '@zoonexus/content';
import {
  createGameWorld,
  createInitialItemInventory,
  GameEntity,
  MAGE_BASELINE_ARCHETYPE,
  HARVEST_VALLEY_MAP,
} from '@zoonexus/shared';
import { ShopManager } from '../src/items/shop_manager';
import { ItemActiveEngine } from '../src/items/active_engine';

const itemLabel = (id: string) => `[${id}] ${ITEM_CATALOG_BY_ID[id]?.name ?? id}`;

function createChamp(opts?: {
  team?: 'blue' | 'red';
  level?: number;
  gold?: number;
  x?: number;
  z?: number;
  isDead?: boolean;
}): GameEntity {
  const team = opts?.team ?? 'blue';
  const defaultSpawn = team === 'blue' ? { x: -170.63, z: -2.81 } : { x: 170.22, z: -0.8 };
  return {
    id: 1,
    team,
    champion: { championId: 'kikicha', archetypeId: 'mage' },
    position: { x: opts?.x ?? defaultSpawn.x, yVisual: 0, z: opts?.z ?? defaultSpawn.z },
    health: { current: 550, max: 550 },
    mana: { current: 400, max: 400 },
    progression: { level: opts?.level ?? 1, currentXP: 0, targetXP: 280, totalXP: 0 },
    wallet: { currentGold: opts?.gold ?? 10000, totalGoldEarned: opts?.gold ?? 10000, passiveGoldDebt: 0 },
    deathState: opts?.isDead ? { isDead: true, respawnTimer: 15, deathPosition: { x: 0, z: 0 } } : undefined,
    itemInventory: createInitialItemInventory(),
  };
}

describe('Server ShopManager Transactions, Upgrades, Undo & Restrictions', () => {
  it('allows transactions only on allied fountain or while dead', () => {
    const shop = new ShopManager();
    const blueFountain = createChamp({ team: 'blue' });
    const blueLane = createChamp({ team: 'blue', x: 0, z: 0 });
    const blueEnemyFountain = createChamp({ team: 'blue', x: 170.22, z: -0.8 });
    const blueDeadInLane = createChamp({ team: 'blue', x: 0, z: 0, isDead: true });

    expect(shop.isEligibleToTransact(blueFountain, HARVEST_VALLEY_MAP)).toBe(true);
    expect(shop.isEligibleToTransact(blueLane, HARVEST_VALLEY_MAP)).toBe(false);
    expect(shop.isEligibleToTransact(blueEnemyFountain, HARVEST_VALLEY_MAP)).toBe(false);
    expect(shop.isEligibleToTransact(blueDeadInLane, HARVEST_VALLEY_MAP)).toBe(true);

    const denyResult = shop.buyItem(blueLane, '1036', undefined, HARVEST_VALLEY_MAP, 0);
    expect(denyResult.ok).toBe(false);
    const deadResult = shop.buyItem(blueDeadInLane, '1036', undefined, HARVEST_VALLEY_MAP, 0);
    expect(deadResult.ok).toBe(true);
  });

  it(`discounts owned components, upgrades inside full 6-slot inventory, and rejects unpurchasable items`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const champ = createChamp({ level: 10, gold: 8000 });
    world.add(champ);
    shop.recalculateStats(champ, world, 0);
    const adBefore = champ.stats!.attackDamage;

    // Buy component recipe pieces + 4 filler items to fill all 6 slots
    expect(shop.buyItem(champ, '1036', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    expect(shop.buyItem(champ, '1028', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    for (let i = 0; i < 4; i++) {
      expect(shop.buyItem(champ, '1052', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    }

    const goldBeforeUpgrade = champ.wallet!.currentGold;
    const expectedDiscount =
      ITEM_CATALOG_BY_ID['1036'].gold.total + ITEM_CATALOG_BY_ID['1028'].gold.total;
    const expectedCost = ITEM_CATALOG_BY_ID['3071'].gold.total - expectedDiscount;

    const upgradeRes = shop.buyItem(champ, '3071', world, HARVEST_VALLEY_MAP, 2);
    expect(upgradeRes.ok).toBe(true);
    expect(champ.wallet!.currentGold).toBe(goldBeforeUpgrade - expectedCost);
    expect(champ.itemInventory!.slots[0]?.itemId).toBe('3071');
    expect(champ.itemInventory!.slots[1]).toBeNull();
    expect(champ.stats!.attackDamage).toBeGreaterThan(adBefore);

    // Broken Stopwatch (2421) cannot be directly bought
    expect(shop.buyItem(champ, '2421', world, HARVEST_VALLEY_MAP, 2).ok).toBe(false);
  });

  it('enforces limitGroup uniqueness (boots, tear, healing_potion, jungle_or_gold_income) and stacks consumables', () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const champ = createChamp({ gold: 20000 });
    world.add(champ);

    // Boots limit
    expect(shop.buyItem(champ, '1001', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    expect(shop.buyItem(champ, '3006', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true); // Upgrade OK (consumes 1001)
    expect(shop.buyItem(champ, '3020', world, HARVEST_VALLEY_MAP, 1).ok).toBe(false); // Second finished boot blocked

    // Tear limit + stack preservation
    expect(shop.buyItem(champ, '3070', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    const tearSlot = champ.itemInventory!.slots.find((s) => s?.itemId === '3070')!;
    tearSlot.stacks = 240;
    expect(shop.buyItem(champ, '3003', world, HARVEST_VALLEY_MAP, 2).ok).toBe(true);
    const upgradedTearSlot = champ.itemInventory!.slots.find((s) => s?.itemId === '3003')!;
    expect(upgradedTearSlot.stacks).toBe(240);
    expect(shop.buyItem(champ, '3004', world, HARVEST_VALLEY_MAP, 2).ok).toBe(false);

    // Jungle / Support limit + quest progress preservation
    expect(shop.buyItem(champ, '3304', world, HARVEST_VALLEY_MAP, 2).ok).toBe(true);
    const supSlot = champ.itemInventory!.slots.find((s) => s?.itemId === '3304')!;
    supSlot.questProgress = 320;
    expect(shop.buyItem(champ, '3305', world, HARVEST_VALLEY_MAP, 3).ok).toBe(true);
    const upgradedSupSlot = champ.itemInventory!.slots.find((s) => s?.itemId === '3305')!;
    expect(upgradedSupSlot.questProgress).toBe(320);
    expect(shop.buyItem(champ, '1039', world, HARVEST_VALLEY_MAP, 3).ok).toBe(false);

    // Potion stacking up to 5 and conflict check
    for (let i = 0; i < 5; i++) {
      expect(shop.buyItem(champ, '2003', world, HARVEST_VALLEY_MAP, 3).ok).toBe(true);
    }
    expect(shop.buyItem(champ, '2003', world, HARVEST_VALLEY_MAP, 3).ok).toBe(false);
    expect(shop.buyItem(champ, '2031', world, HARVEST_VALLEY_MAP, 3).ok).toBe(false);
  });

  it(`gates elixirs (${itemLabel('2138')}, ${itemLabel('2139')}, ${itemLabel('2140')}) to level >= 9, stores in open slots, and auto-consumes only when all 6 slots are occupied`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const lowLevel = createChamp({ level: 8, gold: 2000 });
    const highLevel = createChamp({ level: 9, gold: 10000 });
    world.add(lowLevel);
    world.add(highLevel);

    expect(shop.buyItem(lowLevel, '2139', world, HARVEST_VALLEY_MAP, 10).ok).toBe(false);

    // With open slots, Elixir goes into an inventory slot instead of auto-consuming
    const apBefore = highLevel.stats?.abilityPower ?? 0;
    expect(shop.buyItem(highLevel, '2139', world, HARVEST_VALLEY_MAP, 10).ok).toBe(true);
    expect(highLevel.itemInventory!.slots[0]?.itemId).toBe('2139');
    expect(highLevel.itemInventory!.activeElixir).toBeNull();
    expect(highLevel.stats!.abilityPower).toBe(apBefore);

    // Manual activation consumes it and grants the buff
    expect(
      active.useItemSlot({
        entity: highLevel,
        slotIndex: 0,
        world,
        map: HARVEST_VALLEY_MAP,
        currentSimSec: 10,
        shopManager: shop,
        callbacks: {},
      })
    ).toBe(true);
    expect(highLevel.itemInventory!.slots[0]).toBeNull();
    expect(highLevel.itemInventory!.activeElixir?.itemId).toBe('2139');
    expect(highLevel.itemInventory!.activeElixir?.expiresAtSimSec).toBe(190);
    expect(highLevel.stats!.abilityPower).toBe(apBefore + 50);

    // Fill all 6 inventory slots -> next Elixir purchase auto-consumes immediately
    highLevel.itemInventory!.activeElixir = null;
    shop.recalculateStats(highLevel, world, 15);
    for (let i = 0; i < 6; i++) {
      highLevel.itemInventory!.slots[i] = {
        itemId: '1001',
        quantity: 1,
        cooldownRemaining: 0,
        maxCooldown: 0,
      };
    }
    expect(shop.buyItem(highLevel, '2139', world, HARVEST_VALLEY_MAP, 15).ok).toBe(true);
    expect(highLevel.itemInventory!.activeElixir?.itemId).toBe('2139');
    expect(highLevel.itemInventory!.activeElixir?.expiresAtSimSec).toBe(195);
    expect(highLevel.stats!.abilityPower).toBe(apBefore + 50);

    // Replacing elixir when slots are full swaps activeElixir cleanly
    expect(shop.buyItem(highLevel, '2138', world, HARVEST_VALLEY_MAP, 20).ok).toBe(true);
    expect(highLevel.itemInventory!.activeElixir?.itemId).toBe('2138');
    expect(highLevel.stats!.tenacity).toBeCloseTo(0.25, 2);
  });

  it('sells items accurately, decrements stacked items, clears item state, and supports undo/swap/recharge', () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const champ = createChamp({ level: 10, gold: 6000 });
    world.add(champ);

    // Buy Spell Shield item (3102), 2 potions (2003), Refillable (2031)
    expect(shop.buyItem(champ, '3102', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    expect(champ.spellShield?.sourceItemId).toBe('3102');
    expect(shop.buyItem(champ, '2003', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    expect(shop.buyItem(champ, '2003', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);

    // Sell one stacked potion -> qty decrements 2 -> 1
    const goldBeforeSell = champ.wallet!.currentGold;
    const sellPot = shop.sellItem(champ, 1, world, HARVEST_VALLEY_MAP, 2);
    expect(sellPot.ok).toBe(true);
    expect(champ.itemInventory!.slots[1]?.quantity).toBe(1);
    expect(champ.wallet!.currentGold).toBe(goldBeforeSell + ITEM_CATALOG_BY_ID['2003'].gold.sell);

    // Undo restores qty 2 & exact gold
    expect(shop.undoLastTransaction(champ, world, HARVEST_VALLEY_MAP, 3).ok).toBe(true);
    expect(champ.itemInventory!.slots[1]?.quantity).toBe(2);
    expect(champ.wallet!.currentGold).toBe(goldBeforeSell);

    // Sell slot 0 clears 3102 spell shield; swapSlots moves slots; recharge restores charges
    expect(shop.sellItem(champ, 0, world, HARVEST_VALLEY_MAP, 4).ok).toBe(true);
    expect(champ.spellShield).toBeUndefined();
    expect(shop.swapSlots(champ, 1, 4)).toBe(true);
    expect(champ.itemInventory!.slots[4]?.itemId).toBe('2003');
    expect(shop.swapSlots(champ, -1, 0)).toBe(false);

    // clearUndoHistory invalidates undo (simulating leaving fountain alive / entering combat)
    expect(champ.itemInventory!.undoStack.length).toBeGreaterThan(0);
    shop.clearUndoHistory(champ);
    expect(shop.undoLastTransaction(champ, world, HARVEST_VALLEY_MAP, 5).ok).toBe(false);

    // Clear healing_potion slot first (qty 2), then buy Corrupting Potion & test fountain recharge
    expect(shop.sellItem(champ, 4, world, HARVEST_VALLEY_MAP, 5.5).ok).toBe(true);
    expect(shop.sellItem(champ, 4, world, HARVEST_VALLEY_MAP, 5.6).ok).toBe(true);
    expect(shop.buyItem(champ, '2033', world, HARVEST_VALLEY_MAP, 6).ok).toBe(true);
    const corruptSlot = champ.itemInventory!.slots.find((s) => s?.itemId === '2033')!;
    corruptSlot.charges = 0;
    shop.rechargeFountainItems(champ);
    expect(corruptSlot.charges).toBe(3);
  });
});
