import React, { useState } from 'react';
import { SpellSlot, SpellSlotSnapshot, getSpellRankValue } from '@zoonexus/shared';
import { AnySpellDefinition } from '@zoonexus/content';
import { formatCooldown } from './shared/formatters';

export interface SpellSlotViewProps {
  slot: SpellSlot;
  spellDef: AnySpellDefinition;
  slotSnapshot?: SpellSlotSnapshot;
  canUpgrade: boolean;
  currentMana: number;
  cooldownReduction?: number;
  isShiftPressed: boolean;
  isPending?: boolean;
  hotkeyLabel?: string;
  onCast?: () => void;
  onUpgrade?: () => void;
  onHoverChange?: (slot: SpellSlot, isHovered: boolean) => void;
}

function formatScaledCd(baseSeconds: number, cdr: number): string {
  const effective = Math.max(0, baseSeconds * (1 - cdr));
  const rounded = Math.round(effective * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
}

export const SpellSlotView: React.FC<SpellSlotViewProps> = React.memo(({
  slot,
  spellDef,
  slotSnapshot,
  canUpgrade,
  currentMana,
  cooldownReduction = 0,
  isShiftPressed,
  isPending = false,
  hotkeyLabel,
  onCast,
  onUpgrade,
  onHoverChange,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const keyLabel = hotkeyLabel ?? slot;

  const rank = slot === 'P' ? 1 : slotSnapshot?.rank ?? 0;
  const currentCooldown = slotSnapshot?.cooldownRemaining ?? 0;
  const charges = slotSnapshot?.charges;
  const maxCharges = slotSnapshot?.maxCharges;
  const hasChargePool = maxCharges !== undefined;
  const hasNoCharges = hasChargePool && (charges ?? 0) <= 0;
  const displayCooldown =
    currentCooldown > 0
      ? currentCooldown
      : hasNoCharges
        ? (slotSnapshot?.rechargeRemaining ?? 0)
        : 0;
  const isOnCooldown = displayCooldown > 0;
  const isPassive = slot === 'P';

  const maxRanks = isPassive ? 0 : slot === 'R' ? 3 : 5;
  const manaCost = isPassive ? 0 : getSpellRankValue(spellDef.manaCost, rank || 1);
  const isOutOfMana = !isPassive && rank > 0 && currentMana < manaCost && !isOnCooldown;
  const isUnlearned = !isPassive && rank === 0;

  const handleClick = () => {
    if (isPassive || isUnlearned || isOnCooldown || hasNoCharges || isOutOfMana) return;
    onCast?.();
  };

  const handleUpgradeClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onUpgrade?.();
  };

  const formatRankArray = (values: number | number[], formatFn?: (v: number) => string) => {
    if (!Array.isArray(values)) {
      return formatFn ? formatFn(values) : values.toString();
    }
    return values.map((val, idx) => {
      const isCurrent = rank === idx + 1;
      const formatted = formatFn ? formatFn(val) : val.toString();
      return (
        <span
          key={idx}
          className={`tooltip-rank-val ${isCurrent ? 'tooltip-rank-active' : ''}`}
        >
          {formatted}
          {idx < values.length - 1 ? ' / ' : ''}
        </span>
      );
    });
  };

  const renderDetailedStats = () => {
    if (spellDef.statRows && spellDef.statRows.length > 0) {
      return (
        <div className="tooltip-detailed-section">
          {spellDef.statRows.map((row) => (
            <div key={row.label} className="tooltip-stat-row">
              <span className="tooltip-stat-label">{row.label}:</span>
              <span className="tooltip-stat-value">{row.value}</span>
            </div>
          ))}
          {!isPassive && (
            <>
              <div className="tooltip-stat-row">
                <span className="tooltip-stat-label">Cost:</span>
                <span className="tooltip-stat-value">{formatRankArray(spellDef.manaCost)} Mana</span>
              </div>
              <div className="tooltip-stat-row">
                <span className="tooltip-stat-label">Cooldown:</span>
                <span className="tooltip-stat-value">
                  {formatRankArray(spellDef.cooldownSeconds, (v) => formatScaledCd(v, cooldownReduction))}s
                  {cooldownReduction > 0 && ` (${Math.round(cooldownReduction * 100)}% CDR)`}
                </span>
              </div>
            </>
          )}
        </div>
      );
    }

    if (isPassive) {
      if (spellDef.castType !== 'passive' || spellDef.passiveKind !== 'on_hit_charm') return null;
      const charmDurations = spellDef.milestones.map((m) => `${m.charmDurationSeconds.toFixed(2)}s`);
      const mrShreds = spellDef.milestones.map((m) => `${Math.round(m.mrShredPercent * 100)}%`);
      const baseDamages = spellDef.milestones.map((m) => m.baseDamage);

      return (
        <div className="tooltip-detailed-section">
          <div className="tooltip-stat-row">
            <span className="tooltip-stat-label">Trigger:</span>
            <span className="tooltip-stat-value">Basic attacks only ({spellDef.cooldownSeconds}s global CD)</span>
          </div>
          <div className="tooltip-stat-row">
            <span className="tooltip-stat-label">Charm Duration:</span>
            <span className="tooltip-stat-value">{charmDurations.join(' / ')}</span>
          </div>
          <div className="tooltip-stat-row">
            <span className="tooltip-stat-label">MR Shred:</span>
            <span className="tooltip-stat-value">{mrShreds.join(' / ')} (for 3.0s)</span>
          </div>
          <div className="tooltip-stat-row">
            <span className="tooltip-stat-label">Base Damage:</span>
            <span className="tooltip-stat-value">
              {baseDamages.join(' / ')} (+{Math.round(spellDef.apRatio * 100)}% AP)
            </span>
          </div>
          <div className="tooltip-stat-row">
            <span className="tooltip-stat-label">Milestones:</span>
            <span className="tooltip-stat-value">Levels 1 / 7 / 13</span>
          </div>
        </div>
      );
    }

    return (
      <div className="tooltip-detailed-section">
        {'baseDamage' in spellDef && spellDef.baseDamage !== undefined && (
          <div className="tooltip-stat-row">
            <span className="tooltip-stat-label">Base Damage:</span>
            <span className="tooltip-stat-value">
              {formatRankArray(spellDef.baseDamage)}
              {'apRatio' in spellDef && spellDef.apRatio ? ` (+${Math.round(spellDef.apRatio * 100)}% AP)` : ''}
              {'bonusAdRatio' in spellDef && spellDef.bonusAdRatio ? ` (+${Math.round(spellDef.bonusAdRatio * 100)}% Bonus AD)` : ''}
            </span>
          </div>
        )}

        {'bonusAttackRange' in spellDef && spellDef.bonusAttackRange !== undefined && (
          <div className="tooltip-stat-row">
            <span className="tooltip-stat-label">Bonus Range:</span>
            <span className="tooltip-stat-value">
              +{formatRankArray(spellDef.bonusAttackRange)} units
            </span>
          </div>
        )}

        {'onHitMaxHpPercent' in spellDef && spellDef.onHitMaxHpPercent !== undefined && (
          <div className="tooltip-stat-row">
            <span className="tooltip-stat-label">On-Hit Damage:</span>
            <span className="tooltip-stat-value">
              {formatRankArray(spellDef.onHitMaxHpPercent, (v) => `${(v * 100).toFixed(2).replace(/\.?0+$/, '')}%`)} Max HP (+1% per 100 AP)
            </span>
          </div>
        )}

        {'slowPercent' in spellDef && spellDef.slowPercent !== undefined && (
          <div className="tooltip-stat-row">
            <span className="tooltip-stat-label">Slow:</span>
            <span className="tooltip-stat-value">
              {formatRankArray(spellDef.slowPercent, (v) => `${Math.round(v * 100)}%`)} decaying over {'slowDurationSeconds' in spellDef ? (spellDef.slowDurationSeconds ?? 2) : 2}s
            </span>
          </div>
        )}

        <div className="tooltip-stat-row">
          <span className="tooltip-stat-label">Cost:</span>
          <span className="tooltip-stat-value">{formatRankArray(spellDef.manaCost)} Mana</span>
        </div>

        <div className="tooltip-stat-row">
          <span className="tooltip-stat-label">Cooldown:</span>
          <span className="tooltip-stat-value">
            {formatRankArray(spellDef.cooldownSeconds, (v) => formatScaledCd(v, cooldownReduction))}s
            {cooldownReduction > 0 && ` (${Math.round(cooldownReduction * 100)}% CDR)`}
          </span>
        </div>

        {'range' in spellDef && spellDef.range !== undefined && (
          <div className="tooltip-stat-row">
            <span className="tooltip-stat-label">Range:</span>
            <span className="tooltip-stat-value">{spellDef.range} units</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={`spell-slot-wrapper ${isPassive ? 'is-passive' : ''} ${isUnlearned ? 'unlearned' : ''} ${isOnCooldown ? 'on-cooldown' : ''} ${isOutOfMana ? 'out-of-mana' : ''} ${isPending ? 'pending-target' : ''}`}
      onClick={handleClick}
    >
      {/* Floating Level-up button */}
      {canUpgrade && (
        <button
          className="spell-upgrade-btn"
          onClick={handleUpgradeClick}
          title={`Upgrade [${slot}] (Ctrl/Alt + ${slot})`}
        >
          <img src="/hud/hud_level_sprout.png" alt="Upgrade" className="spell-upgrade-sprout" />
        </button>
      )}

      {/* Main Spell Icon Container */}
      <div
        className="spell-slot-icon-container"
        onPointerEnter={() => {
          setIsHovered(true);
          onHoverChange?.(slot, true);
        }}
        onPointerLeave={() => {
          setIsHovered(false);
          onHoverChange?.(slot, false);
        }}
      >
        <img
          src={spellDef.icon}
          alt={spellDef.name}
          className="spell-icon-img"
        />

        {/* Charge Count Pill */}
        {hasChargePool && rank > 0 && (
          <span className="spell-charge-badge" title={`${charges ?? 0} / ${maxCharges} charges`}>
            {charges ?? 0}
          </span>
        )}

        {/* Cooldown Overlay */}
        {isOnCooldown && (
          <div className="spell-cooldown-overlay">
            <span className="cooldown-text">{formatCooldown(displayCooldown)}</span>
          </div>
        )}

        {/* Out of Mana Indicator */}
        {isOutOfMana && !isOnCooldown && (
          <div className="spell-oom-overlay">
            <span className="oom-label">OOM</span>
          </div>
        )}

        {/* Slot Hotkey Badge */}
        <span className="spell-key-badge">{keyLabel}</span>

        {/* Mana Cost Tag */}
        {manaCost > 0 && <span className="spell-mana-tag">{manaCost}</span>}
      </div>

      {/* Rank Indicator Dots / Pips */}
      {maxRanks > 0 && (
        <div className="spell-rank-pips">
          {Array.from({ length: maxRanks }, (_, i) => (
            <div
              key={i}
              className={`spell-rank-pip ${i < rank ? 'active' : ''}`}
            />
          ))}
        </div>
      )}

      {/* Rich Tooltip Popover */}
      {isHovered && (
        <div className="spell-tooltip-popover">
          <div className="tooltip-header">
            <div className="tooltip-title-row">
              <span className="tooltip-spell-name">{spellDef.name}</span>
              <span className="tooltip-slot-badge">[{keyLabel}]</span>
            </div>
            <div className="tooltip-cost-cooldown">
              {manaCost > 0 ? (
                <span className="tooltip-cost">{manaCost} Mana</span>
              ) : (
                <span className="tooltip-cost-free">No Cost</span>
              )}
              {isOnCooldown ? (
                <span className="tooltip-cooldown">CD: {displayCooldown.toFixed(1)}s</span>
              ) : (
                <span className="tooltip-cooldown">
                  CD: {formatScaledCd(
                    Array.isArray(spellDef.cooldownSeconds)
                      ? (spellDef.cooldownSeconds[Math.max(0, rank - 1)] ?? spellDef.cooldownSeconds[0] ?? 0)
                      : spellDef.cooldownSeconds,
                    isPassive ? 0 : cooldownReduction
                  )}s
                </span>
              )}
            </div>
          </div>

          <div className="tooltip-body">
            <p className="tooltip-description">
              {isShiftPressed && spellDef.detailedDescription
                ? spellDef.detailedDescription
                : spellDef.description}
            </p>

            {isShiftPressed ? (
              renderDetailedStats()
            ) : (
              <div className="tooltip-shift-hint">
                <span className="shift-key-tag">SHIFT</span>
                <span>Hold to view detailed ratios and scaling</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
