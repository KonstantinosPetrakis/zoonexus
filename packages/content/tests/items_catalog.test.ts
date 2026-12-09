import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALL_CHAMPION_ROLES,
  ALL_ITEMS,
  getRecommendedGroupsForRole,
  ITEM_CATALOG,
  ITEM_CATALOG_BY_ID,
  ITEM_MECHANICS_BY_ID,
  PASSIVE_ACTIVE_ITEM_IDS,
  PURE_STAT_ITEM_IDS,
  RECOMMENDED_BUILDS_BY_ROLE,
} from '../src';

describe('Harvest Valley Item Catalog & Mechanics Completeness', () => {
  it('loads 161 valid items including Broken Stopwatch (2421) with Arcane Sweeper (3348) excluded', () => {
    expect(ITEM_CATALOG.totalItems).toBe(161);
    expect(ALL_ITEMS).toHaveLength(161);
    expect(ITEM_CATALOG_BY_ID['3348']).toBeUndefined();
    expect(ITEM_CATALOG_BY_ID['2421']?.identicalShoppingWiseItems).toEqual(['2420']);
  });

  it('partitions all 161 items cleanly into 22 pure-stat items and 139 passive/active items', () => {
    expect(PURE_STAT_ITEM_IDS).toHaveLength(22);
    expect(PASSIVE_ACTIVE_ITEM_IDS).toHaveLength(139);

    const catalogIds = Object.keys(ITEM_CATALOG_BY_ID).sort();
    const mechanicIds = Object.keys(ITEM_MECHANICS_BY_ID).sort();
    expect(mechanicIds).toEqual(catalogIds);

    const pureSet = new Set(PURE_STAT_ITEM_IDS);
    for (const id of PASSIVE_ACTIVE_ITEM_IDS) {
      expect(pureSet.has(id)).toBe(false);
    }
  });

  it('has a valid local icon file on disk for every item and no raw template placeholders or lore strings', () => {
    const publicRoot = path.resolve(process.cwd(), 'packages/client/public');
    for (const item of ALL_ITEMS) {
      expect(item.icon).toBe(`/item_icons/${item.id}.png`);
      const iconPath = path.join(publicRoot, item.icon.replace(/^\//, ''));
      expect(fs.existsSync(iconPath), `Missing icon for ${item.id}: ${iconPath}`).toBe(true);
      expect(item.description).not.toMatch(/@[A-Za-z0-9_*]+@/);
      expect(item.description).not.toContain('Void Gates');
      expect(item.description).not.toMatch(/\b(Ionia|Noxus|CLE|Shurelya)\b/);
    }
  });

  it('has valid recipe references and removed deleted icon 3348.png', () => {
    const removedIcon = path.resolve(process.cwd(), 'packages/client/public/item_icons/3348.png');
    expect(fs.existsSync(removedIcon)).toBe(false);

    for (const item of ALL_ITEMS) {
      for (const childId of item.childItemIds) {
        expect(ITEM_CATALOG_BY_ID[childId], `Invalid child ${childId} on ${item.id}`).toBeDefined();
      }
      for (const parentId of item.parentItemIds) {
        expect(ITEM_CATALOG_BY_ID[parentId], `Invalid parent ${parentId} on ${item.id}`).toBeDefined();
      }
    }
  });

  it('defines valid purchasable recommended item builds for every champion class (with and without Smite)', () => {
    for (const role of ALL_CHAMPION_ROLES) {
      const build = RECOMMENDED_BUILDS_BY_ROLE[role];
      expect(build.role).toBe(role);

      for (const smiteEnabled of [false, true]) {
        const groups = getRecommendedGroupsForRole(role, { hasSmite: smiteEnabled });
        expect(groups.map((g) => g.id)).toEqual(['starting', 'early', 'core', 'alternatives']);

        for (const group of groups) {
          expect(group.itemIds.length).toBeGreaterThan(0);
          expect(new Set(group.itemIds).size).toBe(group.itemIds.length);
          for (const itemId of group.itemIds) {
            const entry = ITEM_CATALOG_BY_ID[itemId];
            expect(entry, `Missing recommended item ${itemId} for ${role}/${group.id}`).toBeDefined();
            expect(entry?.gold.purchasable, `Non-purchasable ${itemId} in ${role}/${group.id}`).toBe(true);
          }
        }
      }
    }
  });
});
