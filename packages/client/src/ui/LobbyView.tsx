import React from 'react';
import { ChatMessage, RoomStatePacket } from '@zoonexus/shared';
import { playUiClick, playUiHover } from '../audio';
import { gameClient } from '../network/game_client';
import { ChatBox } from './ChatBox';

interface LobbyViewProps {
  roomState: RoomStatePacket;
  chatMessages: ChatMessage[];
  localPlayerName: string;
  localPlayerId?: string | null;
  isWaitingForPostGame?: boolean;
  onLeaveRoom: () => void;
}

interface LobbyTeamColumnProps {
  team: 'red' | 'blue';
  players: RoomStatePacket['players'];
}

const LobbyTeamColumn: React.FC<LobbyTeamColumnProps> = ({ team, players }) => (
  <div className={`team-column team-${team}-column`}>
    <div className="team-column-header">
      <h3>
        {team === 'red' ? 'RED TEAM' : 'BLUE TEAM'} ({players.length}/3)
      </h3>
    </div>

    <div className="player-slots-list">
      {[0, 1, 2].map((slotIdx) => {
        const p = players[slotIdx];
        return (
          <div key={slotIdx} className={`player-slot-card ${p ? 'occupied' : 'empty'}`}>
            {p ? (
              <div className="player-slot-info">
                <span className="player-name">{p.name}</span>
                <span className={`ready-tag ${p.ready ? 'ready' : 'not-ready'}`}>
                  {p.ready ? 'READY' : 'NOT READY'}
                </span>
              </div>
            ) : (
              <span className="slot-empty-label">Open Slot</span>
            )}
          </div>
        );
      })}
    </div>
  </div>
);

export const LobbyView: React.FC<LobbyViewProps> = ({
  roomState,
  chatMessages,
  localPlayerName,
  localPlayerId,
  isWaitingForPostGame = false,
  onLeaveRoom,
}) => {
  const localPlayer =
    (localPlayerId ? roomState.players.find((p) => p.id === localPlayerId) : undefined) ??
    roomState.players.find((p) => p.name === localPlayerName);
  const redPlayers = roomState.players.filter((p) => p.team === 'red');
  const bluePlayers = roomState.players.filter((p) => p.team === 'blue');

  const handleToggleReady = () => {
    if (!localPlayer || isWaitingForPostGame) return;
    playUiClick();
    gameClient.toggleReady(!localPlayer.ready);
  };

  const handleSwitchTeam = () => {
    if (!localPlayer || isWaitingForPostGame) return;
    playUiClick();
    const nextTeam = localPlayer.team === 'red' ? 'blue' : 'red';
    gameClient.switchTeam(nextTeam);
  };

  const headerBadge = roomState.roomName
    ? `${roomState.roomName} • Harvest Valley (3v3)`
    : 'Harvest Valley (3v3)';

  return (
    <div className="view-fullscreen view-lobby">
      <div className="lobby-header">
        <h2>MATCH LOBBY</h2>
        <span className="lobby-badge">{headerBadge}</span>
      </div>

      <div className="lobby-main-grid">
        <LobbyTeamColumn team="red" players={redPlayers} />
        <LobbyTeamColumn team="blue" players={bluePlayers} />
      </div>

      {/* ACTION BAR */}
      <div className="lobby-action-bar">
        <button
          type="button"
          onMouseEnter={playUiHover}
          onClick={() => {
            playUiClick();
            onLeaveRoom();
          }}
          className="btn-secondary"
        >
          Leave Room
        </button>

        <button
          type="button"
          onMouseEnter={playUiHover}
          onClick={handleSwitchTeam}
          disabled={isWaitingForPostGame}
          className="btn-secondary"
        >
          Switch to {localPlayer?.team === 'red' ? 'Blue Team' : 'Red Team'}
        </button>

        <button
          type="button"
          onMouseEnter={playUiHover}
          onClick={handleToggleReady}
          disabled={isWaitingForPostGame}
          className={`btn-primary ${localPlayer?.ready ? 'btn-ready-active' : ''}`}
        >
          {isWaitingForPostGame
            ? 'Returning to Lobby…'
            : localPlayer?.ready
              ? 'UNREADY'
              : 'READY UP'}
        </button>
      </div>

      {/* CHAT */}
      <div className="lobby-chat-container">
        <ChatBox messages={chatMessages} />
      </div>
    </div>
  );
};
