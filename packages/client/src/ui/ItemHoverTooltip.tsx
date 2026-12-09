import React from 'react';
import { EntityInventorySlotSnapshot, resolveEffectiveMechanics } from '@zoonexus/shared';
import { ITEM_CATALOG_BY_ID, ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import { computeTooltipPosition } from './ShopRecipeTree';

export interface HoveredItemTarget {
  itemId: string;
  slotSnap?: EntityInventorySlotSnapshot;
  elixirRemainingSec?: number;
  anchorRect: DOMRect;
}

export const ItemHoverTooltip: React.FC<{
  hovered: HoveredItemTarget;
  className?: string;
}> = ({ hovered, className }) => {
  const entry = ITEM_CATALOG_BY_ID[hovered.itemId];
  if (!entry) return null;

  const spec = resolveEffectiveMechanics(entry.id, ITEM_MECHANICS_BY_ID);
  const snap = hovered.slotSnap;
  const pos = computeTooltipPosition(hovered.anchorRect, 280, 290);

  return (
    <div
      className={className ? `shop-hover-tooltip ${className}` : 'shop-hover-tooltip'}
      style={{ top: `${pos.top}px`, left: `${pos.left}px`, width: '280px' }}
    >
      <div className="shop-hover-tooltip-head">
        <img src={entry.icon} alt={entry.name} className="shop-hover-tooltip-icon" />
        <div className="shop-hover-tooltip-meta">
          <div className="shop-hover-tooltip-name">{entry.name}</div>
          <div className="shop-hover-tooltip-cost">
            Cost: <strong>{entry.gold.total}g</strong> • Sell: {entry.gold.sell}g
          </div>
        </div>
      </div>

      {entry.plaintext && <div className="shop-hover-tooltip-plaintext">{entry.plaintext}</div>}

      <div className="shop-hover-tooltip-desc">
        {entry.description.split('\n').map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>

      {spec?.active && (
        <div className="shop-hover-tooltip-active">
          Active • CD: {spec.active.cooldownSeconds}s
        </div>
      )}

      {snap?.questProgress !== undefined && (
        <div className="shop-hover-tooltip-active">
          Quest Progress: {Math.floor(snap.questProgress)}
          {snap.questCompleted ? ' ✓' : '/500'}
        </div>
      )}

      {hovered.elixirRemainingSec !== undefined && (
        <div className="shop-hover-tooltip-active">
          Active Elixir • {Math.ceil(hovered.elixirRemainingSec)}s remaining
        </div>
      )}
    </div>
  );
};
