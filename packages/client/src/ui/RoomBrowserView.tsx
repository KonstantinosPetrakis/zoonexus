import React, { useEffect, useState } from 'react';
import { RoomPhase, RoomSummary } from '@zoonexus/shared';
import { playUiClick, playUiHover } from '../audio';

interface RoomBrowserViewProps {
  playerName: string;
  rooms: RoomSummary[];
  errorMsg: string | null;
  onJoinRoom: (roomId: string) => void;
  onRefresh: () => void;
  onDisconnect: () => void;
}

const PHASE_LABEL: Record<RoomPhase, string> = {
  LOBBY: 'LOBBY',
  CHAMPION_SELECT: 'CHAMP SELECT',
  IN_GAME: 'IN GAME',
  POST_GAME: 'POST GAME',
};

const PHASE_CLASS: Record<RoomPhase, string> = {
  LOBBY: 'phase-lobby',
  CHAMPION_SELECT: 'phase-champ-select',
  IN_GAME: 'phase-in-game',
  POST_GAME: 'phase-post-game',
};

function getActionLabel(room: RoomSummary): string {
  if (room.canRejoin) return 'Rejoin Match';
  if (room.phase === 'LOBBY') {
    return room.playerCount >= room.maxPlayers ? 'Room Full' : 'Join Room';
  }
  if (room.phase === 'CHAMPION_SELECT') return 'Champ Select';
  if (room.phase === 'IN_GAME') return 'In Progress';
  return 'Finishing';
}

export const RoomBrowserView: React.FC<RoomBrowserViewProps> = ({
  playerName,
  rooms,
  errorMsg,
  onJoinRoom,
  onRefresh,
  onDisconnect,
}) => {
  const [elapsedSec, setElapsedSec] = useState(0);
  const hasShutdownTimer = rooms.some((r) => r.emptyShutdownSeconds !== undefined);

  useEffect(() => {
    setElapsedSec(0);
  }, [rooms]);

  useEffect(() => {
    if (!hasShutdownTimer) return;
    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [hasShutdownTimer]);

  return (
    <div className="view-fullscreen view-room-browser">
      <div className="lobby-header room-browser-header">
        <div className="room-browser-title-group">
          <h2>GAME ROOMS</h2>
          <span className="lobby-badge">{playerName}</span>
        </div>
        <div className="room-browser-header-actions">
          <button
            type="button"
            onMouseEnter={playUiHover}
            onClick={() => {
              playUiClick();
              onRefresh();
            }}
            className="btn-secondary"
          >
            Refresh
          </button>
          <button
            type="button"
            onMouseEnter={playUiHover}
            onClick={() => {
              playUiClick();
              onDisconnect();
            }}
            className="btn-secondary"
          >
            Disconnect
          </button>
        </div>
      </div>

      {errorMsg && <div className="error-banner room-browser-error">{errorMsg}</div>}

      <div className="room-browser-grid">
        {rooms.map((room) => {
          const canEnter =
            Boolean(room.canRejoin) ||
            (room.phase === 'LOBBY' && room.playerCount < room.maxPlayers);
          const remainingShutdown =
            room.emptyShutdownSeconds !== undefined
              ? Math.max(0, room.emptyShutdownSeconds - elapsedSec)
              : undefined;

          return (
            <div key={room.id} className="panel-card room-card">
              <div className="room-card-top">
                <h3 className="room-card-title">{room.name}</h3>
                <span className={`room-phase-badge ${PHASE_CLASS[room.phase]}`}>
                  {PHASE_LABEL[room.phase]}
                </span>
              </div>

              <div className="room-card-meta">
                <span className="room-player-count">
                  {room.playerCount} / {room.maxPlayers} Players
                </span>
                {remainingShutdown !== undefined && (
                  <span className="room-shutdown-note">
                    Empty — resetting in {remainingShutdown}s
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={!canEnter}
                onMouseEnter={() => {
                  if (canEnter) playUiHover();
                }}
                onClick={() => {
                  playUiClick();
                  onJoinRoom(room.id);
                }}
                className={room.canRejoin ? 'btn-primary room-join-btn btn-rejoin' : 'btn-primary room-join-btn'}
              >
                {getActionLabel(room)}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
