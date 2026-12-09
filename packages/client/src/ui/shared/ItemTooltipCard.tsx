import React from 'react';
import { ITEM_CATALOG_BY_ID, ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import { EntityInventorySlotSnapshot, resolveEffectiveMechanics } from '@zoonexus/shared';

export interface ItemTooltipCardProps {
  itemId: string;
  slotSnap: EntityInventorySlotSnapshot;
  keyLabel?: string;
  className?: string;
  style?: React.CSSProperties;
}

export const ItemTooltipCard: React.FC<ItemTooltipCardProps> = ({
  itemId,
  slotSnap,
  keyLabel,
  className = 'item-tooltip-popover',
  style,
}) => {
  const entry = ITEM_CATALOG_BY_ID[itemId];
  if (!entry) return null;

  const spec = resolveEffectiveMechanics(itemId, ITEM_MECHANICS_BY_ID);
  const hasActive = Boolean(spec?.active);
  const activeCd = slotSnap.cooldownRemaining;
  const passiveCd = slotSnap.passiveCooldownRemaining ?? 0;

  return (
    <div className={className} style={style}>
      <div className="item-tooltip-head">
        <img src={entry.icon} alt={entry.name} className="item-tooltip-icon" />
        <div className="item-tooltip-title-wrap">
          <div className="item-tooltip-name">
            {entry.name}
            {keyLabel !== undefined && (
              <>
                {' '}
                <span className="item-tooltip-hotkey">[{keyLabel}]</span>
              </>
            )}
          </div>
          <div className="item-tooltip-meta">
            Sell: <strong>{entry.gold.sell * slotSnap.quantity}g</strong>
            {slotSnap.questProgress !== undefined && (
              <span>
                {' • '}Quest: {Math.floor(slotSnap.questProgress)}
                {slotSnap.questCompleted ? ' ✓' : '/500'}
              </span>
            )}
          </div>
        </div>
      </div>

      {entry.plaintext && <div className="item-tooltip-plaintext">{entry.plaintext}</div>}

      <div className="item-tooltip-desc">
        {entry.description.split('\n').map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>

      {(hasActive || passiveCd > 0 || slotSnap.isBuffReady) && (
        <div className="item-tooltip-footer">
          {hasActive && spec?.active && (
            <span>
              {keyLabel !== undefined ? `Active [${keyLabel}] • ` : 'Active • '}
              {activeCd > 0 ? `CD: ${activeCd.toFixed(1)}s` : `CD: ${spec.active.cooldownSeconds}s`}
            </span>
          )}
          {passiveCd > 0 && <span>Passive CD: {passiveCd.toFixed(1)}s</span>}
          {slotSnap.isBuffReady && <span className="item-tooltip-ready">Effect Ready</span>}
        </div>
      )}
    </div>
  );
};
