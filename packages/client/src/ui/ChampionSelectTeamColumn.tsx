import React from 'react';
import { LobbyPlayer } from '@zoonexus/shared';
import { getChampion, SUMMONER_SPELL_REGISTRY } from '@zoonexus/content';
import { hideImageOnError } from './shared/dom_hooks';

interface ChampionSelectTeamColumnProps {
  team: 'blue' | 'red';
  heading: string;
  players: readonly LobbyPlayer[];
  localPlayerId?: string | null;
}

const TEAM_SLOT_INDICES = [0, 1, 2] as const;

export const ChampionSelectTeamColumn: React.FC<ChampionSelectTeamColumnProps> = ({
  team,
  heading,
  players,
  localPlayerId,
}) => {
  const teamLabel = team === 'blue' ? 'BLUE TEAM' : 'RED TEAM';

  return (
    <aside className={`champ-select-team-column team-${team}`} aria-label={heading}>
      <div className="champ-select-team-header">
        <span className="champ-select-team-heading">{heading}</span>
        <span className="champ-select-team-sub">{teamLabel}</span>
      </div>

      <div className="champ-select-team-slots">
        {TEAM_SLOT_INDICES.map((slotIdx) => {
          const player = players[slotIdx];
          if (!player) {
            return (
              <div key={slotIdx} className="champ-select-slot is-empty">
                <div className="champ-select-slot-avatar is-empty-avatar">
                  <span className="champ-select-slot-placeholder">—</span>
                </div>
                <div className="champ-select-slot-meta">
                  <span className="champ-select-slot-empty-label">Open Slot</span>
                </div>
              </div>
            );
          }

          const isLocal = Boolean(localPlayerId && player.id === localPlayerId);
          const lockedId = player.championId;
          const hoveredId = player.hoveredChampionId;
          const displayChampId = lockedId ?? hoveredId;
          const champ = displayChampId ? getChampion(displayChampId) : undefined;
          const slotStatus = lockedId ? 'locked' : hoveredId ? 'hovered' : 'picking';
          const statusLabel =
            slotStatus === 'locked' ? 'LOCKED' : slotStatus === 'hovered' ? 'HOVERING' : 'PICKING';
          const spells = player.summonerSpells ?? { D: 'flash', F: 'ignite' };
          const defD = SUMMONER_SPELL_REGISTRY[spells.D];
          const defF = SUMMONER_SPELL_REGISTRY[spells.F];

          return (
            <div
              key={player.id}
              className={`champ-select-slot is-${slotStatus} ${isLocal ? 'is-local' : ''}`}
            >
              <div className="champ-select-slot-avatar">
                {champ ? (
                  <>
                    <img
                      src={`/champion_icons/${champ.id}.png`}
                      alt={champ.name}
                      className="champ-select-slot-avatar-img"
                      onError={hideImageOnError}
                    />
                    <span className="champ-select-slot-initial">{champ.name.charAt(0)}</span>
                  </>
                ) : (
                  <span className="champ-select-slot-placeholder">?</span>
                )}
              </div>

              <div className="champ-select-slot-meta">
                <div className="champ-select-slot-player-row">
                  <span className="champ-select-slot-player" title={player.name}>
                    {player.name}
                  </span>
                  {isLocal && <span className="champ-select-you-pill">YOU</span>}
                </div>
                <div className="champ-select-slot-champ-row">
                  <span className="champ-select-slot-champ">
                    {champ ? champ.name : 'Choosing…'}
                  </span>
                  <span className={`champ-select-status-pill is-${slotStatus}`}>
                    {statusLabel}
                  </span>
                </div>
              </div>

              <div className="champ-select-slot-spells">
                {([defD, defF] as const).map((def, idx) => (
                  <img
                    key={idx === 0 ? 'D' : 'F'}
                    src={def.icon}
                    alt={def.name}
                    title={def.name}
                    className="champ-select-slot-spell-img"
                    onError={hideImageOnError}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
