import { describe, expect, it } from 'vitest';
import {
  ITEM_CATALOG_BY_ID,
  ITEM_MECHANICS_BY_ID,
  PASSIVE_ACTIVE_ITEM_IDS,
} from '@zoonexus/content';
import {
  applyDamage,
  applyHealing,
  createGameWorld,
  createInitialItemInventory,
  GameEntity,
  HARVEST_VALLEY_MAP,
} from '@zoonexus/shared';
import { ItemActiveEngine } from '../../src/items/active_engine';
import { ItemPassiveCallbacks, ItemPassiveEngine } from '../../src/items/passive_engine';
import { ShopManager } from '../../src/items/shop_manager';

const TANK_AND_SUPPORT_IDS = [
  '3751',
  '3068',
  '3065',
  '3076',
  '3075',
  '3082',
  '3143',
  '3110',
  '3083',
  '3211',
  '3194',
  '3190',
  '3193',
  '3742',
  '3800',
  '2053',
  '3174',
  '3504',
  '3107',
  '3222',
  '3050',
  '3109',
  '3304',
  '3305',
  '3306',
  '3307',
  '3308',
  '3309',
  '3310',
  '3311',
  '3312',
] as const;

const testedIds = new Set<string>();
const label = (id: string) => {
  testedIds.add(id);
  return `[${id}] ${ITEM_CATALOG_BY_ID[id]?.name ?? id}`;
};

