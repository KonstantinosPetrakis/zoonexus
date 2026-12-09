import React, { useEffect, useState } from 'react';
import { ChatMessage, RoomStatePacket, SummonerSpellId } from '@zoonexus/shared';
import { CHAMPION_REGISTRY, DEFAULT_CHAMPION_ID, getChampion, SUMMONER_SPELL_REGISTRY } from '@zoonexus/content';
import { playUiClick, playUiHover } from '../audio';
import { gameClient } from '../network/game_client';
import { ChampionSelectTeamColumn } from './ChampionSelectTeamColumn';
import { ChatBox } from './ChatBox';
import { hideImageOnError } from './shared/dom_hooks';
import { SummonerSpellPickerModal } from './SummonerSpellPickerModal';

interface ChampionSelectViewProps {
  roomState: RoomStatePacket;
  chatMessages: ChatMessage[];
  localPlayerId?: string | null;
  localPlayerName?: string;
}

export const ChampionSelectView: React.FC<ChampionSelectViewProps> = ({
  roomState,
  chatMessages,
  localPlayerId,
  localPlayerName,
}) => {
  const localPlayer =
    (localPlayerId ? roomState.players.find((p) => p.id === localPlayerId) : undefined) ??
    (localPlayerName ? roomState.players.find((p) => p.name === localPlayerName) : undefined);

  const [selectedChampId, setSelectedChampId] = useState<string>(
    () => localPlayer?.championId ?? localPlayer?.hoveredChampionId ?? DEFAULT_CHAMPION_ID
  );
  const [lockedIn, setLockedIn] = useState<boolean>(false);
  const [slotD, setSlotD] = useState<SummonerSpellId>('flash');
  const [slotF, setSlotF] = useState<SummonerSpellId>('ignite');
  const [pickingSlot, setPickingSlot] = useState<'D' | 'F' | null>(null);

  const isLockedIn = lockedIn || Boolean(localPlayer?.championId);
  const allyTeam: 'blue' | 'red' = localPlayer?.team ?? 'blue';
  const enemyTeam: 'blue' | 'red' = allyTeam === 'blue' ? 'red' : 'blue';
  const allyPlayers = roomState.players.filter((p) => p.team === allyTeam);
  const enemyPlayers = roomState.players.filter((p) => p.team === enemyTeam);
  const resolvedLocalId = localPlayer?.id ?? localPlayerId;

  const activeChamp = getChampion(selectedChampId);

  useEffect(() => {
    if (isLockedIn || localPlayer?.hoveredChampionId) return;
    gameClient.hoverChampion(selectedChampId);
    // Broadcast initial hover on entry so teammates and enemies see it immediately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLockedIn, localPlayer?.id, localPlayer?.hoveredChampionId]);

  const handleSelect = (champId: string) => {
    if (isLockedIn) return;
    playUiClick();
    setSelectedChampId(champId);
    gameClient.hoverChampion(champId);
  };

  const handleLockIn = () => {
    if (isLockedIn) return;
    playUiClick();
    setLockedIn(true);
    gameClient.selectSummonerSpells(slotD, slotF);
    gameClient.selectChampion(selectedChampId);
  };

  const handleSelectSummonerSpell = (spellId: SummonerSpellId) => {
    if (pickingSlot === 'D') {
      const nextF = slotF === spellId ? slotD : slotF;
      setSlotD(spellId);
      setSlotF(nextF);
      gameClient.selectSummonerSpells(spellId, nextF);
    } else if (pickingSlot === 'F') {
      const nextD = slotD === spellId ? slotF : slotD;
      setSlotF(spellId);
      setSlotD(nextD);
      gameClient.selectSummonerSpells(nextD, spellId);
    }
  };

  const countdown = roomState.countdownSeconds ?? 30;

  const defD = SUMMONER_SPELL_REGISTRY[slotD];
  const defF = SUMMONER_SPELL_REGISTRY[slotF];

  return (
    <div className="view-fullscreen view-champ-select">
      {/* HEADER COUNTDOWN */}
      <div className="champ-select-header">
        <div className="countdown-pill">
          <span className="countdown-number">{countdown}</span>
          <span className="countdown-label">SECONDS</span>
        </div>
        <h2>CHAMPION SELECTION</h2>
      </div>

      <div className="champ-select-stage">
        <ChampionSelectTeamColumn
          team={allyTeam}
          heading="YOUR TEAM"
          players={allyPlayers}
          localPlayerId={resolvedLocalId}
        />

        <div className="champ-select-body">
        {/* LEFT: ROSTER GRID */}
        <div className="roster-grid-panel">
          <h3>Choose Your Hero</h3>
          <div className="roster-cards-container">
            {Object.values(CHAMPION_REGISTRY).map((champ) => {
              const isSelected = selectedChampId === champ.id;
              return (
                <div
                  key={champ.id}
                  onMouseEnter={() => {
                    if (!isLockedIn) playUiHover();
                  }}
                  onClick={() => handleSelect(champ.id)}
                  className={`champion-card ${isSelected ? 'selected' : ''}`}
                >
                  <div className="champion-card-avatar">
                    <img
                      src={`/champion_icons/${champ.id}.png`}
                      alt={champ.name}
                      className="champion-card-avatar-img"
                      onError={hideImageOnError}
                    />
                    <span className="avatar-initial">{champ.name.charAt(0)}</span>
                  </div>
                  <div className="champion-card-info">
                    <span className="champion-card-name">{champ.name}</span>
                    <span className="champion-card-role">{champ.role}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* SUMMONER SPELL SELECTION */}
          <div className="champ-select-summoners">
            <h4 className="champ-select-summoners-title">SUMMONER SPELLS</h4>
            <div className="champ-select-summoners-row">
              {(['D', 'F'] as const).map((slotKey) => {
                const def = slotKey === 'D' ? defD : defF;
                return (
                  <button
                    key={slotKey}
                    type="button"
                    disabled={isLockedIn}
                    onMouseEnter={() => {
                      if (!isLockedIn) playUiHover();
                    }}
                    onClick={() => {
                      if (isLockedIn) return;
                      playUiClick();
                      setPickingSlot(slotKey);
                    }}
                    className="champ-select-summoner-btn"
                  >
                    <div className="champ-select-summoner-icon-box">
                      <img
                        src={def.icon}
                        alt={def.name}
                        className="champ-select-summoner-img"
                        onError={hideImageOnError}
                      />
                      <span className="champ-select-summoner-key">{slotKey}</span>
                    </div>
                    <div className="champ-select-summoner-meta">
                      <div className="champ-select-summoner-name">{def.name}</div>
                      <div className="champ-select-summoner-cd">{def.cooldownSeconds}s CD</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lockin-container">
            <button
              onClick={handleLockIn}
              disabled={isLockedIn}
              className={`btn-primary btn-lockin ${isLockedIn ? 'locked' : ''}`}
            >
              {isLockedIn ? 'LOCKED IN' : 'LOCK IN CHAMPION'}
            </button>
          </div>
        </div>

        {/* RIGHT: DETAILS & SPELLS PREVIEW */}
        {activeChamp && (
          <div className="champion-details-panel">
            <div className="champ-profile-header">
              <div className="champ-profile-avatar-large">
                <img
                  src={`/champion_icons/${activeChamp.id}.png`}
                  alt={activeChamp.name}
                  className="champ-avatar-large-img"
                  onError={hideImageOnError}
                />
                <img
                  src="/hud/hud_portrait_frame.png"
                  alt=""
                  aria-hidden="true"
                  className="champ-avatar-large-frame"
                />
              </div>
              <div className="champ-profile-text">
                <h3>{activeChamp.name}</h3>
                <p className="champ-title">{activeChamp.title} • {activeChamp.role}</p>
              </div>
            </div>

            <div className="spells-preview-list">
              <h4>Abilities Overview</h4>
              {(['P', 'Q', 'W', 'E', 'R'] as const).map((slot) => {
                const sp = activeChamp.spells[slot];
                const iconSrc = sp.icon ?? `/spell_icons/${activeChamp.id}/${slot.toLowerCase()}.png`;
                return (
                  <div key={slot} className="spell-preview-card">
                    <div className="spell-preview-icon-wrapper">
                      <img
                        src={iconSrc}
                        alt={sp.name}
                        className="spell-preview-icon-img"
                        onError={hideImageOnError}
                      />
                      <span className="spell-preview-key">{slot}</span>
                    </div>
                    <div className="spell-preview-text">
                      <span className="spell-preview-title">{sp.name}</span>
                      <p className="spell-preview-desc">{sp.description}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        </div>

        <ChampionSelectTeamColumn
          team={enemyTeam}
          heading="ENEMY TEAM"
          players={enemyPlayers}
          localPlayerId={resolvedLocalId}
        />
      </div>

      {/* SUMMONER SPELL PICKER MODAL */}
      {pickingSlot && (
        <SummonerSpellPickerModal
          slot={pickingSlot}
          currentSpell={pickingSlot === 'D' ? slotD : slotF}
          otherSlotSpell={pickingSlot === 'D' ? slotF : slotD}
          onSelect={handleSelectSummonerSpell}
          onClose={() => setPickingSlot(null)}
        />
      )}

      {/* PERSISTENT CHAT */}
      <div className="champ-select-chat">
        <ChatBox messages={chatMessages} compact />
      </div>
    </div>
  );
};
