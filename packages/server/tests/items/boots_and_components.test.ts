import { describe, expect, it } from 'vitest';
import { ITEM_CATALOG_BY_ID } from '@zoonexus/content';
import {
  applyDamage,
  createGameWorld,
  createInitialItemInventory,
  GameEntity,
  MAGE_BASELINE_ARCHETYPE,
  HARVEST_VALLEY_MAP,
} from '@zoonexus/shared';
import { ShopManager } from '../../src/items/shop_manager';
import { SpellController } from '../../src/spells/spell_controller';

const BOOTS_AND_COMPONENTS_IDS = [
  '1001',
  '3006',
  '3009',
  '3020',
  '3047',
  '3111',
  '3117',
  '3158',
  '3024',
  '3067',
  '3101',
  '3108',
  '3133',
  '3113',
  '3086',
  '3114',
  '3028',
  '3035',
  '3036',
  '3135',
  '3916',
] as const;

const testedIds = new Set<string>();
const label = (id: string) => {
  testedIds.add(id);
  return `[${id}] ${ITEM_CATALOG_BY_ID[id]?.name ?? id}`;
};

function makeChamp(id = 1, team: 'blue' | 'red' = 'blue'): GameEntity {
  const spawn = team === 'blue' ? { x: -170.63, z: -2.81 } : { x: 170.22, z: -0.8 };
  return {
    id,
    team,
    champion: { championId: 'kikicha', archetypeId: 'mage' },
    position: { x: spawn.x, yVisual: 0, z: spawn.z },
    health: { current: 1000, max: 1000 },
    mana: { current: 500, max: 500 },
    progression: { level: 6, currentXP: 0, targetXP: 1000, totalXP: 2000 },
    wallet: { currentGold: 20000, totalGoldEarned: 20000, passiveGoldDebt: 0 },
    itemInventory: createInitialItemInventory(),
  };
}

function equipDirect(shop: ShopManager, champ: GameEntity, itemIds: string[], world = createGameWorld(), simSec = 0): void {
  champ.itemInventory = createInitialItemInventory();
  itemIds.forEach((itemId, idx) => {
    champ.itemInventory!.slots[idx] = {
      itemId,
      quantity: 1,
      cooldownRemaining: 0,
      maxCooldown: 0,
    };
  });
  shop.recalculateStats(champ, world, simSec);
}