function makeCallbacks(goldLog: Array<{ entityId: number; amount: number }> = []): ItemPassiveCallbacks {
  return {
    grantGold: (ent, amount) => {
      if (ent.wallet) ent.wallet.currentGold += amount;
      goldLog.push({ entityId: ent.id, amount });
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
    health: { current: 1500, max: 1500 },
    mana: { current: 600, max: 600 },
    progression: { level, currentXP: 0, targetXP: 1000, totalXP: 4000 },
    wallet: { currentGold: 20000, totalGoldEarned: 20000, passiveGoldDebt: 0 },
    itemInventory: createInitialItemInventory(),
  };
}

function makeMinion(id = 80, team: 'blue' | 'red' = 'red', x = 2, z = 0, hp = 300): GameEntity {
  return {
    id,
    team,
    minion: { type: 'melee', lane: 'top', pathIndex: 1 },
    position: { x, yVisual: 0, z },
    health: { current: hp, max: 400 },
  };
}

describe('Individual Mechanics: Tank, Aura, Support & Quest Items (31 items)', () => {
  it.each(['3751', '3068'] as const)(
    `%s: Immolate aura burns nearby enemy champions and minions every second`,
    (id) => {
      label(id);
      const shop = new ShopManager();
      const passive = new ItemPassiveEngine();
      const world = createGameWorld();
      const tank = makeChamp(1, 'blue', 0, 0);
      const enemy = makeChamp(2, 'red', 3, 0);
      const minion = makeMinion(81, 'red', 3, 1);
      world.add(tank);
      world.add(enemy);
      world.add(minion);
      tank.itemInventory!.slots[0] = { itemId: id, quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
      shop.recalculateStats(tank, world, 0);
      shop.recalculateStats(enemy, world, 0);
      const enemyHp0 = enemy.health!.current;

      passive.step(world, 1.0, 1, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
      expect(enemy.health!.current).toBeLessThan(enemyHp0);
      expect(minion.health!.current).toBeLessThan(300);
      expect(tank.itemInventory!.immolateBurningUntilSimSec).toBeGreaterThan(1);

      // Moving enemies out of range clears active burning on the next tick
      enemy.position!.x = 50;
      minion.position!.x = 50;
      passive.step(world, 1.5, 2.5, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
      expect(tank.itemInventory!.immolateBurningUntilSimSec).toBeLessThan(2.5);
    }
  );

  it(`${label('3065')}: increases all healing and regeneration received by 30%`, () => {
    const shop = new ShopManager();
    const champ = makeChamp();
    champ.itemInventory!.slots[0] = { itemId: '3065', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ);
    champ.health!.current = 500;

    const healed = applyHealing(champ, 100, { isAffectedByHealPower: true });
    expect(healed).toBeCloseTo(130, 1);
    expect(champ.health!.current).toBeCloseTo(630, 1);
  });

  it(`${label('3076')}: reflects magic damage to basic attackers and inflicts Grievous Wounds`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const defender = makeChamp(1, 'blue', 0, 0);
    const attacker = makeChamp(2, 'red', 2, 0);
    world.add(defender);
    world.add(attacker);
    defender.itemInventory!.slots[0] = { itemId: '3076', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(defender, world, 0);
    shop.recalculateStats(attacker, world, 0);
    const attackerHp0 = attacker.health!.current;

    passive.onDamageReceivedPost(defender, attacker, 'physical', true, 100, world, 1, makeCallbacks());
    expect(attacker.health!.current).toBeLessThan(attackerHp0);
    expect(attacker.activeDebuffs?.some((d) => d.id === 'grievous_wounds')).toBe(true);
  });

  it(`${label('3075')}: reflects Armor-scaling magic damage, applies Grievous Wounds, and Cold Steel -15% AS`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const defender = makeChamp(1, 'blue', 0, 0);
    const attacker = makeChamp(2, 'red', 2, 0);
    world.add(defender);
    world.add(attacker);
    defender.itemInventory!.slots[0] = { itemId: '3075', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(defender, world, 0);
    shop.recalculateStats(attacker, world, 0);
    const baseAs = attacker.stats!.attackSpeed;
    const attackerHp0 = attacker.health!.current;

    passive.onDamageReceivedPost(defender, attacker, 'physical', true, 100, world, 1, makeCallbacks());
    shop.recalculateStats(attacker, world, 1);
    expect(attacker.health!.current).toBeLessThan(attackerHp0 - 15);
    expect(attacker.activeDebuffs?.some((d) => d.id === 'grievous_wounds')).toBe(true);
    expect(attacker.stats!.attackSpeed).toBeLessThan(baseAs);
  });

  it(`${label('3082')}: Cold Steel reduces attacker Attack Speed by 15% on basic attack`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const defender = makeChamp(1, 'blue', 0, 0);
    const attacker = makeChamp(2, 'red', 2, 0);
    world.add(defender);
    world.add(attacker);
    defender.itemInventory!.slots[0] = { itemId: '3082', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(defender, world, 0);
    shop.recalculateStats(attacker, world, 0);
    const baseAs = attacker.stats!.attackSpeed;

    passive.onDamageReceivedPost(defender, attacker, 'physical', true, 80, world, 1, makeCallbacks());
    shop.recalculateStats(attacker, world, 1);
    expect(attacker.stats!.attackSpeed).toBeCloseTo(baseAs * 0.85, 2);
  });

  it(`${label('3143')}: reduces incoming Crit Damage by 20%, applies Cold Steel, and slows AoE by 55% on Active`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const tank = makeChamp(1, 'blue', 0, 0);
    const bare = makeChamp(3, 'blue', 50, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(tank);
    world.add(bare);
    world.add(enemy);
    tank.itemInventory!.slots[0] = { itemId: '3143', quantity: 1, cooldownRemaining: 0, maxCooldown: 60 };
    shop.recalculateStats(tank, world, 0);
    shop.recalculateStats(enemy, world, 0);
    bare.stats = { ...tank.stats!, critDamageReduction: 0 };

    const bareCrit = applyDamage(bare, { rawAmount: 200, type: 'physical', sourceEntityId: enemy.id, isAutoAttack: true, isCritical: true }, world, enemy);
    const tankCrit = applyDamage(tank, { rawAmount: 200, type: 'physical', sourceEntityId: enemy.id, isAutoAttack: true, isCritical: true }, world, enemy);
    expect(tankCrit.finalDamage).toBeCloseTo(bareCrit.finalDamage * 0.8, 1);

    expect(active.useItemSlot({ entity: tank, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 5, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(enemy.crowdControl?.slowPercent).toBeCloseTo(0.55, 2);
  });

  it(`${label('3110')}: Frozen Heart Aura reduces nearby enemy Attack Speed by 15%`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const tank = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 4, 0);
    world.add(tank);
    world.add(enemy);
    tank.itemInventory!.slots[0] = { itemId: '3110', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(tank, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const baseAs = enemy.stats!.attackSpeed;

    passive.step(world, 0.25, 1, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    shop.recalculateStats(enemy, world, 1);
    expect(enemy.stats!.attackSpeed).toBeCloseTo(baseAs * 0.85, 2);
  });

  it(`${label('3083')}: grants +10% CDR and Warmog's Heart rapid OOC HP regeneration when max HP threshold met`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const tank = makeChamp(1, 'blue', 0, 0, 12);
    world.add(tank);
    tank.itemInventory!.slots[0] = { itemId: '3083', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(tank, world, 0);
    expect(tank.stats!.cooldownReduction).toBeCloseTo(0.1, 2);
    expect(tank.health!.max).toBeGreaterThanOrEqual(2000);

    tank.health!.current = 800;
    tank.itemInventory!.lastDamagedTimeSimSec = 0;
    passive.step(world, 1.0, 10, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(tank.health!.current).toBeGreaterThan(800 + tank.health!.max * 0.04);
  });

  it(`${label('3211')}: grants +150% base HP regeneration burst for 10s after taking champion damage`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const holder = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(holder);
    world.add(enemy);
    holder.itemInventory!.slots[0] = { itemId: '3211', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(holder, world, 0);
    holder.health!.current = 500;

    const cb = makeCallbacks();
    passive.onDamageReceivedPost(holder, enemy, 'magic', false, 100, world, 1, cb);
    expect(holder.buffs?.some((b) => b.id === 'item_spectres_cowl_hot')).toBe(true);
    passive.step(world, 2.0, 3, HARVEST_VALLEY_MAP, shop, null, cb);
    expect(holder.health!.current).toBeGreaterThan(501);
  });

  it(`${label('3194')}: Adaptive Helm reduces subsequent magic damage hits from the same spell by 20%`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const tank = makeChamp(1, 'blue', 0, 0);
    const mage = makeChamp(2, 'red', 3, 0);
    world.add(tank);
    world.add(mage);
    tank.itemInventory!.slots[0] = { itemId: '3194', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(tank, world, 0);
    shop.recalculateStats(mage, world, 0);

    const hit1 = applyDamage(tank, { rawAmount: 100, type: 'magic', sourceEntityId: mage.id, spellKey: 'kikicha_q' }, world, mage, { currentSimSec: 1 });
    const hit2 = applyDamage(tank, { rawAmount: 100, type: 'magic', sourceEntityId: mage.id, spellKey: 'kikicha_q' }, world, mage, { currentSimSec: 2 });
    expect(hit2.finalDamage).toBeCloseTo(hit1.finalDamage * 0.8, 1);
  });

  it(`${label('3190')}: Locket Active grants AoE decaying shields to self and nearby allies`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const support = makeChamp(1, 'blue', 0, 0);
    const ally = makeChamp(2, 'blue', 3, 0);
    world.add(support);
    world.add(ally);
    support.itemInventory!.slots[0] = { itemId: '3190', quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
    shop.recalculateStats(support, world, 0);
    shop.recalculateStats(ally, world, 0);

    expect(active.useItemSlot({ entity: support, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 5, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(support.itemShield?.generic?.current ?? 0).toBeGreaterThan(0);
    expect(ally.itemShield?.generic?.current ?? 0).toBeGreaterThan(0);
  });

  it(`${label('3193')}: Stone Skin grants +40 AR/MR near 3+ enemies and Active Metallicize doubles HP while reducing dmg dealt`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const tank = makeChamp(1, 'blue', 0, 0);
    world.add(tank);
    for (let i = 0; i < 3; i++) {
      const e = makeChamp(10 + i, 'red', 3 + i, 0);
      shop.recalculateStats(e, world, 0);
      world.add(e);
    }
    tank.itemInventory!.slots[0] = { itemId: '3193', quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
    shop.recalculateStats(tank, world, 0);
    const baseHp = tank.health!.max;
    expect(tank.stats!.armor).toBeGreaterThan(100);

    expect(active.useItemSlot({ entity: tank, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 5, shopManager: shop, callbacks: makeCallbacks() })).toBe(true);
    expect(tank.health!.max).toBeCloseTo(baseHp * 2.0, 0);

    const penalizedHit = applyDamage(world.entities[1] as GameEntity, { rawAmount: 100, type: 'true', sourceEntityId: tank.id }, world, tank);
    expect(penalizedHit.finalDamage).toBeCloseTo(40, 1);
  });

  it(`${label('3742')}: Momentum grants ramping MS while moving and discharges bonus magic damage + 50% slow at 100 stacks`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const tank = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 3, 0);
    world.add(tank);
    world.add(enemy);
    tank.itemInventory!.slots[0] = { itemId: '3742', quantity: 1, stacks: 0, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(tank, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const ms0 = tank.stats!.moveSpeed;
    const enemyHp0 = enemy.health!.current;

    tank.itemInventory!.slots[0]!.stacks = 100;
    shop.recalculateStats(tank, world, 1);
    expect(tank.stats!.moveSpeed).toBeGreaterThan(ms0 + 30);

    passive.onAutoAttackHit(tank, enemy, world, 2, makeCallbacks());
    expect(enemy.health!.current).toBeLessThan(enemyHp0 - 30);
    expect(enemy.crowdControl?.slowPercent).toBeCloseTo(0.5, 2);
    expect(tank.itemInventory!.slots[0]?.stacks).toBe(0);
  });

  it(`${label('3800')}: Righteous Glory active grants +75% MS only toward enemies and triggers 75% AoE slow shockwave on proximity`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const tank = makeChamp(1, 'blue', 0, 0);
    const enemy = makeChamp(2, 'red', 10, 0);
    world.add(tank);
    world.add(enemy);
    tank.itemInventory!.slots[0] = { itemId: '3800', quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
    shop.recalculateStats(tank, world, 0);
    const msBase = tank.stats!.moveSpeed;
    const cb = makeCallbacks();

    expect(active.useItemSlot({ entity: tank, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 5, shopManager: shop, callbacks: cb })).toBe(true);
    // Initial sample records position at 5.0s; moving away does not grant +75% MS
    passive.step(world, 0.1, 5.1, HARVEST_VALLEY_MAP, shop, null, cb);
    tank.position!.x = -2;
    passive.step(world, 0.1, 5.2, HARVEST_VALLEY_MAP, shop, null, cb);
    expect(tank.stats!.moveSpeed).toBe(msBase);

    // Moving toward enemy at x=10 grants +75% MS burst
    tank.position!.x = 2;
    passive.step(world, 0.25, 5.45, HARVEST_VALLEY_MAP, shop, null, cb);
    expect(tank.stats!.moveSpeed).toBeGreaterThan(msBase);

    // Entering proximity triggers 75% AoE slow shockwave
    tank.position!.x = 8;
    passive.step(world, 0.1, 5.55, HARVEST_VALLEY_MAP, shop, null, cb);
    expect(enemy.crowdControl?.slowPercent).toBeCloseTo(0.75, 2);
  });

  it(`${label('2053')}: Point Runner grants +20% bonus Move Speed near allied or enemy turrets`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const champ = makeChamp(1, 'blue', 80, 0);
    const turret: GameEntity = {
      id: 90,
      team: 'blue',
      position: { x: 0, yVisual: 0, z: 0 },
      objectiveState: {
        id: 'blue_top_outer_turret',
        type: 'outer_turret',
        team: 'blue',
        lane: 'top',
        isActive: true,
        destroyed: false,
      },
    };
    world.add(champ);
    world.add(turret);
    champ.itemInventory!.slots[0] = { itemId: '2053', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(champ, world, 0);
    const msFar = champ.stats!.moveSpeed;

    champ.position = { x: 2, yVisual: 0, z: 0 };
    passive.step(world, 0.25, 1, HARVEST_VALLEY_MAP, shop, null, makeCallbacks());
    expect(champ.stats!.moveSpeed).toBeGreaterThan(msFar);
  });

  it(`${label('3174')}: Dissonance converts Mana Regen to AP and Blood Charges heal allies on shield/heal`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const support = makeChamp(1, 'blue', 0, 0);
    const ally = makeChamp(2, 'blue', 3, 0);
    const enemy = makeChamp(3, 'red', 4, 0);
    world.add(support);
    world.add(ally);
    world.add(enemy);
    support.itemInventory!.slots[0] = { itemId: '3174', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(support, world, 0);
    shop.recalculateStats(ally, world, 0);
    const baseItemAp = ITEM_CATALOG_BY_ID['3174'].stats.abilityPower ?? 0;
    expect(support.stats!.abilityPower).toBeGreaterThan(baseItemAp);

    // Blood Charges store 35% pre-mitigation champion spell damage dealt in slot stacks
    passive.onSpellHit(support, enemy, 200, world, 1, true, makeCallbacks());
    expect(support.itemInventory!.slots[0]?.stacks ?? 0).toBeGreaterThan(0);

    ally.health!.current = 800;
    passive.onHealOrShieldAlly(support, ally);
    expect(ally.health!.current).toBeGreaterThan(850);
    expect(support.itemInventory!.slots[0]?.stacks).toBe(0);
  });

  it(`${label('3504')}: healing or shielding an ally grants Ardent Censer Attack Speed buff`, () => {
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const support = makeChamp(1, 'blue', 0, 0);
    const ally = makeChamp(2, 'blue', 3, 0);
    world.add(support);
    world.add(ally);
    support.itemInventory!.slots[0] = { itemId: '3504', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    shop.recalculateStats(support, world, 0);
    shop.recalculateStats(ally, world, 0);
    const allyAsBefore = ally.stats!.attackSpeed;

    passive.onHealOrShieldAlly(support, ally);
    shop.recalculateStats(ally, world, 1);
    expect(ally.buffs?.some((b) => b.id === 'item_ardent_censer')).toBe(true);
    expect(ally.stats!.attackSpeed).toBeGreaterThan(allyAsBefore);
  });

  it(`${label('3107')}: Redemption activates even while dead and detonates after 2.5s healing allies & true-damaging enemies`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const support = makeChamp(1, 'blue', 0, 0);
    support.deathState = { isDead: true, respawnTimer: 15, deathPosition: { x: 0, z: 0 } };
    const ally = makeChamp(2, 'blue', 10, 0);
    const enemy = makeChamp(3, 'red', 10, 0);
    world.add(support);
    world.add(ally);
    world.add(enemy);
    support.itemInventory!.slots[0] = { itemId: '3107', quantity: 1, cooldownRemaining: 0, maxCooldown: 120 };
    shop.recalculateStats(support, world, 0);
    shop.recalculateStats(ally, world, 0);
    shop.recalculateStats(enemy, world, 0);
    ally.health!.current = 800;
    const enemyMaxHp = enemy.health!.max;

    const cb = makeCallbacks();
    expect(active.useItemSlot({ entity: support, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 5, shopManager: shop, callbacks: cb, targetPos: { x: 10, z: 0 } })).toBe(true);
    active.step(world, 2.6, 7.6, cb);
    expect(ally.health!.current).toBeGreaterThan(850);
    expect(enemy.health!.current).toBeCloseTo(enemyMaxHp * 0.9, 1);
  });

  it(`${label('3222')}: Mikael's grants +20% HSP + Harmony and cleanses target ally's CC + grants 40% MS`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const world = createGameWorld();
    const support = makeChamp(1, 'blue', 0, 0);
    const ally = makeChamp(2, 'blue', 3, 0);
    world.add(support);
    world.add(ally);
    support.itemInventory!.slots[0] = { itemId: '3222', quantity: 1, cooldownRemaining: 0, maxCooldown: 120 };
    shop.recalculateStats(support, world, 0);
    shop.recalculateStats(ally, world, 0);
    const allyMsBefore = ally.stats!.moveSpeed;
    expect(support.stats!.healAndShieldPower).toBeCloseTo(0.2, 2);

    ally.crowdControl = { type: 'stun', sourceEntityId: 99, duration: 2, remainingDuration: 2, expiresAt: Date.now() + 2000 };
    expect(active.useItemSlot({ entity: support, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 5, shopManager: shop, callbacks: makeCallbacks(), targetEntityId: ally.id })).toBe(true);
    shop.recalculateStats(ally, world, 5);
    expect(ally.crowdControl).toBeUndefined();
    expect(ally.stats!.moveSpeed).toBeGreaterThan(allyMsBefore);
  });

  it(`${label('3050')}: Zeke's Conduit binds ally partner and casting R unleashes Frostfire Storm burn + slow`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const support = makeChamp(1, 'blue', 0, 0);
    const ally = makeChamp(2, 'blue', 2, 0);
    const enemy = makeChamp(3, 'red', 1, 0);
    world.add(support);
    world.add(ally);
    world.add(enemy);
    support.itemInventory!.slots[0] = { itemId: '3050', quantity: 1, cooldownRemaining: 0, maxCooldown: 0.5 };
    shop.recalculateStats(support, world, 0);
    shop.recalculateStats(enemy, world, 0);
    const enemyHp0 = enemy.health!.current;

    const cb = makeCallbacks();
    expect(active.useItemSlot({ entity: support, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: cb, targetEntityId: ally.id })).toBe(true);
    expect(support.itemInventory!.partnerEntityId).toBe(ally.id);

    passive.onSpellCast(support, 'R', 100, world, 2);
    expect(support.buffs?.some((b) => b.id === 'item_zekes_storm')).toBe(true);
    passive.step(world, 1.0, 3, HARVEST_VALLEY_MAP, shop, null, cb);
    expect(enemy.health!.current).toBeLessThan(enemyHp0);
    expect(enemy.crowdControl?.type).toBe('slow');
  });

  it(`${label('3109')}: Knight's Vow binds ally partner, redirects 12% partner damage to knight, and heals knight from partner damage`, () => {
    const shop = new ShopManager();
    const active = new ItemActiveEngine();
    const passive = new ItemPassiveEngine();
    const world = createGameWorld();
    const knight = makeChamp(1, 'blue', 0, 0);
    const partner = makeChamp(2, 'blue', 3, 0);
    const enemy = makeChamp(3, 'red', 4, 0);
    world.add(knight);
    world.add(partner);
    world.add(enemy);
    knight.itemInventory!.slots[0] = { itemId: '3109', quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
    shop.recalculateStats(knight, world, 0);
    shop.recalculateStats(partner, world, 0);

    expect(active.useItemSlot({ entity: knight, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 1, shopManager: shop, callbacks: makeCallbacks(), targetEntityId: partner.id })).toBe(true);
    expect(knight.itemInventory!.knightVowTargetId).toBe(partner.id);
    expect(partner.itemInventory!.knightVowSourceId).toBe(knight.id);

    partner.stats!.armor = 0;
    const knightHpBefore = knight.health!.current;
    const cb = makeCallbacks();
    applyDamage(partner, { rawAmount: 100, type: 'physical', sourceEntityId: enemy.id }, world, enemy, {
      currentSimSec: 2,
      onPostDamage: (tgt, src, dmg, res, w) =>
        passive.onDamageReceivedPost(tgt, src, dmg.type, Boolean(dmg.isAutoAttack), res.finalDamage, w, 2, cb),
    });
    expect(knight.health!.current).toBeLessThan(knightHpBefore);

    knight.health!.current = 800;
    passive.onDamageReceivedPost(enemy, partner, 'physical', true, 200, world, 3, makeCallbacks());
    expect(knight.health!.current).toBeGreaterThan(800);
  });

  it.each(['3304', '3305', '3306'] as const)(
    `%s: Coin Favor grants gold/mana drops on nearby non-killed minion death (+ Active MS on 3306)`,
    (id) => {
      label(id);
      const shop = new ShopManager();
      const passive = new ItemPassiveEngine();
      const active = new ItemActiveEngine();
      const world = createGameWorld();
      const goldLog: Array<{ entityId: number; amount: number }> = [];
      const cb = makeCallbacks(goldLog);
      const support = makeChamp(1, 'blue', 0, 0);
      const ally = makeChamp(2, 'blue', 2, 0);
      const minion = makeMinion(85, 'red', 3, 0, 100);
      world.add(support);
      world.add(ally);
      world.add(minion);
      support.itemInventory!.slots[0] = { itemId: id, quantity: 1, cooldownRemaining: 0, maxCooldown: 60 };
      shop.recalculateStats(support, world, 0);
      shop.recalculateStats(ally, world, 0);
      support.mana!.current = 200;

      passive.onUnitKilled(ally, minion, [], world, 1, cb);
      expect(goldLog.some((g) => g.entityId === support.id && g.amount > 0)).toBe(true);

      if (id === '3306') {
        const msBefore = ally.stats!.moveSpeed;
        expect(active.useItemSlot({ entity: support, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 2, shopManager: shop, callbacks: cb })).toBe(true);
        shop.recalculateStats(ally, world, 2);
        expect(ally.stats!.moveSpeed).toBeGreaterThan(msBefore);
      }
    }
  );

  it.each(['3307', '3308', '3309'] as const)(
    `%s: Relic Spoils executes low-HP minion on melee AA healing self + ally (+ Active detonating shield on 3309)`,
    (id) => {
      label(id);
      const shop = new ShopManager();
      const passive = new ItemPassiveEngine();
      const active = new ItemActiveEngine();
      const world = createGameWorld();
      const goldLog: Array<{ entityId: number; amount: number }> = [];
      const cb = makeCallbacks(goldLog);
      const support = makeChamp(1, 'blue', 0, 0);
      const ally = makeChamp(2, 'blue', 2, 0);
      const enemy = makeChamp(3, 'red', 3, 0);
      const minion = makeMinion(86, 'red', 2, 1, 50);
      world.add(support);
      world.add(ally);
      world.add(enemy);
      world.add(minion);
      support.itemInventory!.slots[0] = { itemId: id, quantity: 1, cooldownRemaining: 0, maxCooldown: 60 };
      support.itemInventory!.spoilsCharges = 2;
      shop.recalculateStats(support, world, 0);
      shop.recalculateStats(ally, world, 0);
      support.stats!.attackRange = 175; // Melee execute
      support.health!.current = 900;
      ally.health!.current = 900;

      passive.onAutoAttackHit(support, minion, world, 1, cb);
      expect(minion.deathState?.isDead).toBe(true);
      expect(support.health!.current).toBeGreaterThan(900);
      expect(ally.health!.current).toBeGreaterThan(900);
      expect(goldLog.some((g) => g.entityId === ally.id)).toBe(true);

      if (id === '3309') {
        expect(active.useItemSlot({ entity: support, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 2, shopManager: shop, callbacks: cb, targetEntityId: ally.id })).toBe(true);
        expect(ally.itemShield?.generic?.current ?? 0).toBeGreaterThan(0);
        active.step(world, 4.1, 6.1, cb);
        expect(enemy.crowdControl?.type).toBe('slow');
      }
    }
  );

  it.each(['3310', '3311', '3312'] as const)(
    `%s: Spellthief Tribute deals bonus magic damage & grants gold vs enemy champion (+ Twin Ghosts on 3312)`,
    (id) => {
      label(id);
      const shop = new ShopManager();
      const passive = new ItemPassiveEngine();
      const active = new ItemActiveEngine();
      const world = createGameWorld();
      const goldLog: Array<{ entityId: number; amount: number }> = [];
      const cb = makeCallbacks(goldLog);
      const support = makeChamp(1, 'blue', 0, 0);
      const enemy = makeChamp(2, 'red', 5, 0);
      world.add(support);
      world.add(enemy);
      support.itemInventory!.slots[0] = { itemId: id, quantity: 1, cooldownRemaining: 0, maxCooldown: 90 };
      shop.recalculateStats(support, world, 0);
      shop.recalculateStats(enemy, world, 0);
      const enemyHp0 = enemy.health!.current;

      passive.onSpellHit(support, enemy, 50, world, 1, true, cb);
      expect(enemy.health!.current).toBeLessThan(enemyHp0);
      expect(goldLog.some((g) => g.entityId === support.id && g.amount > 0)).toBe(true);

      if (id === '3312') {
        expect(active.useItemSlot({ entity: support, slotIndex: 0, world, map: HARVEST_VALLEY_MAP, currentSimSec: 2, shopManager: shop, callbacks: cb })).toBe(true);
        for (let i = 0; i < 6; i++) {
          active.step(world, 0.25, 2 + (i + 1) * 0.25, cb);
        }
        expect(enemy.crowdControl?.type).toBe('slow');
      }
    }
  );

  it('covers all 31 Tank & Support items and confirms 139/139 PASSIVE_ACTIVE_ITEM_IDS are registered cleanly', () => {
    expect(testedIds.size).toBe(TANK_AND_SUPPORT_IDS.length);
    expect(PASSIVE_ACTIVE_ITEM_IDS.length).toBe(139);
    for (const id of PASSIVE_ACTIVE_ITEM_IDS) {
      expect(ITEM_CATALOG_BY_ID[id]).toBeDefined();
      expect(ITEM_MECHANICS_BY_ID[id]).toBeDefined();
    }
  });
});
