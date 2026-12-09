import React from 'react';
import { ChampionDefinition } from '@zoonexus/content';
import { ChampionStatsCard } from '../ChampionStatsCard';
import { EntityStats } from '@zoonexus/shared';

interface HudPortraitPanelProps {
  champDef: ChampionDefinition;
  isDead: boolean;
  respawnRemainingSec?: number;
  level: number;
  currentXP: number;
  targetXP: number;
  spellPoints?: number;
  stats?: EntityStats;
}

export const HudPortraitPanel: React.FC<HudPortraitPanelProps> = React.memo(({
  champDef,
  isDead,
  respawnRemainingSec,
  level,
  currentXP,
  targetXP,
  spellPoints,
  stats,
}) => (
  <div className="hud-bottom-left">
    <div className={`champion-portrait-card ${isDead ? 'is-dead' : ''}`}>
      <div className="champion-portrait-frame">
        <img
          src={`/champion_icons/${champDef.id}.png`}
          alt={champDef.name}
          className="champion-portrait-img"
        />
        <img
          src="/hud/hud_portrait_frame.png"
          alt=""
          aria-hidden="true"
          className="hv-portrait-frame-overlay"
        />
        {isDead && (respawnRemainingSec ?? 0) > 0 && (
          <div className="portrait-respawn-overlay" title="Respawning">
            <span>{respawnRemainingSec}</span>
          </div>
        )}
        <div className="portrait-level-badge" title={`Level ${level}`}>
          {level}
        </div>
      </div>
      <div className="champion-progression-info">
        <div className="champion-progression-header">
          <span className="champion-name">{champDef.name}</span>
          <span className="champion-level-label">Level {level}</span>
          {spellPoints !== undefined && spellPoints > 0 && (
            <span className="skill-points-available-badge" title="Unspent Skill Points">
              +{spellPoints} PT
            </span>
          )}
        </div>
        <div className="xp-bar-container" title={`XP: ${currentXP} / ${targetXP}`}>
          <div
            className="xp-bar-fill"
            style={{
              width: `${Math.min(100, Math.max(0, (currentXP / Math.max(1, targetXP)) * 100))}%`,
            }}
          />
        </div>
        <div className="xp-text-detail">
          {currentXP} / {targetXP} XP
        </div>
      </div>
    </div>

    {stats && <ChampionStatsCard stats={stats} />}
  </div>
));
