import React, { useEffect, useState } from 'react';
import { EntitySnapshot } from '@zoonexus/shared';
import { ITEM_CATALOG_BY_ID } from '@zoonexus/content';
import { StatsGridTabs } from './ChampionStatsCard';
import { HoveredItemTarget, ItemHoverTooltip } from './ItemHoverTooltip';
import { VitalsBar } from './shared/VitalsBar';
import { formatUnitTitle } from './shared/unit_display_names';
import { StatusBadgesBar } from './StatusBadgesBar';

interface UnitInspectPanelProps {
  unit: EntitySnapshot | null;
  onClose: () => void;
}

export const UnitInspectPanel: React.FC<UnitInspectPanelProps> = React.memo(({ unit, onClose }) => {
  const [hoveredItem, setHoveredItem] = useState<HoveredItemTarget | null>(null);

  useEffect(() => {
    setHoveredItem(null);
  }, [unit?.id]);

  if (!unit) return null;

  const hp = unit.health;
  const activeShield = unit.shield && unit.shield.current > 0 ? unit.shield.current : 0;

  return (
    <div
      className="unit-inspect-panel"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseLeave={() => setHoveredItem(null)}
    >
      <div className="unit-inspect-header">
        <div className="unit-inspect-title-row">
          <span className={`unit-inspect-team-dot ${unit.team ?? 'neutral'}`} />
          <strong className="unit-inspect-name">{formatUnitTitle(unit)}</strong>
          {unit.level !== undefined && <span className="unit-inspect-lvl">Lv.{unit.level}</span>}
        </div>
        <button
          type="button"
          className="unit-inspect-close"
          onClick={onClose}
          title="Close Inspector"
        >
          ✕
        </button>
      </div>

      {hp && (
        <div className="unit-inspect-bars">
          <VitalsBar
            kind="health"
            current={hp.current}
            max={hp.max}
            shield={activeShield}
            className="unit-inspect-bar"
          />
          {unit.mana && unit.mana.max > 0 && (
            <VitalsBar
              kind="mana"
              current={unit.mana.current}
              max={unit.mana.max}
              className="unit-inspect-bar"
            />
          )}
        </div>
      )}

      <StatusBadgesBar
        statusEffects={unit.statusEffects}
        activeElixir={unit.activeElixir}
        containerClassName="unit-inspect-statuses"
        itemClassName="unit-inspect-status"
      />

      {unit.inventory && unit.inventory.length > 0 && (
        <div className="unit-inspect-items">
          {unit.inventory.map((slot) => {
            const entry = ITEM_CATALOG_BY_ID[slot.itemId];
            if (!entry) return null;
            return (
              <div
                key={slot.slotIndex}
                className="unit-inspect-item"
                onMouseEnter={(e) =>
                  setHoveredItem({
                    itemId: slot.itemId,
                    slotSnap: slot,
                    anchorRect: e.currentTarget.getBoundingClientRect(),
                  })
                }
                onMouseLeave={() => setHoveredItem(null)}
              >
                <img src={entry.icon} alt={entry.name} />
                {slot.countText && <span>{slot.countText}</span>}
              </div>
            );
          })}
        </div>
      )}

      {unit.stats && <StatsGridTabs stats={unit.stats} compact />}
      {hoveredItem && <ItemHoverTooltip hovered={hoveredItem} />}
    </div>
  );
});
