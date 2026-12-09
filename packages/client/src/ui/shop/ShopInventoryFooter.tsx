import React from 'react';
import { EntitySnapshot, InventorySlot } from '@zoonexus/shared';
import { ITEM_CATALOG_BY_ID } from '@zoonexus/content';
import { HoveredItemTarget } from '../ItemHoverTooltip';

interface ShopInventoryFooterProps {
  slotsArray: readonly (InventorySlot | null)[];
  activeElixir: EntitySnapshot['activeElixir'] | null;
  selectedOwnedSlotIdx: number | null;
  canTransact: boolean;
  onSelectOwnedSlot: (slotIdx: number, itemId: string) => void;
  onSellItem: (slotIdx: number) => void;
  onHoverChange: (hovered: HoveredItemTarget | null) => void;
}

export const ShopInventoryFooter: React.FC<ShopInventoryFooterProps> = ({
  slotsArray,
  activeElixir,
  selectedOwnedSlotIdx,
  canTransact,
  onSelectOwnedSlot,
  onSellItem,
  onHoverChange,
}) => (
  <footer className="shop-inventory-bar">
    <span className="shop-inventory-label">INVENTORY (Right-click or Sell):</span>
    <div className="shop-owned-slots">
      {[0, 1, 2, 3, 4, 5].map((idx) => {
        const slot = slotsArray[idx];
        const entry = slot ? ITEM_CATALOG_BY_ID[slot.itemId] : undefined;
        return (
          <div
            key={idx}
            className={`shop-owned-slot ${entry ? 'occupied' : ''} ${selectedOwnedSlotIdx === idx && entry ? 'selected' : ''}`}
            onContextMenu={(e) => {
              e.preventDefault();
              if (entry && canTransact) onSellItem(idx);
            }}
          >
            <span className="shop-owned-key">{idx + 1}</span>
            {entry && slot ? (
              <>
                <img
                  src={entry.icon}
                  alt={entry.name}
                  onClick={() => onSelectOwnedSlot(idx, entry.id)}
                  onMouseEnter={(e) =>
                    onHoverChange({
                      itemId: entry.id,
                      anchorRect: e.currentTarget.getBoundingClientRect(),
                    })
                  }
                  onMouseLeave={() => onHoverChange(null)}
                />
                {slot.quantity > 1 && <span className="shop-owned-count">x{slot.quantity}</span>}
                {slot.charges !== undefined && (
                  <span className="shop-owned-count">{slot.charges}</span>
                )}
                <button
                  type="button"
                  className="shop-sell-mini"
                  disabled={!canTransact}
                  onClick={() => onSellItem(idx)}
                >
                  +{entry.gold.sell * slot.quantity}g
                </button>
              </>
            ) : (
              <span className="shop-owned-empty">Empty</span>
            )}
          </div>
        );
      })}
    </div>
    {activeElixir && ITEM_CATALOG_BY_ID[activeElixir.itemId] && (
      <div
        className="shop-active-elixir-pill"
        onMouseEnter={(e) =>
          onHoverChange({
            itemId: activeElixir.itemId,
            elixirRemainingSec: activeElixir.remainingSec,
            anchorRect: e.currentTarget.getBoundingClientRect(),
          })
        }
        onMouseLeave={() => onHoverChange(null)}
      >
        <img
          src={ITEM_CATALOG_BY_ID[activeElixir.itemId]!.icon}
          alt={ITEM_CATALOG_BY_ID[activeElixir.itemId]!.name}
        />
        <span>
          {ITEM_CATALOG_BY_ID[activeElixir.itemId]!.name} ({Math.ceil(activeElixir.remainingSec)}s)
        </span>
      </div>
    )}
  </footer>
);
