import React, { useState } from 'react';
import { EntityStats } from '@zoonexus/shared';
import { StatIconKind, StatSvgIcon } from './icons/StatSvgIcon';

type StatsTabId = 'primary' | 'secondary';

interface StatCellConfig {
  id: StatIconKind;
  value: string;
  label: string;
  detail?: string;
}

export const StatsGridTabs: React.FC<{ stats: EntityStats; compact?: boolean }> = React.memo(
  ({ stats, compact = false }) => {
    const [activeTab, setActiveTab] = useState<StatsTabId>('primary');
    const [hoveredStat, setHoveredStat] = useState<StatCellConfig | null>(null);

    const vampPct = Math.round(((stats.omnivamp ?? 0) + (stats.spellVamp ?? 0)) * 100);
    const summonerCdrPct = Math.round((stats.summonerCooldownReduction ?? 0) * 100);

    const primaryCells: readonly StatCellConfig[] = [
      { id: 'ad', value: `${Math.round(stats.attackDamage)}`, label: 'Attack Damage' },
      { id: 'ap', value: `${Math.round(stats.abilityPower)}`, label: 'Ability Power' },
      { id: 'armor', value: `${Math.round(stats.armor)}`, label: 'Armor' },
      { id: 'mr', value: `${Math.round(stats.magicResist)}`, label: 'Magic Resist' },
      {
        id: 'as',
        value: stats.attackSpeed !== undefined ? stats.attackSpeed.toFixed(2) : '—',
        label: 'Attack Speed',
      },
      {
        id: 'cdr',
        value: `${Math.round((stats.cooldownReduction ?? 0) * 100)}%`,
        label: 'Cooldown Reduction',
        detail: `Summoner CDR: ${summonerCdrPct}%`,
      },
      { id: 'crit', value: `${Math.round((stats.critChance ?? 0) * 100)}%`, label: 'Critical Chance' },
      { id: 'ms', value: `${Math.round(stats.moveSpeed)}`, label: 'Move Speed' },
    ];

    const secondaryCells: readonly StatCellConfig[] = [
      {
        id: 'range',
        value: stats.attackRange !== undefined ? `${Math.round(stats.attackRange)}` : '—',
        label: 'Attack Range',
      },
      { id: 'critDmg', value: `${Math.round((stats.critDamageMultiplier ?? 2) * 100)}%`, label: 'Critical Damage' },
      {
        id: 'armorPen',
        value: `${Math.round(stats.armorPenFlat ?? 0)}/${Math.round((stats.armorPenPercent ?? 0) * 100)}%`,
        label: 'Armor Penetration',
        detail: 'Lethality / % Armor Pen',
      },
      {
        id: 'magicPen',
        value: `${Math.round(stats.magicPenFlat ?? 0)}/${Math.round((stats.magicPenPercent ?? 0) * 100)}%`,
        label: 'Magic Penetration',
        detail: 'Flat / % Magic Pen',
      },
      { id: 'lifeSteal', value: `${Math.round((stats.lifeSteal ?? 0) * 100)}%`, label: 'Life Steal' },
      { id: 'vamp', value: `${vampPct}%`, label: 'Omnivamp / Spell Vamp' },
      { id: 'tenacity', value: `${Math.round((stats.tenacity ?? 0) * 100)}%`, label: 'Tenacity' },
      { id: 'hsp', value: `${Math.round((stats.healAndShieldPower ?? 0) * 100)}%`, label: 'Heal & Shield Power' },
      { id: 'hp5', value: (stats.healthRegenPer5s ?? 0).toFixed(1), label: 'HP Regen / 5s' },
      { id: 'mp5', value: (stats.manaRegenPer5s ?? 0).toFixed(1), label: 'Mana Regen / 5s' },
    ];

    const activeCells = activeTab === 'primary' ? primaryCells : secondaryCells;

    return (
      <div className={`champion-stats-card ${compact ? 'compact' : ''}`}>
        {hoveredStat && (
          <div className="champion-stat-tooltip">
            <StatSvgIcon kind={hoveredStat.id} />
            <span className="champion-stat-tooltip-label">{hoveredStat.label}:</span>
            <strong className="champion-stat-tooltip-val">{hoveredStat.value}</strong>
            {hoveredStat.detail && (
              <span className="champion-stat-tooltip-detail">({hoveredStat.detail})</span>
            )}
          </div>
        )}

        <div className="champion-stats-tabs" role="tablist" aria-label="Unit stats tabs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'primary'}
            className={`champion-stats-tab ${activeTab === 'primary' ? 'active' : ''}`}
            onClick={() => setActiveTab('primary')}
          >
            Primary
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'secondary'}
            className={`champion-stats-tab ${activeTab === 'secondary' ? 'active' : ''}`}
            onClick={() => setActiveTab('secondary')}
          >
            Secondary
          </button>
        </div>

        <div className="champion-stats-grid" role="tabpanel">
          {activeCells.map((cell) => (
            <div
              key={cell.id}
              className="stat-cell"
              title={`${cell.label}: ${cell.value}${cell.detail ? ` (${cell.detail})` : ''}`}
              onMouseEnter={() => setHoveredStat(cell)}
              onMouseLeave={() => setHoveredStat(null)}
            >
              <StatSvgIcon kind={cell.id} />
              <span className="stat-value">{cell.value}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
);

export const ChampionStatsCard: React.FC<{ stats: EntityStats }> = React.memo(({ stats }) => (
  <StatsGridTabs stats={stats} />
));
