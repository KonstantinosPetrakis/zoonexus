import {
  getEquivalentItemIds,
  InventorySlot,
  ItemCatalogEntry,
} from '@zoonexus/shared';

export interface ShopRecipeTreeNode {
  key: string;
  itemId: string;
  entry: ItemCatalogEntry;
  ownedDirectly: boolean;
  satisfiedByAncestor: boolean;
  children: ShopRecipeTreeNode[];
}

function buildOwnedCountMap(slots: readonly (InventorySlot | null)[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const slot of slots) {
    if (!slot) continue;
    const qty = Math.max(1, slot.quantity);
    counts.set(slot.itemId, (counts.get(slot.itemId) ?? 0) + qty);
  }
  return counts;
}

function consumeOwnedMatch(
  itemId: string,
  remainingOwned: Map<string, number>,
  catalog: Readonly<Record<string, ItemCatalogEntry>>
): boolean {
  for (const candidateId of getEquivalentItemIds(itemId, catalog)) {
    const count = remainingOwned.get(candidateId) ?? 0;
    if (count > 0) {
      remainingOwned.set(candidateId, count - 1);
      return true;
    }
  }
  return false;
}

function buildTreeNode(
  itemId: string,
  key: string,
  ancestorSatisfied: boolean,
  remainingOwned: Map<string, number>,
  catalog: Readonly<Record<string, ItemCatalogEntry>>,
  depth: number,
  maxDepth: number
): ShopRecipeTreeNode | null {
  const entry = catalog[itemId];
  if (!entry || depth > maxDepth) return null;

  const ownedDirectly = !ancestorSatisfied && consumeOwnedMatch(itemId, remainingOwned, catalog);
  const childAncestorSatisfied = ancestorSatisfied || ownedDirectly;

  // Match highest-gold child components first (matching shop_math discount allocation)
  // while preserving original childItemIds order for visual display.
  const childNodes: (ShopRecipeTreeNode | null)[] = Array.from(
    { length: entry.childItemIds.length },
    () => null
  );
  const evalOrder = entry.childItemIds
    .map((cid, idx) => ({ idx, cost: catalog[cid]?.gold.total ?? 0 }))
    .sort((a, b) => b.cost - a.cost);

  for (const { idx } of evalOrder) {
    const cid = entry.childItemIds[idx]!;
    childNodes[idx] = buildTreeNode(
      cid,
      `${key}/${idx}:${cid}`,
      childAncestorSatisfied,
      remainingOwned,
      catalog,
      depth + 1,
      maxDepth
    );
  }

  return {
    key,
    itemId,
    entry,
    ownedDirectly,
    satisfiedByAncestor: ancestorSatisfied,
    children: childNodes.filter((c): c is ShopRecipeTreeNode => c !== null),
  };
}

/**
 * Recursively constructs the "Builds From" recipe tree for an item while accurately allocating
 * owned inventory stacks across components without double-counting shared items.
 */
export function buildShopRecipeTree(
  rootItemId: string,
  currentSlots: readonly (InventorySlot | null)[],
  catalog: Readonly<Record<string, ItemCatalogEntry>>,
  maxDepth = 5
): ShopRecipeTreeNode | null {
  const remainingOwned = buildOwnedCountMap(currentSlots);
  return buildTreeNode(rootItemId, `root:${rootItemId}`, false, remainingOwned, catalog, 0, maxDepth);
}
