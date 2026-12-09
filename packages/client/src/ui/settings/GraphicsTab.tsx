import React from 'react';
import {
  AntiAliasingSetting,
  EffectsSetting,
  GraphicsSettings,
  ShadowSetting,
  SurfaceSetting,
} from '../../game/graphics_settings';
import { SegmentedControl, SegmentedOption } from '../shared/SegmentedControl';

const AA_OPTIONS: readonly SegmentedOption<AntiAliasingSetting>[] = [
  { value: 'off', label: 'Off' },
  { value: 'fxaa', label: 'FXAA' },
  { value: 'high', label: 'High (MSAA)' },
];

const SHADOW_OPTIONS: readonly SegmentedOption<ShadowSetting>[] = [
  { value: 'off', label: 'Off' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const SURFACE_OPTIONS: readonly SegmentedOption<SurfaceSetting>[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const EFFECTS_OPTIONS: readonly SegmentedOption<EffectsSetting>[] = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
];

interface GraphicsTabProps {
  draftGraphics: GraphicsSettings;
  hasUnsavedGraphicsChanges: boolean;
  requiresReloadOnSave: boolean;
  onChange: React.Dispatch<React.SetStateAction<GraphicsSettings>>;
}

export const GraphicsTab: React.FC<GraphicsTabProps> = ({
  draftGraphics,
  hasUnsavedGraphicsChanges,
  requiresReloadOnSave,
  onChange,
}) => (
  <div className="settings-section">
    <div className="settings-section-bar">
      <div>
        <h3 className="settings-section-title">Graphics Quality</h3>
        <p className="settings-section-desc">
          {requiresReloadOnSave
            ? 'Saving this Anti-Aliasing change will reload the 3D scene while keeping your match connection active.'
            : 'Select options below and click Save & Close to apply them in Harvest Valley.'}
        </p>
      </div>
      {hasUnsavedGraphicsChanges && (
        <span className="settings-pending-pill">Unsaved Changes</span>
      )}
    </div>

    <div className="settings-group">
      <div className="settings-row">
        <div>
          <div className="settings-row-label">Anti-Aliasing</div>
          <div className="settings-row-hint">
            FXAA is recommended for integrated GPUs; High uses native 4× MSAA.
          </div>
        </div>
        <SegmentedControl
          options={AA_OPTIONS}
          value={draftGraphics.antiAliasing}
          onChange={(antiAliasing) => onChange((prev) => ({ ...prev, antiAliasing }))}
        />
      </div>

      <div className="settings-row">
        <div>
          <div className="settings-row-label">Shadows</div>
          <div className="settings-row-hint">
            Medium renders static arena shadows; High adds live unit shadows.
          </div>
        </div>
        <SegmentedControl
          options={SHADOW_OPTIONS}
          value={draftGraphics.shadows}
          onChange={(shadows) => onChange((prev) => ({ ...prev, shadows }))}
        />
      </div>

      <div className="settings-row">
        <div>
          <div className="settings-row-label">Surface Materials</div>
          <div className="settings-row-hint">
            Controls normal maps, ORM shading, and IBL reflections.
          </div>
        </div>
        <SegmentedControl
          options={SURFACE_OPTIONS}
          value={draftGraphics.surface}
          onChange={(surface) => onChange((prev) => ({ ...prev, surface }))}
        />
      </div>

      <div className="settings-row">
        <div>
          <div className="settings-row-label">Environment Effects</div>
          <div className="settings-row-hint">
            Animated water shaders, bush rustle sway, and ambient prop animations.
          </div>
        </div>
        <SegmentedControl
          options={EFFECTS_OPTIONS}
          value={draftGraphics.effects}
          onChange={(effects) => onChange((prev) => ({ ...prev, effects }))}
        />
      </div>
    </div>
  </div>
);
