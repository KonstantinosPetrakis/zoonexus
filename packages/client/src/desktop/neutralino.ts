import * as Neutralino from '@neutralinojs/lib';

export function isNeutralinoApp(): boolean {
  return typeof window !== 'undefined' && 'NL_PORT' in window;
}

export async function setCursorConfinement(confined: boolean): Promise<void> {
  if (!isNeutralinoApp()) {
    return;
  }
  try {
    await Neutralino.computer.setMouseGrabbing(confined);
  } catch {
    // Graceful fallback if unsupported on platform/display server (e.g. Wayland)
  }
}

export async function initDesktopApp(): Promise<void> {
  if (!isNeutralinoApp()) {
    return;
  }

  Neutralino.init();

  Neutralino.events.on('windowClose', () => {
    void setCursorConfinement(false);
    Neutralino.app.exit();
  });

  // Ensure 100% fullscreen
  try {
    await Neutralino.window.setFullScreen();
  } catch {
    // Graceful fallback if window API is not ready
  }

  // Confine cursor within window to prevent mouse escaping to secondary monitors
  await setCursorConfinement(true);

  // Automatically recapture cursor when window gains focus, release on blur (e.g. Alt-Tab)
  Neutralino.events.on('windowFocus', () => {
    void setCursorConfinement(true);
  });

  Neutralino.events.on('windowBlur', () => {
    void setCursorConfinement(false);
  });

  window.addEventListener('focus', () => {
    void setCursorConfinement(true);
  });

  window.addEventListener('blur', () => {
    void setCursorConfinement(false);
  });

  window.addEventListener('pointerdown', () => {
    void setCursorConfinement(true);
  });
}
