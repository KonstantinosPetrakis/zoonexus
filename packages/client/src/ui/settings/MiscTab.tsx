import React from 'react';
import { setMiscSettings } from '../../settings/client_settings';
import { SegmentedControl, SegmentedOption } from '../shared/SegmentedControl';

const ON_OFF_OPTIONS: readonly SegmentedOption<'on' | 'off'>[] = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
];

interface MiscTabProps {
  showTeamAndPosition: boolean;
}

export const MiscTab: React.FC<MiscTabProps> = ({ showTeamAndPosition }) => (
  <div className="settings-section">
    <h3 className="settings-section-title">Miscellaneous</h3>
    <p className="settings-section-desc">
      Optional HUD overlays and quality-of-life preferences.
    </p>

    <div className="settings-group">
      <div className="settings-row">
        <div>
          <div className="settings-row-label">Show Team &amp; Position</div>
          <div className="settings-row-hint">
            Display the top-left team badge and top-right live floor/coordinate readout.
          </div>
        </div>
        <SegmentedControl
          options={ON_OFF_OPTIONS}
          value={showTeamAndPosition ? 'on' : 'off'}
          onChange={(val) => setMiscSettings({ showTeamAndPosition: val === 'on' })}
        />
      </div>
    </div>
  </div>
);
