import React from 'react';
import { LocalItemHudState, MultiplayerEngineHandle } from '../../game/multiplayer_engine';
import {
  formatKeyCode,
  getItemCastSlotId,
  PersistedClientSettings,
} from '../../settings/client_settings';
import { ItemSlotView } from '../ItemSlotView';

interface HudInventoryDockProps {
  itemHud: LocalItemHudState;
  gold: number;
  shopLabel: string;
  keyBindings: PersistedClientSettings['keybinds']['bindings'];
  engineHandle: MultiplayerEngineHandle | null;
  onToggleShop: () => void;
}

export const HudInventoryDock: React.FC<HudInventoryDockProps> = React.memo(({
  itemHud,
  gold,
  shopLabel,
  keyBindings,
  engineHandle,
  onToggleShop,
}) => (
  <div className="inventory-card">
    <div className="inventory-grid">
      {[0, 1, 2, 3, 4, 5].map((slotIdx) => {
        const slotSnap = itemHud.inventory.find((s) => s.slotIndex === slotIdx);
        return (
          <ItemSlotView
            key={slotIdx}
            slotIdx={slotIdx}
            slotSnap={slotSnap}
            isPending={itemHud.pendingItemSlot === slotIdx}
            hotkeyLabel={formatKeyCode(keyBindings[getItemCastSlotId(slotIdx)])}
            onActivate={(idx) => engineHandle?.useItem?.(idx, true)}
            onHoverChange={(itemId) => {
              if (itemId) {
                engineHandle?.previewItemRange?.(itemId);
              } else {
                engineHandle?.clearItemRange?.();
              }
            }}
          />
        );
      })}
    </div>
    <button
      type="button"
      className={`gold-display-panel shop-trigger-btn ${itemHud.isOnFountain || itemHud.isDead ? 'can-trade' : ''}`}
      title={`Open Item Shop [${shopLabel}]`}
      onClick={onToggleShop}
    >
      <img src="/hud/hud_gold_pouch_icon.png" alt="" className="gold-pouch-img" />
      <span className="gold-value">{Math.floor(gold)}</span>
      <span className="gold-label">SHOP [{shopLabel}]</span>
    </button>
  </div>
));
