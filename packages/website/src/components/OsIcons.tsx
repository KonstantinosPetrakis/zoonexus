import React from 'react';

export const WindowsIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="zn-os-icon" aria-hidden="true" fill="currentColor">
    <path d="M2 3.5 10.8 2.2v8.8H2V3.5zm9.9-1.5L22 0.5v10.5H11.9V2zM2 12.1h8.8v8.8L2 19.6v-7.5zm9.9 0H22v10.4l-10.1-1.5v-8.9z" />
  </svg>
);

export const AppleIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="zn-os-icon" aria-hidden="true" fill="currentColor">
    <path d="M16.36 12.84c-.02-2.2 1.8-3.27 1.88-3.32-1.03-1.5-2.62-1.7-3.18-1.73-1.34-.14-2.64.8-3.32.8-.7 0-1.75-.78-2.89-.76-1.48.02-2.86.87-3.62 2.2-1.56 2.7-.4 6.68 1.1 8.86.75 1.07 1.62 2.27 2.77 2.22 1.12-.04 1.54-.72 2.9-.72 1.34 0 1.73.72 2.9.69 1.2-.02 1.96-1.08 2.68-2.16.86-1.24 1.2-2.46 1.22-2.52-.03-.02-2.42-.93-2.44-3.56zM14.18 6.38c.61-.75 1.03-1.78.91-2.82-.88.04-1.97.59-2.6 1.33-.56.65-1.06 1.71-.93 2.72.99.08 2.0-.5 2.62-1.23z" />
  </svg>
);

export const LinuxIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="zn-os-icon" aria-hidden="true" fill="currentColor">
    <path d="M12 2c-2.5 0-4.2 1.9-4.2 4.9 0 1.5.4 2.7-.4 4-1.2 1.9-2.8 4-2.8 6.4 0 2.1 1.4 3.5 3.3 3.7.4.6 1.3 1 2.4 1h3.4c1.1 0 2-.4 2.4-1 1.9-.2 3.3-1.6 3.3-3.7 0-2.4-1.6-4.5-2.8-6.4-.8-1.3-.4-2.5-.4-4C16.2 3.9 14.5 2 12 2zm-1.6 4.4c.4 0 .8.4.8.9s-.4.9-.8.9-.8-.4-.8-.9.4-.9.8-.9zm3.2 0c.4 0 .8.4.8.9s-.4.9-.8.9-.8-.4-.8-.9.4-.9.8-.9zm-1.6 2.2c1 0 1.8.5 1.8 1s-.8 1-1.8 1-1.8-.5-1.8-1 .8-1 1.8-1zm0 3.2c2.1 0 3.8 2.2 3.8 5 0 1.9-.9 3-2.1 3.3h-3.4c-1.2-.3-2.1-1.4-2.1-3.3 0-2.8 1.7-5 3.8-5z" />
  </svg>
);

export const SoundIcon: React.FC<{ unmuted: boolean }> = ({ unmuted }) =>
  unmuted ? (
    <svg viewBox="0 0 24 24" className="zn-nav-icon" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" className="zn-nav-icon" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" />
      <line x1="23" y1="9" x2="17" y2="15" />
      <line x1="17" y1="9" x2="23" y2="15" />
    </svg>
  );

export const ArrowDownIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="zn-scroll-arrow" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="4" x2="12" y2="19" />
    <polyline points="6 13 12 19 18 13" />
  </svg>
);
