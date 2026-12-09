import React, { useState } from 'react';
import { SummonerSpellId, SpellSlotSnapshot } from '@zoonexus/shared';
import { SUMMONER_SPELL_REGISTRY } from '@zoonexus/content';
import { hideImageOnError } from './shared/dom_hooks';
import { computeEffectiveSummonerCd, formatCooldown } from './shared/formatters';

export interface SummonerSpellSlotViewProps {
  slot: 'D' | 'F';
  spellId: SummonerSpellId;
  slotSnapshot?: SpellSlotSnapshot;
  summonerCooldownReduction?: number;
  isPending?: boolean;
  hotkeyLabel?: string;
  onCast?: () => void;
  onHoverChange?: (slot: 'D' | 'F', isHovered: boolean) => void;
}

export const SummonerSpellSlotView: React.FC<SummonerSpellSlotViewProps> = React.memo(({
  slot,
  spellId,
  slotSnapshot,
  summonerCooldownReduction = 0,
  isPending = false,
  hotkeyLabel,
  onCast,
  onHoverChange,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const keyLabel = hotkeyLabel ?? slot;
  const def = SUMMONER_SPELL_REGISTRY[spellId];
  const effectiveBaseCd = computeEffectiveSummonerCd(def.cooldownSeconds, summonerCooldownReduction);

  const currentCooldown = slotSnapshot?.cooldownRemaining ?? 0;
  const maxCooldown = slotSnapshot?.maxCooldown ?? def.cooldownSeconds;
  const isOnCooldown = currentCooldown > 0;
  const cooldownFraction = maxCooldown > 0 ? Math.min(1, currentCooldown / maxCooldown) : 0;

  const handleClick = () => {
    if (isOnCooldown) return;
    onCast?.();
  };

  return (
    <div
      className={`spell-slot-wrapper summoner-slot-wrapper ${isOnCooldown ? 'on-cooldown' : ''} ${isPending ? 'pending-target' : ''}`}
      onMouseEnter={() => {
        setIsHovered(true);
        onHoverChange?.(slot, true);
      }}
      onMouseLeave={() => {
        setIsHovered(false);
        onHoverChange?.(slot, false);
      }}
    >
      <div
        className={`spell-slot summoner-spell-slot ${isOnCooldown ? 'cooldown-active' : ''}`}
        onClick={handleClick}
        title={`${def.name} [${keyLabel}]`}
      >
        <img
          src={def.icon}
          alt={def.name}
          className="spell-icon-img"
          onError={hideImageOnError}
        />

        {/* Fallback initial */}
        <span className="spell-name-fallback">{def.name.charAt(0)}</span>

        {/* Cooldown Sweep Overlay */}
        {isOnCooldown && (
          <div className="spell-cooldown-overlay summoner-cooldown-overlay">
            <div
              className="summoner-cooldown-sweep"
              style={{ height: `${cooldownFraction * 100}%` }}
            />
            <span className="cooldown-text">{formatCooldown(currentCooldown)}</span>
          </div>
        )}

        {/* Slot Hotkey Badge */}
        <span className="spell-key-badge">{keyLabel}</span>
      </div>

      {/* Tooltip */}
      {isHovered && (
        <div className="spell-tooltip-popover">
          <div className="tooltip-header">
            <div className="tooltip-title-row">
              <span className="tooltip-spell-name">{def.name}</span>
              <span className="tooltip-slot-badge">[{keyLabel}]</span>
            </div>
            <div className="tooltip-cost-cooldown">
              <span className="tooltip-cost-free">No Cost</span>
              <span className="tooltip-cooldown">
                {isOnCooldown ? `CD: ${currentCooldown.toFixed(1)}s` : `CD: ${effectiveBaseCd}s`}
              </span>
            </div>
          </div>
          <div className="tooltip-body">
            <p className="tooltip-description">{def.description}</p>
          </div>
        </div>
      )}
    </div>
  );
});
