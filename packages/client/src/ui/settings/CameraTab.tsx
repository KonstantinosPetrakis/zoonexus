import React from 'react';
import {
  DEFAULT_CAMERA_PAN_SPEED,
  MAX_CAMERA_PAN_SPEED,
  MIN_CAMERA_PAN_SPEED,
  setCameraSettings,
} from '../../settings/client_settings';

interface CameraTabProps {
  panSpeed: number;
}

export const CameraTab: React.FC<CameraTabProps> = ({ panSpeed }) => {
  const panSpeedPct = Math.round((panSpeed / DEFAULT_CAMERA_PAN_SPEED) * 100);

  return (
    <div className="settings-section">
      <h3 className="settings-section-title">Cursor & Camera Pan Speed</h3>
      <p className="settings-section-desc">
        Controls edge-scrolling, arrow-key camera speed, and middle-mouse drag speed.
      </p>

      <div className="settings-slider-card">
        <div className="settings-slider-header">
          <label htmlFor="settings-pan-speed" className="settings-row-label">
            Camera Scroll / Cursor Speed
          </label>
          <span className="settings-slider-value">
            {panSpeed} m/s ({panSpeedPct}%)
          </span>
        </div>
        <input
          id="settings-pan-speed"
          type="range"
          min={MIN_CAMERA_PAN_SPEED}
          max={MAX_CAMERA_PAN_SPEED}
          step={1}
          value={panSpeed}
          onChange={(e) => setCameraSettings({ panSpeed: Number(e.target.value) })}
          className="settings-range-input"
        />
        <div className="settings-range-ticks">
          <span>Slow ({MIN_CAMERA_PAN_SPEED})</span>
          <span>Default ({DEFAULT_CAMERA_PAN_SPEED})</span>
          <span>Fast ({MAX_CAMERA_PAN_SPEED})</span>
        </div>
      </div>
    </div>
  );
};
