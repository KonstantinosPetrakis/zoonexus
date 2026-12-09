import React from 'react';
import {
  ALTAR_UNLOCK_TIME_SECONDS,
  JUNGLE_INITIAL_SPAWN_SECONDS,
  RELIC_INITIAL_SPAWN_SECONDS,
} from '@zoonexus/shared';
import { ObjectiveHudState } from '../../game/hud_sync';

export function formatObjectiveTimer(sec: number): string {
  const whole = Math.max(0, Math.ceil(sec));
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function renderWellLabel(
  well: ObjectiveHudState['westWell'] | undefined,
  fallbackSec: number
): string {
  if (!well) return formatObjectiveTimer(fallbackSec);
  if (well.state === 'UNLOCKED') return 'Open';
  if (well.state === 'CAPTURING') return 'Active';
  return formatObjectiveTimer(well.lockoutSec);
}

interface ScoreboardObjectivesBarProps {
  objectives?: ObjectiveHudState | null;
  gameTimeSeconds: number;
}

export const ScoreboardObjectivesBar: React.FC<ScoreboardObjectivesBarProps> = ({
  objectives,
  gameTimeSeconds,
}) => {
  const wellFallbackSec = Math.max(0, ALTAR_UNLOCK_TIME_SECONDS - gameTimeSeconds);
  const relicFallbackSec = Math.max(0, RELIC_INITIAL_SPAWN_SECONDS - gameTimeSeconds);
  const bossFallbackSec = Math.max(0, JUNGLE_INITIAL_SPAWN_SECONDS - gameTimeSeconds);

  return (
    <div className="scoreboard-objectives-bar" aria-label="Harvest Valley objectives">
      <span className="scoreboard-objectives-label">Harvest Valley Objectives</span>
      <div className="hv-objectives-strip">
        <div
          className={`hv-obj-pill well-${objectives?.westWell.team ?? 'neutral'} ${objectives?.westWell.state === 'UNLOCKED' || objectives?.westWell.state === 'CAPTURING' ? 'is-ready' : ''}`}
          title="West Harvest Well"
        >
          <span className="hv-obj-dot well" />
          <span className="hv-obj-name">W. Well</span>
          <span className="hv-obj-val">
            {renderWellLabel(objectives?.westWell, wellFallbackSec)}
          </span>
        </div>

        <div
          className={`hv-obj-pill relic ${objectives?.relicState === 'AVAILABLE' ? 'is-ready' : ''}`}
          title="Watering Hole (Center Health Relic)"
        >
          <span className="hv-obj-dot relic" />
          <span className="hv-obj-name">Watering Hole</span>
          <span className="hv-obj-val">
            {objectives?.relicState === 'AVAILABLE'
              ? 'Ready'
              : formatObjectiveTimer(objectives?.relicRespawnSec ?? relicFallbackSec)}
          </span>
        </div>

        <div
          className={`hv-obj-pill boss ${objectives?.bramblehornStatus === 'alive' ? 'is-ready' : ''}`}
          title="Bramblehorn (Crop-Circle Boss Pit)"
        >
          <span className="hv-obj-dot boss" />
          <span className="hv-obj-name">Bramblehorn</span>
          <span className="hv-obj-val">
            {objectives?.bramblehornStatus === 'alive'
              ? 'Alive'
              : formatObjectiveTimer(objectives?.bramblehornRespawnSec ?? bossFallbackSec)}
          </span>
        </div>

        <div
          className={`hv-obj-pill well-${objectives?.eastWell.team ?? 'neutral'} ${objectives?.eastWell.state === 'UNLOCKED' || objectives?.eastWell.state === 'CAPTURING' ? 'is-ready' : ''}`}
          title="East Harvest Well"
        >
          <span className="hv-obj-dot well" />
          <span className="hv-obj-name">E. Well</span>
          <span className="hv-obj-val">
            {renderWellLabel(objectives?.eastWell, wellFallbackSec)}
          </span>
        </div>
      </div>
    </div>
  );
};
