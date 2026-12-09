import React from 'react';
import {
  InventorySlot,
  ItemCatalogEntry,
  ItemMechanicsSpec,
  PurchasePlanResult,
} from '@zoonexus/shared';
import { ITEM_CATALOG_BY_ID } from '@zoonexus/content';
import { ShopBuildsIntoList, ShopRecipeTree } from '../ShopRecipeTree';
import type { ShopRecipeTreeNode } from '../shop_recipe_tree';

interface ShopDetailInspectorProps {
  selectedEntry?: ItemCatalogEntry;
  selectedSpec?: ItemMechanicsSpec;
  selectedRecipeTree: ShopRecipeTreeNode | null;
  selectedNetCost: number;
  selectedRealPlan: PurchasePlanResult | null;
  ownedItemIds: ReadonlySet<string>;
  slotsArray: readonly (InventorySlot | null)[];
  selectedOwnedSlotIdx: number | null;
  canTransact: boolean;
  getNetCost: (itemId: string) => number;
  computeRealPlan: (itemId: string) => PurchasePlanResult;
  onSelectItem: (itemId: string) => void;
  onBuyItem: (itemId: string) => void;
  onSellItem: (slotIndex: number) => void;
  onClearOwnedSlotIdx: () => void;
}

export const ShopDetailInspector: React.FC<ShopDetailInspectorProps> = ({
  selectedEntry,
  selectedSpec,
  selectedRecipeTree,
  selectedNetCost,
  selectedRealPlan,
  ownedItemIds,
  slotsArray,
  selectedOwnedSlotIdx,
  canTransact,
  getNetCost,
  computeRealPlan,
  onSelectItem,
  onBuyItem,
  onSellItem,
  onClearOwnedSlotIdx,
}) => {
  if (!selectedEntry) {
    return (
      <aside className="shop-detail-pane">
        <div className="shop-empty-hint">Select an item to inspect details.</div>
      </aside>
    );
  }

  const directIdx =
    selectedOwnedSlotIdx !== null && slotsArray[selectedOwnedSlotIdx]?.itemId === selectedEntry.id
      ? selectedOwnedSlotIdx
      : slotsArray.findIndex((s) => s?.itemId === selectedEntry.id);
  const sellSlot = directIdx >= 0 ? slotsArray[directIdx] : null;
  const sellEntry = sellSlot ? ITEM_CATALOG_BY_ID[sellSlot.itemId] : undefined;
  const sellRefund = sellEntry && sellSlot ? sellEntry.gold.sell * sellSlot.quantity : 0;

  return (
    <aside className="shop-detail-pane">
      <div className="shop-detail-head">
        <img src={selectedEntry.icon} alt={selectedEntry.name} className="shop-detail-icon" />
        <div>
          <div className="shop-detail-name">{selectedEntry.name}</div>
          <div className="shop-detail-plaintext">{selectedEntry.plaintext}</div>
          <div className="shop-detail-costs">
            Cost: <strong>{selectedNetCost}g</strong>
            {selectedNetCost < selectedEntry.gold.total && (
              <span className="shop-price-discount"> (Base {selectedEntry.gold.total}g)</span>
            )}
            {' • '}Sell: {selectedEntry.gold.sell}g
          </div>
        </div>
      </div>

      <div className="shop-detail-desc">
        {selectedEntry.description.split('\n').map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>

      {selectedSpec?.active && (
        <div className="shop-detail-active-note">
          Active Hotkey: Use slot key [1–6] (CD: {selectedSpec.active.cooldownSeconds}s)
        </div>
      )}

      {selectedRecipeTree && (
        <div className="shop-recipe-section">
          <div className="shop-recipe-label">Builds From (Click to inspect, Double-click to buy):</div>
          <ShopRecipeTree
            rootNode={selectedRecipeTree}
            selectedItemId={selectedEntry.id}
            canTransact={canTransact}
            computeNetCost={getNetCost}
            computeRealPlan={computeRealPlan}
            onSelectItem={onSelectItem}
            onBuyItem={onBuyItem}
          />
        </div>
      )}

      {selectedEntry.parentItemIds.length > 0 && (
        <div className="shop-recipe-section">
          <div className="shop-recipe-label">Builds Into (Click to inspect, Double-click to buy):</div>
          <ShopBuildsIntoList
            parentItemIds={selectedEntry.parentItemIds}
            ownedItemIds={ownedItemIds}
            selectedItemId={selectedEntry.id}
            canTransact={canTransact}
            computeNetCost={getNetCost}
            computeRealPlan={computeRealPlan}
            onSelectItem={onSelectItem}
            onBuyItem={onBuyItem}
          />
        </div>
      )}

      <div className="shop-buy-footer">
        {!canTransact && <div className="shop-buy-warning">Return to spawn to buy or sell.</div>}
        {canTransact && selectedRealPlan && !selectedRealPlan.ok && (
          <div className="shop-buy-warning">{selectedRealPlan.reason}</div>
        )}
        <button
          type="button"
          className="shop-btn-buy"
          disabled={!canTransact || !selectedRealPlan?.ok}
          onClick={() => onBuyItem(selectedEntry.id)}
        >
          Purchase ({selectedNetCost}g)
        </button>
        <button
          type="button"
          className="shop-btn-sell"
          disabled={!canTransact || !sellSlot || !sellEntry}
          onClick={() => {
            if (directIdx >= 0) {
              onSellItem(directIdx);
              onClearOwnedSlotIdx();
            }
          }}
        >
          {sellEntry ? `Sell (+${sellRefund}g)` : 'Sell (Not Owned)'}
        </button>
      </div>
    </aside>
  );
};
