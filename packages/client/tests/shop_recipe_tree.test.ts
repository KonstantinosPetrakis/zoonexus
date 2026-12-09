import { describe, expect, it } from 'vitest';
import { ITEM_CATALOG_BY_ID } from '@zoonexus/content';
import { InventorySlot, MAX_ITEM_SLOTS } from '@zoonexus/shared';
import { buildShopRecipeTree } from '../src/ui/shop_recipe_tree';

function makeSlots(itemIds: string[]): (InventorySlot | null)[] {
  const slots: (InventorySlot | null)[] = Array.from({ length: MAX_ITEM_SLOTS }, () => null);
  itemIds.forEach((itemId, idx) => {
    slots[idx] = { itemId, quantity: 1, cooldownRemaining: 0, maxCooldown: 0 };
  });
  return slots;
}

describe('buildShopRecipeTree', () => {
  it('builds multi-level recursive recipe tree down to base components', () => {
    const tree = buildShopRecipeTree('3078', makeSlots([]), ITEM_CATALOG_BY_ID);
    expect(tree).not.toBeNull();
    expect(tree?.itemId).toBe('3078');
    expect(tree?.children.map((c) => c.itemId)).toEqual(ITEM_CATALOG_BY_ID['3078'].childItemIds);

    const componentBranch = tree?.children.find((c) => c.itemId === '3044');
    expect(componentBranch?.children.map((c) => c.itemId)).toEqual(
      ITEM_CATALOG_BY_ID['3044'].childItemIds
    );
  });

  it('allocates owned components without double-counting shared base items and covers descendants', () => {
    // 3101 builds from two 1042 items; owning 1x 1042 should only mark one 1042 node owned
    const oneOwnedTree = buildShopRecipeTree('3101', makeSlots(['1042']), ITEM_CATALOG_BY_ID);
    const ownedMatches = oneOwnedTree?.children.filter((c) => c.ownedDirectly) ?? [];
    expect(ownedMatches).toHaveLength(1);

    // Owning 3044 inside 3078 marks 3044 ownedDirectly and its children satisfiedByAncestor
    const parentOwnedTree = buildShopRecipeTree('3078', makeSlots(['3044']), ITEM_CATALOG_BY_ID);
    const ownedBranch = parentOwnedTree?.children.find((c) => c.itemId === '3044');
    expect(ownedBranch?.ownedDirectly).toBe(true);
    expect(ownedBranch?.children.every((c) => c.satisfiedByAncestor)).toBe(true);
  });

  it('recognizes 2421 as satisfying 2420 in recipe tree', () => {
    const tree = buildShopRecipeTree('3193', makeSlots(['2421']), ITEM_CATALOG_BY_ID);
    const targetNode = tree?.children.find((c) => c.itemId === '2420');
    expect(targetNode?.ownedDirectly).toBe(true);
  });
});
