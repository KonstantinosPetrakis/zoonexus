import React from 'react';
import { EngineLoadProgress } from '../game/load_progress';

interface ArenaLoadingOverlayProps {
  progress: EngineLoadProgress;
  isFailed?: boolean;
}

export const ArenaLoadingOverlay: React.FC<ArenaLoadingOverlayProps> = ({
  progress,
  isFailed = false,
}) => {
  if (isFailed) {
    return (
      <div className="arena-loading" role="status">
        <div className="arena-loading-card">
          <div className="arena-loading-title">Harvest Valley could not load.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="arena-loading" role="status" aria-live="polite">
      <div className="arena-loading-card">
        <div className="arena-loading-title">Preparing Harvest Valley</div>
        <div
          className="arena-loading-bar-track"
          role="progressbar"
          aria-valuenow={progress.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={progress.label}
        >
          <div
            className="arena-loading-bar-fill"
            style={{ width: `${progress.percent}%` }}
          />
        </div>
        <div className="arena-loading-meta">
          <span>{progress.label}</span>
          <span className="arena-loading-percent">{progress.percent}%</span>
        </div>
      </div>
    </div>
  );
};
