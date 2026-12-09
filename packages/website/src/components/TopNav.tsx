import React, { useState } from 'react';
import { assetUrl } from '../data/assets';
import { getGithubRepoUrl } from '../data/downloads';
import { SoundIcon } from './OsIcons';

interface TopNavProps {
  isSoundOn: boolean;
  onToggleSound: () => void;
  onNavigateHome: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  isSoundOn,
  onToggleSound,
  onNavigateHome,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const githubUrl = getGithubRepoUrl();

  const handleHomeClick = () => {
    setMenuOpen(false);
    onNavigateHome();
  };

  return (
    <header className="zn-topbar">
      <button type="button" className="zn-brand-btn" onClick={handleHomeClick}>
        <img src={assetUrl('images/zoonexus.png')} alt="" className="zn-brand-crest" />
        <span className="zn-brand-wordmark">ZOONEXUS</span>
      </button>

      <div className="zn-topbar-actions">
        <nav className="zn-topbar-links" aria-label="Primary">
          <button type="button" className="zn-topbar-link" onClick={handleHomeClick}>
            HOME
          </button>
          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="zn-topbar-link"
          >
            GITHUB
          </a>
        </nav>

        <button
          type="button"
          className={`zn-sound-btn ${isSoundOn ? 'is-unmuted' : ''}`}
          onClick={onToggleSound}
          aria-pressed={isSoundOn}
        >
          <SoundIcon unmuted={isSoundOn} />
          <span>{isSoundOn ? 'SOUND ON' : 'SOUND OFF'}</span>
        </button>

        <button
          type="button"
          className="zn-menu-toggle"
          aria-expanded={menuOpen}
          aria-label="Toggle navigation menu"
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          <span />
          <span />
          <span />
        </button>
      </div>

      {menuOpen && (
        <div className="zn-mobile-drawer">
          <button type="button" className="zn-mobile-drawer-item" onClick={handleHomeClick}>
            HOME
          </button>
          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="zn-mobile-drawer-item"
            onClick={() => setMenuOpen(false)}
          >
            GITHUB
          </a>
        </div>
      )}
    </header>
  );
};
