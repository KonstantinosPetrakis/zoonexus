import React from 'react';

export interface VitalsBarProps {
  kind: 'health' | 'mana';
  current: number;
  max: number;
  shield?: number;
  className?: string;
  title?: string;
}

export const VitalsBar: React.FC<VitalsBarProps> = ({
  kind,
  current,
  max,
  shield = 0,
  className = 'bar-container',
  title,
}) => {
  const safeMax = Math.max(1, max);
  const activeShield = kind === 'health' && shield > 0 ? shield : 0;
  const effectiveMax = Math.max(safeMax, current + activeShield);
  const fillPct = Math.max(0, Math.min(100, (current / effectiveMax) * 100));
  const shieldPct =
    activeShield > 0
      ? Math.max(0, Math.min(100 - fillPct, (activeShield / effectiveMax) * 100))
      : 0;

  return (
    <div className={className} title={title}>
      <div
        className={kind === 'health' ? 'bar-health' : 'bar-mana'}
        style={{ width: `${fillPct}%` }}
      />
      {shieldPct > 0 && (
        <div
          className="bar-shield"
          style={{ left: `${fillPct}%`, width: `${shieldPct}%` }}
        />
      )}
      <span className="bar-text">
        {Math.round(current)}
        {activeShield > 0 ? ` (+${Math.round(activeShield)})` : ''} / {Math.round(max)}
      </span>
    </div>
  );
};
