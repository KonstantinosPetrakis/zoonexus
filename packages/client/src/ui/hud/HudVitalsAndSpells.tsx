import React from 'react';
import {
  ChampionSpellsSnapshot,
  checkCanUpgradeSpell,
  EntityStatusEffects,
} from '@zoonexus/shared';
import { ChampionDefinition } from '@zoonexus/content';
import { CastHudState, LocalItemHudState, MultiplayerEngineHandle } from '../../game/multiplayer_engine';
import { VitalsBar } from '../shared/VitalsBar';
import { SpellSlotView } from '../SpellSlotView';
import { StatusBadgesBar } from '../StatusBadgesBar';
import { SummonerSpellSlotView } from '../SummonerSpellSlotView';

interface HudVitalsAndSpellsProps {
  champDef: ChampionDefinition;
  health: { current: number; max: number };
  mana: { current: number; max: number };
  shield: { current: number; max: number } | null;
  level: number;
  spells: ChampionSpellsSnapshot | null;
  statusEffects: EntityStatusEffects | null;
  itemHud: LocalItemHudState;
  castInfo: CastHudState | null;
  recallInfo: { isRecalling: boolean; elapsed: number; duration: number } | null;
  isShiftPressed: boolean;
  spellHotkeyLabels: Record<'Q' | 'W' | 'E' | 'R' | 'D' | 'F', string>;
  recallLabel: string;
  engineHandle: MultiplayerEngineHandle | null;
  inventoryDock: React.ReactNode;
}

export const HudVitalsAndSpells: React.FC<HudVitalsAndSpellsProps> = React.memo(({
  champDef,
  health,
  mana,
  shield,
  level,
  spells,
  statusEffects,
  itemHud,
  castInfo,
  recallInfo,
  isShiftPressed,
  spellHotkeyLabels,
  recallLabel,
  engineHandle,
  inventoryDock,
}) => {
  const activeShieldVal = shield && shield.current > 0 ? shield.current : 0;

  return (
    <>
      {castInfo && (
        <div className="spell-cast-bar" role="progressbar" aria-label={`Casting ${castInfo.spellName}`}>
          <div className="spell-cast-header">
            <span className="spell-cast-slot">{castInfo.slot}</span>
            <span className="spell-cast-title">{castInfo.spellName}</span>
            <span className="spell-cast-timer">
              {Math.max(0, castInfo.duration - castInfo.elapsed).toFixed(2)}s
            </span>
          </div>
          <div className="spell-cast-track">
            <div
              className="spell-cast-fill"
              style={{
                width: `${Math.min(100, Math.max(0, (castInfo.elapsed / Math.max(0.01, castInfo.duration)) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {recallInfo?.isRecalling && (
        <div className="recall-channel-bar">
          <div className="recall-channel-header">
            <span className="recall-channel-icon">⟲</span>
            <span className="recall-channel-title">Recalling...</span>
            <span className="recall-channel-timer">
              {Math.max(0, recallInfo.duration - recallInfo.elapsed).toFixed(1)}s
            </span>
          </div>
          <div className="recall-channel-track">
            <div
              className="recall-channel-fill"
              style={{
                width: `${Math.min(100, Math.max(0, (recallInfo.elapsed / recallInfo.duration) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      <StatusBadgesBar
        statusEffects={statusEffects}
        activeElixir={itemHud.activeElixir}
        containerClassName="status-effects-bar"
      />

      <div className="hud-bottom-cluster">
        <div className="hv-trellis-dock">
        <img
          src="/hud/hud_foliage_flourish.png"
          alt=""
          aria-hidden="true"
          className="hv-flourish hv-flourish-tl"
        />
        <img
          src="/hud/hud_foliage_flourish.png"
          alt=""
          aria-hidden="true"
          className="hv-flourish hv-flourish-tr"
        />
        <div className="hud-bottom-center-stack">
          <div className="vitals-panel">
            <VitalsBar
              kind="health"
              current={health.current}
              max={health.max}
              shield={activeShieldVal}
              className="bar-container bar-container-hp"
              title={`Health: ${Math.round(health.current)}${activeShieldVal > 0 ? ` (+${Math.round(activeShieldVal)})` : ''} / ${Math.round(health.max)}`}
            />
            <VitalsBar
              kind="mana"
              current={mana.current}
              max={mana.max}
              className="bar-container bar-container-mana"
              title={`Mana: ${Math.round(mana.current)} / ${Math.round(mana.max)}`}
            />
          </div>

          <div className="spells-panel">
            {(['P', 'Q', 'W', 'E', 'R'] as const).map((slot) => {
              const spellDef = champDef.spells[slot];
              const slotSnapshot = spells ? spells[slot] : undefined;
              const canUpgrade =
                slot !== 'P' &&
                checkCanUpgradeSpell(slot, slotSnapshot?.rank ?? 0, level, spells?.spellPoints ?? 0);

              return (
                <SpellSlotView
                  key={slot}
                  slot={slot}
                  spellDef={spellDef}
                  slotSnapshot={slotSnapshot}
                  canUpgrade={canUpgrade}
                  currentMana={mana.current}
                  cooldownReduction={itemHud.stats?.cooldownReduction ?? 0}
                  isShiftPressed={isShiftPressed}
                  isPending={itemHud.pendingSpellSlot === slot}
                  hotkeyLabel={slot === 'P' ? 'P' : spellHotkeyLabels[slot]}
                  onHoverChange={(hoverSlot, isHovered) => {
                    if (isHovered && (hoverSlot === 'Q' || hoverSlot === 'W' || hoverSlot === 'E' || hoverSlot === 'R')) {
                      engineHandle?.previewSpellRange?.(hoverSlot);
                    } else {
                      engineHandle?.clearSpellRange?.();
                    }
                  }}
                  onCast={() => {
                    if (slot !== 'P') engineHandle?.castSpell?.(slot);
                  }}
                  onUpgrade={() => {
                    if (slot !== 'P') engineHandle?.upgradeSpell?.(slot);
                  }}
                />
              );
            })}

            <div className="hv-slot-divider" aria-hidden="true" />

            {(['D', 'F'] as const).map((slot) => {
              const spellId = spells?.summonerSpells?.[slot];
              if (!spellId) return null;
              return (
                <SummonerSpellSlotView
                  key={slot}
                  slot={slot}
                  spellId={spellId}
                  slotSnapshot={spells?.[slot]}
                  summonerCooldownReduction={itemHud.stats?.summonerCooldownReduction ?? 0}
                  isPending={itemHud.pendingSpellSlot === slot}
                  hotkeyLabel={spellHotkeyLabels[slot]}
                  onCast={() => engineHandle?.castSpell?.(slot)}
                  onHoverChange={(_, isHovered) => {
                    if (isHovered) {
                      engineHandle?.previewSpellRange?.(slot);
                    } else {
                      engineHandle?.clearSpellRange?.();
                    }
                  }}
                />
              );
            })}

            <div
              className={`spell-slot recall-slot ${recallInfo?.isRecalling ? 'active-recall' : ''}`}
              title={`Recall: Channel for 8s to teleport to base platform [${recallLabel}]`}
              onClick={() => engineHandle?.triggerRecall?.()}
            >
              <span className="spell-key-badge">{recallLabel}</span>
              <span className="recall-rune-glyph" aria-hidden="true">⟲</span>
              <span className="spell-name">Recall</span>
            </div>
          </div>
        </div>
          <div className="hv-trellis-frame-overlay" aria-hidden="true" />
        </div>
        {inventoryDock}
      </div>
    </>
  );
});
