import React, { useEffect, useRef, useState } from 'react';
import { assetUrl } from '../data/assets';
import {
  DownloadTarget,
  getDownloadTargets,
  MacArchitecture,
  OperatingSystem,
} from '../data/downloads';
import { AppleIcon, ArrowDownIcon, LinuxIcon, WindowsIcon } from './OsIcons';

interface OverviewSectionProps {
  videoSrc: string | null;
  isSoundOn: boolean;
  releaseTag: string | null;
  onScrollToLore: () => void;
}

function renderOsIcon(os: OperatingSystem): React.ReactNode {
  if (os === 'win') return <WindowsIcon />;
  if (os === 'mac') return <AppleIcon />;
  return <LinuxIcon />;
}

export const OverviewSection: React.FC<OverviewSectionProps> = ({
  videoSrc,
  isSoundOn,
  releaseTag,
  onScrollToLore,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [macArch, setMacArch] = useState<MacArchitecture>('arm64');

  const clientTargets: DownloadTarget[] = getDownloadTargets('client', macArch);
  const serverTargets: DownloadTarget[] = getDownloadTargets('server', macArch);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !isSoundOn;
    if (isSoundOn) {
      video.volume = 0.7;
    }
    void video.play().catch(() => {
      // Browser autoplay policy may restrict unmuted play before interaction
    });
  }, [isSoundOn, videoSrc]);

  return (
    <section id="overview" className="zn-section zn-overview" aria-label="Overview and Downloads">
      {videoSrc && (
        <video
          ref={videoRef}
          key={videoSrc}
          src={videoSrc}
          autoPlay
          loop
          playsInline
          muted={!isSoundOn}
          preload="auto"
          className="zn-bg-video"
        />
      )}
      <div className="zn-overview-scrim" aria-hidden="true" />

      <div className="zn-overview-content">
        <div className="zn-hero-lockup">
          <img
            src={assetUrl('images/zoonexus_logo_vertical.png')}
            alt="Zoonexus"
            className="zn-hero-vertical-logo"
          />
          <p className="zn-hero-kicker">THE NEXT GENERATION OPEN MOBA</p>
          <p className="zn-hero-tagline">
            Assemble your squad. Conquer the Nexus. Master the arena.
          </p>
        </div>

        <div className="zn-download-panel">
          <div className="zn-download-panel-header">
            <span className="zn-download-heading">DOWNLOAD CLIENT</span>
            <div className="zn-arch-row">
              {releaseTag && <span className="zn-release-pill">{releaseTag}</span>}
              <div className="zn-mac-arch-switch" role="group" aria-label="macOS architecture">
                <button
                  type="button"
                  className={`zn-arch-btn ${macArch === 'arm64' ? 'is-active' : ''}`}
                  onClick={() => setMacArch('arm64')}
                >
                  Mac Apple Silicon
                </button>
                <button
                  type="button"
                  className={`zn-arch-btn ${macArch === 'x64' ? 'is-active' : ''}`}
                  onClick={() => setMacArch('x64')}
                >
                  Intel x64
                </button>
              </div>
            </div>
          </div>

          <div className="zn-download-grid">
            {clientTargets.map((target) => (
              <a
                key={target.os}
                href={target.url}
                download={target.filename}
                className="zn-dl-btn"
                title={`Download ${target.filename}`}
              >
                {renderOsIcon(target.os)}
                <span>{target.label}</span>
              </a>
            ))}
          </div>

          <div className="zn-download-subhead">RUN SERVER</div>
          <div className="zn-download-grid">
            {serverTargets.map((target) => (
              <a
                key={target.os}
                href={target.url}
                download={target.filename}
                className="zn-dl-btn"
                title={`Download ${target.filename}`}
              >
                {renderOsIcon(target.os)}
                <span>{target.label}</span>
              </a>
            ))}
          </div>
        </div>
      </div>

      <button type="button" className="zn-scroll-cue" onClick={onScrollToLore}>
        <ArrowDownIcon />
        <span>SCROLL TO EXPLORE LORE</span>
      </button>
    </section>
  );
};
