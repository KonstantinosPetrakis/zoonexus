import React from 'react';
import { PlayerLocationInfo } from '@zoonexus/shared';
import { LocalCombatHudState } from '../../game/hud_sync';
import { formatGameTime } from '../shared/formatters';

interface HudTopBarProps {
  localTeam: 'blue' | 'red';
  showTeamAndPosition: boolean;
  cameraLockLabel: string;
  cameraLocked: boolean;
  scoreboardLabel: string;
  isFullscreen: boolean;
  gameTimeSeconds: number;
  combatStats: LocalCombatHudState;
  location: (PlayerLocationInfo & { x: number; z: number }) | null;
  onToggleScoreboard: () => void;
  onToggleFullscreen: () => void;
  onOpenSettings: () => void;
}

export const HudTopBar: React.FC<HudTopBarProps> = React.memo(({
  localTeam,
  showTeamAndPosition,
  cameraLockLabel,
  cameraLocked,
  scoreboardLabel,
  isFullscreen,
  gameTimeSeconds,
  combatStats,
  location,
  onToggleScoreboard,
  onToggleFullscreen,
  onOpenSettings,
}) => (
  <div className="hud-header">
    <div className="hud-header-left">
      {showTeamAndPosition && (
        <div className="badge hv-sign-plaque hv-team-plaque">
          <strong className="hv-brand">ZOONEXUS</strong>
          <span className="hv-plaque-sep">•</span>
          <span className="hv-team-label">{localTeam === 'blue' ? 'BLUE TEAM' : 'RED TEAM'}</span>
        </div>
      )}

      <div
        className="badge hv-sign-plaque camera-status-badge"
        title={`Toggle Camera Lock [${cameraLockLabel}]`}
      >
        <span className="hv-key-pill">{cameraLockLabel}</span>
        <span>{cameraLocked ? 'Locked' : 'Free Camera'}</span>
      </div>

      <div className="hv-top-actions">
        <button
          type="button"
          onClick={onToggleScoreboard}
          className="badge btn-fullscreen-toggle hv-action-btn"
          title={`Toggle Champions & Loadouts [${scoreboardLabel}]`}
        >
          [{scoreboardLabel}] Champions
        </button>

        <button
          type="button"
          onClick={onToggleFullscreen}
          className="badge btn-fullscreen-toggle hv-action-btn"
          title="Toggle True Fullscreen Mode"
        >
          {isFullscreen ? 'Exit Fullscreen' : '⛶ Fullscreen'}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="badge btn-fullscreen-toggle hv-action-btn"
          title="Open Settings [Esc]"
        >
          ⚙ Settings
        </button>
      </div>
    </div>

    <div className="hud-header-center">
      <div className="badge hv-sign-plaque game-clock-badge">
        <span className="hv-clock-time">{formatGameTime(gameTimeSeconds)}</span>
      </div>
    </div>

    <div className="hud-header-right">
      <div
        className="hv-sign-plaque player-combat-stats-badge"
        aria-label="Player KDA and Creep Score"
      >
        <div
          className="combat-stat-group"
          title={`Kills: ${combatStats.kills} • Deaths: ${combatStats.deaths} • Assists: ${combatStats.assists}`}
        >
          <span className="combat-stat-icon" aria-hidden="true">⚔</span>
          <span className="combat-stat-kda">
            <span className="kda-k">{combatStats.kills}</span>
            <span className="kda-sep">/</span>
            <span className="kda-d">{combatStats.deaths}</span>
            <span className="kda-sep">/</span>
            <span className="kda-a">{combatStats.assists}</span>
          </span>
          <span className="combat-stat-label">KDA</span>
        </div>
        <span className="combat-stat-divider" aria-hidden="true" />
        <div
          className="combat-stat-group"
          title={`Minions: ${combatStats.minionKills} • Monsters: ${combatStats.monsterKills}`}
        >
          <span className="combat-stat-icon" aria-hidden="true">🌾</span>
          <span className="combat-stat-cs">
            {combatStats.minionKills + combatStats.monsterKills}
          </span>
          <span className="combat-stat-label">CS</span>
        </div>
      </div>

      {showTeamAndPosition && (
        <div className="hv-sign-plaque location-caption-badge">
          <div className="location-badge-top">
            <span className="location-name">{location ? location.areaName : 'Spawning...'}</span>
            <span className="location-floor">Floor {location ? location.floor : 3}</span>
          </div>
          <div className="location-badge-coords">
            <span>Elev <strong>{location ? location.elevation.toFixed(1) : '6.0'}m</strong></span>
            <span className="bullet">•</span>
            <span>
              ({location ? location.x.toFixed(1) : '0.0'}, {location ? location.z.toFixed(1) : '0.0'})
            </span>
            {location?.isOnRamp && <span className="ramp-indicator">RAMP</span>}
          </div>
        </div>
      )}
    </div>
  </div>
));
