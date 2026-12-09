import rawCatalog from '../../data/harvest_valley_items.json';
import { ItemCatalogEntry, ItemCatalogFile } from './types';

export const ITEM_CATALOG: ItemCatalogFile = {
  totalItems: rawCatalog.totalItems,
  items: rawCatalog.items,
};

export const ITEM_CATALOG_BY_ID: Readonly<Record<string, ItemCatalogEntry>> = ITEM_CATALOG.items;

export const ALL_ITEMS: readonly ItemCatalogEntry[] = Object.values(ITEM_CATALOG_BY_ID).sort(
  (a, b) => a.gold.total - b.gold.total || a.id.localeCompare(b.id)
);

export const PURCHASABLE_ITEMS: readonly ItemCatalogEntry[] = ALL_ITEMS.filter(
  (item) => item.gold.purchasable
);

export function getItemById(itemId: string): ItemCatalogEntry | undefined {
  return ITEM_CATALOG_BY_ID[itemId];
}
