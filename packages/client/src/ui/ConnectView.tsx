import React, { useState } from 'react';
import { playUiClick } from '../audio';

interface ConnectViewProps {
  onConnect: (playerName: string, serverUrl: string) => Promise<void>;
}

export const ConnectView: React.FC<ConnectViewProps> = ({ onConnect }) => {
  const [playerName, setPlayerName] = useState('Summoner');
  const [serverUrl, setServerUrl] = useState(import.meta.env.VITE_SERVER_URL || 'ws://localhost:3000');
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playerName.trim() || !serverUrl.trim()) return;
    playUiClick();

    setConnecting(true);
    setErrorMsg(null);

    try {
      await onConnect(playerName.trim(), serverUrl.trim());
    } catch {
      setErrorMsg('Failed to connect to game server. Is it running? (pnpm dev:server)');
      setConnecting(false);
    }
  };

  return (
    <div className="view-fullscreen view-connect">
      <div className="panel-card connect-card">
        <img
          src="/hud/hud_foliage_flourish.png"
          alt=""
          aria-hidden="true"
          className="hv-pregame-flourish tl"
        />
        <img
          src="/hud/hud_foliage_flourish.png"
          alt=""
          aria-hidden="true"
          className="hv-pregame-flourish tr"
        />

        <div className="connect-crest-wrap" aria-hidden="true">
          <img
            src="/hud/zoonexus.png"
            alt=""
            className="connect-crest-logo"
          />
        </div>

        <div className="logo-title">
          <h1>ZOONEXUS</h1>
        </div>

        <form onSubmit={handleSubmit} className="connect-form">
          <div className="form-group">
            <label>Player Nickname</label>
            <input
              type="text"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="Enter name"
              required
            />
          </div>

          <div className="form-group">
            <label>Game Server Address</label>
            <input
              type="text"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="ws://localhost:3000"
              required
            />
          </div>

          {errorMsg && <div className="error-banner">{errorMsg}</div>}

          <button type="submit" disabled={connecting} className="btn-primary connect-btn">
            {connecting ? 'Connecting...' : 'Enter Game Lobby'}
          </button>
        </form>
      </div>
    </div>
  );
};
