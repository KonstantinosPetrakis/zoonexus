import React, { useState } from 'react';
import { EntityInventorySlotSnapshot, resolveEffectiveMechanics } from '@zoonexus/shared';
import { ITEM_CATALOG_BY_ID, ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import { formatCooldown } from './shared/formatters';
import { ItemTooltipCard } from './shared/ItemTooltipCard';

export interface ItemSlotViewProps {
  slotIdx: number;
  slotSnap?: EntityInventorySlotSnapshot;
  isPending: boolean;
  hotkeyLabel?: string;
  onActivate?: (slotIdx: number) => void;
  onHoverChange?: (itemId: string | null) => void;
}

export const ItemSlotView: React.FC<ItemSlotViewProps> = React.memo(({
  slotIdx,
  slotSnap,
  isPending,
  hotkeyLabel,
  onActivate,
  onHoverChange,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const keyLabel = hotkeyLabel ?? String(slotIdx + 1);

  const entry = slotSnap ? ITEM_CATALOG_BY_ID[slotSnap.itemId] : undefined;
  const spec = slotSnap ? resolveEffectiveMechanics(slotSnap.itemId, ITEM_MECHANICS_BY_ID) : undefined;
  const hasActive = Boolean(spec?.active);

  const activeCd = slotSnap?.cooldownRemaining ?? 0;
  const passiveCd = slotSnap?.passiveCooldownRemaining ?? 0;
  const isActiveCd = activeCd > 0;
  const isPassiveCd = !isActiveCd && passiveCd > 0;
  const displayCd = isActiveCd ? activeCd : passiveCd;

  return (
    <div
      className={`item-slot ${entry ? 'occupied' : ''} ${hasActive ? 'activatable' : ''} ${isActiveCd ? 'on-cooldown' : ''} ${isPending ? 'pending-target' : ''} ${slotSnap?.isBuffReady ? 'buff-ready' : ''}`}
      onPointerEnter={() => {
        setIsHovered(true);
        onHoverChange?.(entry ? entry.id : null);
      }}
      onPointerLeave={() => {
        setIsHovered(false);
        onHoverChange?.(null);
      }}
      onClick={() => {
        if (hasActive && !isActiveCd) {
          onActivate?.(slotIdx);
        }
      }}
    >
      {entry && <img src={entry.icon} alt={entry.name} className="item-slot-img" />}

      {slotSnap?.countText && (
        <span className="item-slot-count">{slotSnap.countText}</span>
      )}

      {(isActiveCd || isPassiveCd) && (
        <div className={`item-slot-cd-overlay ${isPassiveCd ? 'passive-cd' : ''}`}>
          <span>{formatCooldown(displayCd)}</span>
        </div>
      )}

      <span className="item-slot-key">{keyLabel}</span>

      {isHovered && entry && slotSnap && (
        <ItemTooltipCard itemId={slotSnap.itemId} slotSnap={slotSnap} keyLabel={keyLabel} />
      )}
    </div>
  );
});