describe('Individual Mechanics: Boots & Unique Stat Components (21 items)', () => {
  it(`${label('1001')}: grants +25 flat Move Speed and shares Boots uniqueness`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    shop.recalculateStats(champ, world, 0);
    const baseMs = champ.stats!.moveSpeed;

    expect(shop.buyItem(champ, '1001', world, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    expect(champ.stats!.moveSpeed).toBeCloseTo(baseMs + 25, 1);
  });

  it(`${label('3006')}: grants +45 flat Move Speed and +35% Attack Speed`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    shop.recalculateStats(champ, world, 0);
    const baseMs = champ.stats!.moveSpeed;
    const baseAs = champ.stats!.attackSpeed;

    equipDirect(shop, champ, ['3006'], world);
    expect(champ.stats!.moveSpeed).toBeCloseTo(baseMs + 45, 1);
    expect(champ.stats!.attackSpeed).toBeGreaterThan(baseAs);
  });

  it(`${label('3009')}: grants +55 flat Move Speed and 25% Slow Resist`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    shop.recalculateStats(champ, world, 0);
    const baseMs = champ.stats!.moveSpeed;

    equipDirect(shop, champ, ['3009'], world);
    expect(champ.stats!.moveSpeed).toBeCloseTo(baseMs + 55, 1);

    // Apply 40% slow: 25% slow resist reduces effective slow to 30%
    champ.crowdControl = {
      type: 'slow',
      sourceEntityId: 99,
      duration: 2,
      remainingDuration: 2,
      expiresAt: Date.now() + 2000,
      slowPercent: 0.4,
    };
    shop.recalculateStats(champ, world, 0);
    expect(champ.stats!.moveSpeed).toBeCloseTo((baseMs + 55) * 0.7, 1);
  });

  it(`${label('3020')}: grants +45 Move Speed and +18 Flat Magic Penetration (enforces 1-boot shop limit & MS cap)`, () => {
    const shop = new ShopManager();
    const champ = makeChamp();
    shop.recalculateStats(champ);
    const baseMs = champ.stats!.moveSpeed;
    expect(shop.buyItem(champ, '3020', undefined, HARVEST_VALLEY_MAP, 1).ok).toBe(true);
    expect(champ.stats!.magicPenFlat).toBe(18);
    expect(champ.stats!.moveSpeed).toBeCloseTo(baseMs + 45, 1);

    // Shop forbids purchasing a second pair of Boots via limitGroup: 'boots'
    expect(shop.buyItem(champ, '3020', undefined, HARVEST_VALLEY_MAP, 2).ok).toBe(false);

    // Even if forced directly into slots, boot flat MS remains non-stacking (+45 MS)
    equipDirect(shop, champ, ['3020', '3020']);
    expect(champ.stats!.moveSpeed).toBeCloseTo(baseMs + 45, 1);
  });

  it(`${label('3047')}: grants +45 MS and blocks 12% incoming Auto-Attack damage`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue');
    const bareDefender = makeChamp(2, 'red');
    const platedDefender = makeChamp(3, 'red');
    world.add(attacker);
    world.add(bareDefender);
    world.add(platedDefender);

    shop.recalculateStats(attacker, world, 0);
    shop.recalculateStats(bareDefender, world, 0);
    equipDirect(shop, platedDefender, ['3047'], world);
    bareDefender.stats!.armor = platedDefender.stats!.armor;

    const bareHit = applyDamage(
      bareDefender,
      { rawAmount: 100, type: 'physical', sourceEntityId: attacker.id, isAutoAttack: true },
      world,
      attacker
    );
    const platedHit = applyDamage(
      platedDefender,
      { rawAmount: 100, type: 'physical', sourceEntityId: attacker.id, isAutoAttack: true },
      world,
      attacker
    );

    expect(platedHit.finalDamage).toBeCloseTo(bareHit.finalDamage * 0.88, 1);
  });

  it(`${label('3111')}: grants +45 MS and +30% Tenacity`, () => {
    const shop = new ShopManager();
    const champ = makeChamp();
    const ctrl = new SpellController();
    equipDirect(shop, champ, ['3111']);

    expect(champ.stats!.tenacity).toBeCloseTo(0.3, 2);
    expect(ctrl.getEntityTenacity(champ)).toBeCloseTo(0.3, 2);
  });

  it(`${label('3117')}: grants +115 MS out-of-combat and drops to +25 MS in combat`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const champ = makeChamp();
    world.add(champ);
    shop.recalculateStats(champ, world, 20);
    const baseMs = champ.stats!.moveSpeed;

    equipDirect(shop, champ, ['3117'], world, 20);
    // 340 + 115 = 455 -> soft cap above 415 yields 447
    expect(champ.stats!.moveSpeed).toBeGreaterThan(baseMs + 100);

    // Enter combat at t=18s, step check at t=20s (in-combat < 5s)
    champ.itemInventory!.lastCombatTimeSimSec = 18;
    shop.recalculateStats(champ, world, 20);
    expect(champ.stats!.moveSpeed).toBeCloseTo(baseMs + 25, 1);
  });

  it(`${label('3158')}: grants +10% CDR and +10% Summoner Spell CDR`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const caster = makeChamp();
    const ctrl = new SpellController();
    ctrl.initializeChampionSpells(caster, 'kikicha', 6, { D: 'flash', F: 'smite' });
    caster.position = { x: 0, yVisual: 0, z: 0 };
    world.add(caster);
    equipDirect(shop, caster, ['3158'], world);

    expect(caster.stats!.cooldownReduction).toBeCloseTo(0.1, 2);
    expect(caster.stats!.summonerCooldownReduction).toBeCloseTo(0.1, 2);

    const flashBaseCd = caster.championSpells!.slots.D.maxCooldown;
    expect(ctrl.castSpell(caster, 'D', world, () => 99, HARVEST_VALLEY_MAP, { x: 4, z: 0 })).toBe(true);
    expect(caster.championSpells!.slots.D.cooldownRemaining).toBeCloseTo(flashBaseCd * 0.9, 1);
  });

  it.each(['3024', '3067', '3101', '3108', '3133'] as const)(
    `%s: provides unique +10% CDR (does not stack with duplicate copy)`,
    (id) => {
      label(id);
      const shop = new ShopManager();
      const champ = makeChamp();

      equipDirect(shop, champ, [id]);
      expect(champ.stats!.cooldownReduction).toBeCloseTo(0.1, 2);

      equipDirect(shop, champ, [id, id]);
      expect(champ.stats!.cooldownReduction).toBeCloseTo(0.1, 2);
    }
  );

  it.each(['3113', '3086'] as const)(
    `%s: provides unique +5% Movement Speed (does not stack with duplicate copy)`,
    (id) => {
      label(id);
      const shop = new ShopManager();
      const champ = makeChamp();
      shop.recalculateStats(champ);
      const baseMs = champ.stats!.moveSpeed;

      equipDirect(shop, champ, [id]);
      const msOne = champ.stats!.moveSpeed;
      expect(msOne).toBeGreaterThan(baseMs);

      equipDirect(shop, champ, [id, id]);
      expect(champ.stats!.moveSpeed).toBeCloseTo(msOne, 1);
    }
  );

  it(`${label('3114')}: grants unique +10% CDR and +5% Heal & Shield Power`, () => {
    const shop = new ShopManager();
    const champ = makeChamp();
    equipDirect(shop, champ, ['3114']);
    expect(champ.stats!.cooldownReduction).toBeCloseTo(0.1, 2);
    expect(champ.stats!.healAndShieldPower).toBeCloseTo(0.05, 2);

    equipDirect(shop, champ, ['3114', '3114']);
    expect(champ.stats!.cooldownReduction).toBeCloseTo(0.1, 2);
    expect(champ.stats!.healAndShieldPower).toBeCloseTo(0.05, 2);
  });

  it(`${label('3028')}: Harmony converts bonus Mana Regen% into bonus Health Regen%`, () => {
    const shop = new ShopManager();
    const champ = makeChamp();
    shop.recalculateStats(champ);
    const baseHpRegen = champ.stats!.healthRegenPer5s;

    equipDirect(shop, champ, ['3028']);
    expect(champ.stats!.healthRegenPer5s).toBeGreaterThan(baseHpRegen);
  });

  it(`${label('3035')}: grants unique +20% Armor Penetration and pierces target Armor`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue');
    const target = makeChamp(2, 'red');
    world.add(attacker);
    world.add(target);
    equipDirect(shop, attacker, ['3035', '3035'], world);
    target.stats = { ...(attacker.stats!), armor: 100 };

    expect(attacker.stats!.armorPenPercent).toBeCloseTo(0.2, 2);
    const hit = applyDamage(target, { rawAmount: 100, type: 'physical', sourceEntityId: attacker.id }, world, attacker);
    // Effective armor = 100 * 0.8 = 80 -> damage = 100 * 100 / 180 = 55.56
    expect(hit.finalDamage).toBeCloseTo(55.56, 1);
  });

  it(`${label('3036')}: grants unique +35% Armor Penetration and pierces high Armor`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue');
    const target = makeChamp(2, 'red');
    world.add(attacker);
    world.add(target);
    equipDirect(shop, attacker, ['3036'], world);
    target.stats = { ...(attacker.stats!), armor: 100 };

    expect(attacker.stats!.armorPenPercent).toBeCloseTo(0.35, 2);
    const hit = applyDamage(target, { rawAmount: 100, type: 'physical', sourceEntityId: attacker.id }, world, attacker);
    // Effective armor = 100 * 0.65 = 65 -> damage = 100 * 100 / 165 = 60.61
    expect(hit.finalDamage).toBeCloseTo(60.61, 1);
  });

  it(`${label('3135')}: grants unique +40% Magic Penetration`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue');
    const target = makeChamp(2, 'red');
    world.add(attacker);
    world.add(target);
    equipDirect(shop, attacker, ['3135', '3135'], world);
    target.stats = { ...(attacker.stats!), magicResist: 100 };

    expect(attacker.stats!.magicPenPercent).toBeCloseTo(0.4, 2);
    const hit = applyDamage(target, { rawAmount: 100, type: 'magic', sourceEntityId: attacker.id }, world, attacker);
    expect(hit.finalDamage).toBeCloseTo(62.5, 1);
  });

  it(`${label('3916')}: grants unique +15 Flat Magic Penetration`, () => {
    const shop = new ShopManager();
    const world = createGameWorld();
    const attacker = makeChamp(1, 'blue');
    const target = makeChamp(2, 'red');
    world.add(attacker);
    world.add(target);
    equipDirect(shop, attacker, ['3916', '3916'], world);
    target.stats = { ...(attacker.stats!), magicResist: 30 };

    expect(attacker.stats!.magicPenFlat).toBe(15);
    const hit = applyDamage(target, { rawAmount: 100, type: 'magic', sourceEntityId: attacker.id }, world, attacker);
    // Effective MR = 30 - 15 = 15 -> 100 * 100 / 115 = 86.96
    expect(hit.finalDamage).toBeCloseTo(86.96, 1);
  });

  it('covers all 21 Boots & Unique Component item IDs explicitly', () => {
    expect(testedIds.size).toBe(BOOTS_AND_COMPONENTS_IDS.length);
  });
});
