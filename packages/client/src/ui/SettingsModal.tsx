import React, { useEffect, useState } from 'react';
import { playUiClick } from '../audio';
import { GraphicsSettings, requiresEngineRecreate } from '../game/graphics_settings';
import {
  getClientSettings,
  getDefaultGraphicsSettings,
  isRebindableKeyCode,
  PersistedClientSettings,
  RebindableAction,
  resetClientSettings,
  setKeybind,
  SettingsSection,
  subscribeClientSettings,
  updateGraphicsSettings,
} from '../settings/client_settings';
import { AudioTab } from './settings/AudioTab';
import { CameraTab } from './settings/CameraTab';
import { GraphicsTab } from './settings/GraphicsTab';
import { KeybindsTab } from './settings/KeybindsTab';
import { MiscTab } from './settings/MiscTab';
import { areGraphicsSettingsEqual } from './shared/formatters';

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLeaveMatch?: () => void;
}

const MODIFIER_ONLY_CODES = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
]);

const SECTION_TABS: ReadonlyArray<{ id: SettingsSection; label: string; icon: string }> = [
  { id: 'keybinds', label: 'Keybinds', icon: '⌨' },
  { id: 'camera', label: 'Cursor & Camera', icon: '⌖' },
  { id: 'audio', label: 'Audio', icon: '🔊' },
  { id: 'graphics', label: 'Graphics', icon: '✦' },
  { id: 'misc', label: 'Misc', icon: '⚙' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, onLeaveMatch }) => {
  const [settings, setSettings] = useState<PersistedClientSettings>(() => getClientSettings());
  const [draftGraphics, setDraftGraphics] = useState<GraphicsSettings>(() => getClientSettings().graphics);
  const [activeTab, setActiveTab] = useState<SettingsSection>('keybinds');
  const [capturingAction, setCapturingAction] = useState<RebindableAction | null>(null);

  useEffect(() => {
    return subscribeClientSettings(setSettings);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setCapturingAction(null);
      return;
    }
    setDraftGraphics(getClientSettings().graphics);
  }, [isOpen]);

  const hasUnsavedGraphicsChanges = !areGraphicsSettingsEqual(draftGraphics, settings.graphics);
  const requiresReloadOnSave = requiresEngineRecreate(settings.graphics, draftGraphics);

  const handleCloseDiscard = () => {
    playUiClick();
    setDraftGraphics(settings.graphics);
    onClose();
  };

  const handleSaveAndClose = () => {
    playUiClick();
    if (hasUnsavedGraphicsChanges) {
      updateGraphicsSettings(draftGraphics);
    }
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (capturingAction !== null) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        if (e.code === 'Escape' || e.key === 'Escape') {
          setCapturingAction(null);
          return;
        }
        if (MODIFIER_ONLY_CODES.has(e.code) || !isRebindableKeyCode(e.code)) {
          return;
        }
        setKeybind(capturingAction, e.code);
        setCapturingAction(null);
        return;
      }

      if (e.code === 'Escape' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setDraftGraphics(getClientSettings().graphics);
        onClose();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, capturingAction, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="settings-modal-backdrop"
      onClick={handleCloseDiscard}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="settings-modal-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Client Settings"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-header">
          <div className="settings-header-title-wrap">
            <h2 className="settings-title">GAME SETTINGS</h2>
            <span className="settings-subtitle">Saved locally on this device</span>
          </div>
          <button
            type="button"
            className="settings-btn-close"
            onClick={handleCloseDiscard}
            title="Close Settings [Esc]"
          >
            ✕ Close [Esc]
          </button>
        </div>

        <div className="settings-body">
          <nav className="settings-sidebar" aria-label="Settings Categories">
            {SECTION_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`settings-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => {
                  playUiClick();
                  setCapturingAction(null);
                  setActiveTab(tab.id);
                }}
              >
                <span className="settings-tab-icon" aria-hidden="true">
                  {tab.icon}
                </span>
                <span>{tab.label}</span>
                {tab.id === 'graphics' && hasUnsavedGraphicsChanges && (
                  <span className="settings-unsaved-dot" title="Unsaved graphics changes" />
                )}
              </button>
            ))}
          </nav>

          <div className="settings-content">
            {activeTab === 'keybinds' && (
              <KeybindsTab
                settings={settings}
                capturingAction={capturingAction}
                onToggleCapture={(action) =>
                  setCapturingAction((prev) => (prev === action ? null : action))
                }
              />
            )}
            {activeTab === 'camera' && <CameraTab panSpeed={settings.camera.panSpeed} />}
            {activeTab === 'audio' && <AudioTab audio={settings.audio} />}
            {activeTab === 'graphics' && (
              <GraphicsTab
                draftGraphics={draftGraphics}
                hasUnsavedGraphicsChanges={hasUnsavedGraphicsChanges}
                requiresReloadOnSave={requiresReloadOnSave}
                onChange={setDraftGraphics}
              />
            )}
            {activeTab === 'misc' && (
              <MiscTab showTeamAndPosition={settings.misc.showTeamAndPosition} />
            )}
          </div>
        </div>

        <div className="settings-footer">
          <div className="settings-footer-left">
            <button
              type="button"
              className="settings-btn-secondary"
              onClick={() => {
                playUiClick();
                setCapturingAction(null);
                if (activeTab === 'graphics') {
                  setDraftGraphics(getDefaultGraphicsSettings());
                } else {
                  resetClientSettings(activeTab);
                }
              }}
            >
              Reset Tab Defaults
            </button>
            <button
              type="button"
              className="settings-btn-secondary"
              onClick={() => {
                playUiClick();
                setCapturingAction(null);
                const next = resetClientSettings();
                setDraftGraphics(next.graphics);
              }}
            >
              Reset All Defaults
            </button>
            {onLeaveMatch && (
              <button
                type="button"
                className="settings-btn-secondary"
                onClick={() => {
                  playUiClick();
                  onClose();
                  onLeaveMatch();
                }}
              >
                Leave Match
              </button>
            )}
          </div>
          <div className="settings-footer-right">
            {hasUnsavedGraphicsChanges && (
              <button
                type="button"
                className="settings-btn-secondary"
                onClick={() => {
                  playUiClick();
                  setDraftGraphics(settings.graphics);
                }}
              >
                Discard Graphics
              </button>
            )}
            <button type="button" className="btn-primary settings-done-btn" onClick={handleSaveAndClose}>
              {hasUnsavedGraphicsChanges ? 'Save & Close' : 'Done'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
