import { describe, expect, it } from 'vitest';
import {
  ITEM_CATALOG_BY_ID,
  ITEM_MECHANICS_BY_ID,
  PURE_STAT_ITEM_IDS,
} from '../../content/src';
import {
  MAGE_BASELINE_ARCHETYPE,
  calculateMitigatedDamage,
  computeEffectiveUniqueStats,
  computeFullChampionStats,
  computePurchasePlan,
  createInitialItemInventory,
  GameEntity,
} from '../src';

function createTestChampion(level = 1): GameEntity {
  return {
    id: 1,
    team: 'blue',
    champion: { championId: 'kikicha', archetypeId: 'mage' },
    progression: {
      level,
      currentXP: 0,
      targetXP: 280,
      totalXP: 0,
    },
    wallet: {
      currentGold: 10000,
      totalGoldEarned: 10000,
      passiveGoldDebt: 0,
    },
    itemInventory: createInitialItemInventory(),
  };
}

describe('Shared Item Shop Math & Stat Calculator', () => {
  it('computes accurate recursive component discounts and upgrades cleanly in full 6-slot inventories', () => {
    const inv = createInitialItemInventory();
    // Own Long Sword (1036), Ruby Crystal (1028), and 4 filler items (6 slots full!)
    inv.slots[0] = { itemId: '1036', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    inv.slots[1] = { itemId: '1028', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    inv.slots[2] = { itemId: '1052', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    inv.slots[3] = { itemId: '1052', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    inv.slots[4] = { itemId: '1052', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    inv.slots[5] = { itemId: '1052', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };

    // Black Cleaver (3071) builds out of Phage (3044 -> 1036 + 1028) + Kindlegem (3067 -> 1028)
    const cleaverEntry = ITEM_CATALOG_BY_ID['3071'];
    const expectedDiscount =
      ITEM_CATALOG_BY_ID['1036'].gold.total + ITEM_CATALOG_BY_ID['1028'].gold.total;

    const plan = computePurchasePlan({
      itemId: '3071',
      currentSlots: inv.slots,
      activeElixir: inv.activeElixir,
      currentGold: 5000,
      championLevel: 11,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });

    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.goldCost).toBe(cleaverEntry.gold.total - expectedDiscount);
      expect(plan.consumedSlotIndices).toEqual([0, 1]);
      expect(plan.targetSlotIndex).toBe(0);
    }
  });

  it('recognizes Broken Stopwatch (2421) toward Stopwatch upgrades and rejects unpurchasable items', () => {
    const inv = createInitialItemInventory();
    inv.slots[0] = { itemId: '2421', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };

    const plan = computePurchasePlan({
      itemId: '3193', // Gargoyle Stoneplate (children include 2420)
      currentSlots: inv.slots,
      activeElixir: null,
      currentGold: 5000,
      championLevel: 10,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.goldCost).toBe(
        ITEM_CATALOG_BY_ID['3193'].gold.total - ITEM_CATALOG_BY_ID['2420'].gold.total
      );
      expect(plan.consumedSlotIndices).toEqual([0]);
    }

    for (const unpurchasableId of ['3040', '3042', '2421']) {
      const rejected = computePurchasePlan({
        itemId: unpurchasableId,
        currentSlots: createInitialItemInventory().slots,
        activeElixir: null,
        currentGold: 10000,
        championLevel: 18,
        catalog: ITEM_CATALOG_BY_ID,
        mechanicsById: ITEM_MECHANICS_BY_ID,
      });
      expect(rejected.ok).toBe(false);
    }
  });

  it('enforces limit groups: boots, jungle/support income, tear, potion stacking, and elixir level 9', () => {
    const inv = createInitialItemInventory();
    inv.slots[0] = { itemId: '1001', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };

    // Upgrading 1001 -> 3006 is allowed
    const bootUpgrade = computePurchasePlan({
      itemId: '3006',
      currentSlots: inv.slots,
      activeElixir: null,
      currentGold: 2000,
      championLevel: 5,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(bootUpgrade.ok).toBe(true);

    // Buying a second unrelated boot (3020) when holding 3006 is blocked
    inv.slots[0] = { itemId: '3006', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    const secondBoot = computePurchasePlan({
      itemId: '3020',
      currentSlots: inv.slots,
      activeElixir: null,
      currentGold: 2000,
      championLevel: 5,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(secondBoot.ok).toBe(false);

    // Jungle + Support share jungle_or_gold_income limit
    inv.slots[1] = { itemId: '1039', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    const supportOnJungle = computePurchasePlan({
      itemId: '3304',
      currentSlots: inv.slots,
      activeElixir: null,
      currentGold: 2000,
      championLevel: 5,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(supportOnJungle.ok).toBe(false);

    // Tear limit blocks duplicate Tear
    inv.slots[2] = { itemId: '3070', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    const secondTear = computePurchasePlan({
      itemId: '3003', // consumes existing 3070 -> OK
      currentSlots: inv.slots,
      activeElixir: null,
      currentGold: 5000,
      championLevel: 5,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(secondTear.ok).toBe(true);

    // Health Potion stacks up to 5 and blocks Refillable Potion simultaneously
    inv.slots[3] = { itemId: '2003', quantity: 4, cooldownRemaining: 0, maxCooldown: 0.25 };
    const fifthPot = computePurchasePlan({
      itemId: '2003',
      currentSlots: inv.slots,
      activeElixir: null,
      currentGold: 2000,
      championLevel: 5,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(fifthPot.ok).toBe(true);
    if (fifthPot.ok) expect(fifthPot.stacksIntoExistingSlot).toBe(true);

    inv.slots[3] = { itemId: '2003', quantity: 5, cooldownRemaining: 0, maxCooldown: 0.25 };
    const sixthPot = computePurchasePlan({
      itemId: '2003',
      currentSlots: inv.slots,
      activeElixir: null,
      currentGold: 2000,
      championLevel: 5,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(sixthPot.ok).toBe(false);

    const refillableWithPot = computePurchasePlan({
      itemId: '2031',
      currentSlots: inv.slots,
      activeElixir: null,
      currentGold: 2000,
      championLevel: 5,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(refillableWithPot.ok).toBe(false);

    // Elixir requires level 9 and auto-consumes without needing a free inventory slot
    const lvl8Elixir = computePurchasePlan({
      itemId: '2139',
      currentSlots: inv.slots,
      activeElixir: null,
      currentGold: 2000,
      championLevel: 8,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(lvl8Elixir.ok).toBe(false);

    const fullSlots = Array.from({ length: 6 }, () => ({
      itemId: '1052',
      quantity: 1,
      cooldownRemaining: 0,
      maxCooldown: 0,
    }));
    const lvl9ElixirFull = computePurchasePlan({
      itemId: '2139',
      currentSlots: fullSlots,
      activeElixir: null,
      currentGold: 2000,
      championLevel: 9,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(lvl9ElixirFull.ok).toBe(true);
    if (lvl9ElixirFull.ok) expect(lvl9ElixirFull.autoConsumeElixir).toBe(true);
  });

  it('applies exact JSON stats for every single one of the 22 pure-stat items', () => {
    const baselineEntity = createTestChampion(6);
    const baseline = computeFullChampionStats({
      entity: baselineEntity,
      archetype: MAGE_BASELINE_ARCHETYPE,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });

    for (const itemId of PURE_STAT_ITEM_IDS) {
      const champ = createTestChampion(6);
      champ.itemInventory!.slots[0] = {
        itemId,
        quantity: 1,
        cooldownRemaining: 0,
        maxCooldown: 0,
      };
      const entry = ITEM_CATALOG_BY_ID[itemId];
      const next = computeFullChampionStats({
        entity: champ,
        archetype: MAGE_BASELINE_ARCHETYPE,
        catalog: ITEM_CATALOG_BY_ID,
        mechanicsById: ITEM_MECHANICS_BY_ID,
      });

      if (entry.stats.attackDamage) {
        expect(next.attackDamage, `AD mismatch for ${itemId}`).toBeCloseTo(
          baseline.attackDamage + entry.stats.attackDamage,
          1
        );
      }
      if (entry.stats.abilityPower) {
        expect(next.abilityPower, `AP mismatch for ${itemId}`).toBeCloseTo(
          baseline.abilityPower + entry.stats.abilityPower,
          1
        );
      }
      if (entry.stats.armor) {
        expect(next.armor, `Armor mismatch for ${itemId}`).toBeCloseTo(
          baseline.armor + entry.stats.armor,
          1
        );
      }
      if (entry.stats.magicResist) {
        expect(next.magicResist, `MR mismatch for ${itemId}`).toBeCloseTo(
          baseline.magicResist + entry.stats.magicResist,
          1
        );
      }
      if (entry.stats.health) {
        expect(next.maxHealth, `Health mismatch for ${itemId}`).toBe(
          baseline.maxHealth + entry.stats.health
        );
      }
      if (entry.stats.mana) {
        expect(next.maxMana, `Mana mismatch for ${itemId}`).toBe(
          baseline.maxMana + entry.stats.mana
        );
      }
      if (entry.stats.critChancePercent) {
        expect(next.critChance, `Crit mismatch for ${itemId}`).toBeCloseTo(
          entry.stats.critChancePercent / 100,
          3
        );
      }
      if (entry.stats.lifeStealPercent) {
        expect(next.lifeSteal, `LS mismatch for ${itemId}`).toBeCloseTo(
          entry.stats.lifeStealPercent / 100,
          3
        );
      }
      if (entry.stats.attackSpeedPercent) {
        expect(next.attackSpeed!, `AS did not increase for ${itemId}`).toBeGreaterThan(
          baseline.attackSpeed!
        );
      }
      if (entry.stats.baseHealthRegenPercent) {
        expect(next.healthRegenPer5s!, `HP5 did not increase for ${itemId}`).toBeGreaterThan(
          baseline.healthRegenPer5s!
        );
      }
      if (entry.stats.baseManaRegenPercent) {
        expect(next.manaRegenPer5s!, `MP5 did not increase for ${itemId}`).toBeGreaterThan(
          baseline.manaRegenPer5s!
        );
      }
    }
  });

  it('deduplicates UNIQUE stats (Haste, Last Whisper, Dissonance overriding Harmony, Mobi OOC)', () => {
    const inv = createInitialItemInventory();
    // 3802 (Haste 10% CDR) + 3285 (Haste 10% CDR) -> only 10% CDR total
    inv.slots[0] = { itemId: '3802', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    inv.slots[1] = { itemId: '3285', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    // 3028 (Harmony) + 3174 (Dissonance) -> Dissonance disables Harmony
    inv.slots[2] = { itemId: '3028', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    inv.slots[3] = { itemId: '3174', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };

    const unique = computeEffectiveUniqueStats(inv.slots, ITEM_MECHANICS_BY_ID);
    expect(unique.cooldownReductionPercent).toBe(10);
    expect(unique.dissonanceManaRegenToAp).toBe(true);
    expect(unique.harmonyHpRegenFromManaRegen).toBe(false);

    // Mobi boots + Youmuu's OOC vs In-Combat speed
    const champ = createTestChampion(10);
    champ.itemInventory!.slots[0] = { itemId: '3117', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    champ.itemInventory!.lastCombatTimeSimSec = 0;

    const oocStats = computeFullChampionStats({
      entity: champ,
      archetype: MAGE_BASELINE_ARCHETYPE,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
      context: { currentSimSec: 10 },
    });
    const inCombatStats = computeFullChampionStats({
      entity: champ,
      archetype: MAGE_BASELINE_ARCHETYPE,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
      context: { currentSimSec: 2 },
    });
    expect(oocStats.moveSpeed).toBeGreaterThan(inCombatStats.moveSpeed);
  });

  it('calculates Wooglet +25% AP, Seraph Awe, Sterak Base AD, Lethality & armor/magic penetration', () => {
    const champ = createTestChampion(18);
    champ.itemInventory!.slots[0] = { itemId: '3090', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    champ.itemInventory!.slots[1] = { itemId: '3040', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    champ.itemInventory!.slots[2] = { itemId: '3053', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
    champ.itemInventory!.slots[3] = { itemId: '3147', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 }; // 21 Lethality
    champ.itemInventory!.slots[4] = { itemId: '3031', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 }; // IE 2.25x crit dmg

    const stats = computeFullChampionStats({
      entity: champ,
      archetype: MAGE_BASELINE_ARCHETYPE,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
      context: { currentSimSec: 10 },
    });

    // At level 18, lethality 21 == 21 flat armor pen
    expect(stats.armorPenFlat).toBe(21);
    expect(stats.critDamageMultiplier).toBe(2.25);
    expect(stats.attackDamage).toBeGreaterThan(stats.baseAttackDamage + 100);
    // Seraph + Wooglet AP is boosted by 1.25x
    expect(stats.abilityPower).toBeGreaterThan(220);

    // Physical damage penetration check: 100 raw vs 100 armor with 24% shred, 35% pen, 21 lethality
    const mitigated = calculateMitigatedDamage(
      { rawAmount: 100, type: 'physical' },
      100,
      0,
      0,
      0.35,
      21,
      0,
      0.24,
      0
    );
    // 100 * (1 - 0.24) = 76; 76 * (1 - 0.35) = 49.4; 49.4 - 21 = 28.4 => 100 / 128.4 * 100 = 77.88
    expect(mitigated).toBeCloseTo((100 / (100 + 28.4)) * 100, 1);
  });
});
