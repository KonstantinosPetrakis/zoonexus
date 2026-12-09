import React from 'react';
import {
  AudioChannel,
  PersistedClientSettings,
  setAudioChannelMuted,
  setAudioChannelVolume,
} from '../../settings/client_settings';

const AUDIO_ROWS: ReadonlyArray<{
  channel: AudioChannel;
  label: string;
  description: string;
}> = [
  { channel: 'master', label: 'Master Volume', description: 'Overall game output level' },
  { channel: 'music', label: 'Music', description: 'Champion select & Harvest Valley soundtrack' },
  { channel: 'sfx', label: 'SFX & Abilities', description: 'Attacks, spells, summoner & camp effects' },
  { channel: 'announcer', label: 'Announcer', description: 'Match events & objective callouts' },
  { channel: 'ui', label: 'UI & Chat', description: 'Shop, buttons & chat notification chimes' },
];

interface AudioTabProps {
  audio: PersistedClientSettings['audio'];
}

export const AudioTab: React.FC<AudioTabProps> = ({ audio }) => (
  <div className="settings-section">
    <h3 className="settings-section-title">Audio Mixer</h3>
    <p className="settings-section-desc">
      Channel levels are saved locally and applied across music, combat SFX, announcer, and UI cues.
    </p>

    <div className="settings-audio-list">
      {AUDIO_ROWS.map((row) => {
        const volume = audio.volumes[row.channel];
        const isMuted = audio.muted[row.channel];
        const inputId = `settings-audio-${row.channel}`;

        return (
          <div key={row.channel} className="settings-slider-card">
            <div className="settings-slider-header">
              <div>
                <label htmlFor={inputId} className="settings-row-label">
                  {row.label}
                </label>
                <div className="settings-row-hint">{row.description}</div>
              </div>
              <div className="settings-audio-right">
                <span className="settings-slider-value">{isMuted ? 'Muted' : `${volume}%`}</span>
                <button
                  type="button"
                  className={`settings-mute-btn ${isMuted ? 'muted' : ''}`}
                  onClick={() => setAudioChannelMuted(row.channel, !isMuted)}
                  title={isMuted ? `Unmute ${row.label}` : `Mute ${row.label}`}
                >
                  {isMuted ? '🔇' : '🔊'}
                </button>
              </div>
            </div>
            <input
              id={inputId}
              type="range"
              min={0}
              max={100}
              step={1}
              value={volume}
              onChange={(e) => setAudioChannelVolume(row.channel, Number(e.target.value))}
              className={`settings-range-input ${isMuted ? 'is-muted' : ''}`}
            />
          </div>
        );
      })}
    </div>
  </div>
);
