import React, { useEffect } from 'react';
import { SummonerSpellId } from '@zoonexus/shared';
import { SUMMONER_SPELL_REGISTRY } from '@zoonexus/content';
import { playUiClick, playUiHover, playUiSummonerSwap } from '../audio';
import { hideImageOnError } from './shared/dom_hooks';

interface SummonerSpellPickerModalProps {
  slot: 'D' | 'F';
  currentSpell: SummonerSpellId;
  otherSlotSpell: SummonerSpellId;
  onSelect: (spellId: SummonerSpellId) => void;
  onClose: () => void;
}

export const SummonerSpellPickerModal: React.FC<SummonerSpellPickerModalProps> = ({
  slot,
  currentSpell,
  otherSlotSpell,
  onSelect,
  onClose,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop summoner-picker-backdrop"
      onClick={() => {
        playUiClick();
        onClose();
      }}
    >
      <div
        className="summoner-picker-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="summoner-picker-header">
          <h3 className="summoner-picker-title">Select Summoner Spell ({slot})</h3>
          <button
            type="button"
            onClick={() => {
              playUiClick();
              onClose();
            }}
            className="summoner-picker-close"
            title="Close"
          >
            ✕
          </button>
        </div>

        <div className="summoner-picker-grid">
          {Object.values(SUMMONER_SPELL_REGISTRY).map((spell) => {
            const isCurrent = spell.id === currentSpell;
            const isOther = spell.id === otherSlotSpell;

            return (
              <div
                key={spell.id}
                onMouseEnter={playUiHover}
                onClick={() => {
                  playUiSummonerSwap();
                  onSelect(spell.id);
                  onClose();
                }}
                className={`summoner-picker-card ${isCurrent ? 'current' : ''} ${isOther ? 'other-slot' : ''}`}
              >
                <div className="summoner-picker-icon-wrap">
                  <img
                    src={spell.icon}
                    alt={spell.name}
                    className="summoner-picker-icon"
                    onError={hideImageOnError}
                  />
                  <span className="summoner-picker-fallback">{spell.name.charAt(0)}</span>
                </div>

                <div className="summoner-picker-info">
                  <div className="summoner-picker-name-row">
                    <span className="summoner-picker-name">{spell.name}</span>
                    <span className="summoner-picker-cd">{spell.cooldownSeconds}s CD</span>
                  </div>
                  <p className="summoner-picker-desc">{spell.description}</p>
                  {isOther && (
                    <span className="summoner-picker-other-note">
                      (Equipped on other slot)
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
