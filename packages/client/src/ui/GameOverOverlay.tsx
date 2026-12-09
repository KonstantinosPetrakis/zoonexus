import React, { useEffect, useState } from 'react';

interface GameOverOverlayProps {
  isWinner: boolean;
  winningTeam: 'blue' | 'red';
  destroyedNexusTeam: 'blue' | 'red';
  onReturnToTitle: () => void;
  initialCountdown?: number;
}

export const GameOverOverlay: React.FC<GameOverOverlayProps> = ({
  isWinner,
  winningTeam: _winningTeam,
  destroyedNexusTeam,
  onReturnToTitle,
  initialCountdown = 8,
}) => {
  const [countdown, setCountdown] = useState<number>(initialCountdown);

  useEffect(() => {
    if (countdown <= 0) {
      onReturnToTitle();
      return;
    }

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          onReturnToTitle();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [countdown, onReturnToTitle]);

  const nexusTeamLabel = destroyedNexusTeam.toUpperCase();

  return (
    <div className={`game-over-backdrop ${isWinner ? 'victory' : 'defeat'}`}>
      <div className="game-over-modal">
        <div className="game-over-crest">
          {isWinner ? <span className="crest-icon victory-icon">👑</span> : <span className="crest-icon defeat-icon">⚔️</span>}
        </div>

        <h1 className="game-over-title">
          {isWinner ? 'VICTORY' : 'DEFEAT'}
        </h1>

        <div className="game-over-subtitle">
          {isWinner
            ? `The ${nexusTeamLabel} Nexus has been destroyed!`
            : `Your Nexus has been shattered!`}
        </div>

        <div className="game-over-actions">
          <div className="game-over-countdown">
            Returning to lobby in <strong>{countdown}s</strong>...
          </div>
          <button
            type="button"
            className={`btn-primary game-over-return-btn ${isWinner ? 'btn-victory' : 'btn-defeat'}`}
            onClick={onReturnToTitle}
          >
            Return to Lobby
          </button>
        </div>
      </div>
    </div>
  );
};
