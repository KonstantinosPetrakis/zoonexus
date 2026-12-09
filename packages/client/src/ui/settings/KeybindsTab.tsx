import React from 'react';
import {
  CastSlotId,
  formatKeyCode,
  PersistedClientSettings,
  RebindableAction,
  setAllCastModes,
  setSlotCastMode,
} from '../../settings/client_settings';
import { SegmentedControl, SegmentedOption } from '../shared/SegmentedControl';

const CAST_MODE_OPTIONS: readonly SegmentedOption<'quick' | 'normal'>[] = [
  { value: 'quick', label: 'Quick Cast' },
  { value: 'normal', label: 'Normal Cast' },
];

const SPELL_ROWS: ReadonlyArray<{
  action: RebindableAction;
  slot: CastSlotId;
  label: string;
}> = [
  { action: 'spellQ', slot: 'Q', label: 'Ability 1 (Q)' },
  { action: 'spellW', slot: 'W', label: 'Ability 2 (W)' },
  { action: 'spellE', slot: 'E', label: 'Ability 3 (E)' },
  { action: 'spellR', slot: 'R', label: 'Ultimate (R)' },
  { action: 'spellD', slot: 'D', label: 'Summoner Spell 1 (D)' },
  { action: 'spellF', slot: 'F', label: 'Summoner Spell 2 (F)' },
];

const ITEM_ROWS: ReadonlyArray<{
  action: RebindableAction;
  slot: CastSlotId;
  label: string;
}> = [
  { action: 'item1', slot: 'item1', label: 'Item Slot 1' },
  { action: 'item2', slot: 'item2', label: 'Item Slot 2' },
  { action: 'item3', slot: 'item3', label: 'Item Slot 3' },
  { action: 'item4', slot: 'item4', label: 'Item Slot 4' },
  { action: 'item5', slot: 'item5', label: 'Item Slot 5' },
  { action: 'item6', slot: 'item6', label: 'Item Slot 6' },
];

const ACTION_ROWS: ReadonlyArray<{ action: RebindableAction; label: string }> = [
  { action: 'recall', label: 'Recall to Base' },
  { action: 'stop', label: 'Stop Action' },
  { action: 'attackMove', label: 'Attack Move' },
  { action: 'shop', label: 'Open / Close Item Shop' },
  { action: 'cameraLock', label: 'Toggle Camera Lock' },
  { action: 'centerCamera', label: 'Center Camera on Champion' },
  { action: 'scoreboard', label: 'Show Scoreboard' },
];

interface KeybindsTabProps {
  settings: PersistedClientSettings;
  capturingAction: RebindableAction | null;
  onToggleCapture: (action: RebindableAction) => void;
}

export const KeybindsTab: React.FC<KeybindsTabProps> = ({
  settings,
  capturingAction,
  onToggleCapture,
}) => {
  const renderCastSlotRow = (row: { action: RebindableAction; slot: CastSlotId; label: string }) => {
    const isCapturing = capturingAction === row.action;
    const castMode = settings.keybinds.castModes[row.slot];
    return (
      <div key={row.action} className="settings-row">
        <span className="settings-row-label">{row.label}</span>
        <div className="settings-row-controls">
          <SegmentedControl
            options={CAST_MODE_OPTIONS}
            value={castMode}
            onChange={(mode) => setSlotCastMode(row.slot, mode)}
          />
          <button
            type="button"
            className={`settings-key-btn ${isCapturing ? 'capturing' : ''}`}
            onClick={() => onToggleCapture(row.action)}
            title="Click and press a key to rebind (Esc cancels)"
          >
            {isCapturing ? 'Press Key…' : formatKeyCode(settings.keybinds.bindings[row.action])}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="settings-section">
      <div className="settings-section-bar">
        <div>
          <h3 className="settings-section-title">Abilities & Cast Mode</h3>
          <p className="settings-section-desc">
            Click a shortcut button to rebind. Colliding keys swap automatically.
          </p>
        </div>
        <div className="settings-bulk-actions">
          <button
            type="button"
            className="settings-btn-secondary"
            onClick={() => setAllCastModes('quick')}
          >
            All Quick Cast
          </button>
          <button
            type="button"
            className="settings-btn-secondary"
            onClick={() => setAllCastModes('normal')}
          >
            All Normal Cast
          </button>
        </div>
      </div>

      <div className="settings-group">{SPELL_ROWS.map(renderCastSlotRow)}</div>

      <h3 className="settings-section-title settings-subheading">Item Slots</h3>
      <div className="settings-group">{ITEM_ROWS.map(renderCastSlotRow)}</div>

      <h3 className="settings-section-title settings-subheading">Actions & Camera</h3>
      <div className="settings-group">
        {ACTION_ROWS.map((row) => {
          const isCapturing = capturingAction === row.action;
          return (
            <div key={row.action} className="settings-row">
              <span className="settings-row-label">{row.label}</span>
              <div className="settings-row-controls">
                <button
                  type="button"
                  className={`settings-key-btn ${isCapturing ? 'capturing' : ''}`}
                  onClick={() => onToggleCapture(row.action)}
                  title="Click and press a key to rebind (Esc cancels)"
                >
                  {isCapturing
                    ? 'Press Key…'
                    : formatKeyCode(settings.keybinds.bindings[row.action])}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
