import React from 'react';
import { EntityStatusEffects } from '@zoonexus/shared';
import { ITEM_CATALOG_BY_ID, resolveEntityStatusBadges } from '@zoonexus/content';

interface StatusBadgesBarProps {
  statusEffects: EntityStatusEffects | null | undefined;
  activeElixir?: { itemId: string; remainingSec: number } | null;
  containerClassName: string;
  itemClassName?: string;
}

/**
 * Shared status/passive badge renderer used by both the player HUD bar and UnitInspectPanel.
 */
export const StatusBadgesBar: React.FC<StatusBadgesBarProps> = React.memo(
  ({ statusEffects, activeElixir, containerClassName, itemClassName }) => {
    const badges = resolveEntityStatusBadges(statusEffects, activeElixir, ITEM_CATALOG_BY_ID);
    if (badges.length === 0) return null;

    return (
      <div className={containerClassName}>
        {badges.map((badge) => (
          <span
            key={badge.key}
            className={`status-badge ${itemClassName ? `${itemClassName} ` : ''}${badge.className}`}
          >
            {badge.label}
            <div className="status-badge-tooltip" role="tooltip">
              <div className="status-badge-tooltip-title">{badge.label}</div>
              <div className="status-badge-tooltip-desc">{badge.title}</div>
            </div>
          </span>
        ))}
      </div>
    );
  }
);
