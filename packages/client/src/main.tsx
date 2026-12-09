import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { initDesktopApp } from './desktop/neutralino';
import './styles/index.css';

// Initialize Neutralino desktop runtime if running inside native app shell
void initDesktopApp();

// Preload custom Harvest Valley cursors so buttons, loading screens, and canvas never flash OS cursors
if (typeof Image !== 'undefined') {
  const defaultCursor = new Image();
  defaultCursor.src = '/hud/cursor_default.png';
  const attackCursor = new Image();
  attackCursor.src = '/hud/cursor_attack.png';
}

// Prevent browser context menu globally on right-click across the entire application
window.addEventListener('contextmenu', (e) => e.preventDefault());

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
