import { useEffect } from 'react';
import { MultiplayerEngineHandle } from '../../game/multiplayer_engine';
import { isTypingElement } from '../shared/dom_hooks';

interface UseGameHotkeysOptions {
  scoreboardCode: string;
  isShopOpen: boolean;
  isTabPinned: boolean;
  isSettingsOpen: boolean;
  matchEndedRef: React.MutableRefObject<boolean>;
  activeHandleRef: React.MutableRefObject<MultiplayerEngineHandle | null>;
  setIsShiftPressed: React.Dispatch<React.SetStateAction<boolean>>;
  setIsTabHeld: React.Dispatch<React.SetStateAction<boolean>>;
  setIsTabPinned: React.Dispatch<React.SetStateAction<boolean>>;
  setIsSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setShowPerfStats: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useGameHotkeys({
  scoreboardCode,
  isShopOpen,
  isTabPinned,
  isSettingsOpen,
  matchEndedRef,
  activeHandleRef,
  setIsShiftPressed,
  setIsTabHeld,
  setIsTabPinned,
  setIsSettingsOpen,
  setShowPerfStats,
}: UseGameHotkeysOptions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setIsShiftPressed(true);
      const isTyping = isTypingElement(e.target);

      if (scoreboardCode && e.code === scoreboardCode && !e.ctrlKey && !e.altKey) {
        if (isTyping || isShopOpen || isSettingsOpen || matchEndedRef.current) return;
        e.preventDefault();
        if (!e.repeat) setIsTabHeld(true);
        return;
      }

      if (e.code === 'Escape' || e.key === 'Escape') {
        if (isSettingsOpen || isShopOpen) return;
        e.preventDefault();
        e.stopPropagation();
        if (activeHandleRef.current?.cancelTargetingOrAttackMove?.()) return;
        if (isTabPinned) {
          setIsTabPinned(false);
          return;
        }
        setIsSettingsOpen(true);
        return;
      }

      if (
        e.ctrlKey &&
        !e.shiftKey &&
        !e.altKey &&
        (e.code === 'KeyF' || e.key === 'f' || e.key === 'F')
      ) {
        if (isTyping || isSettingsOpen) return;
        e.preventDefault();
        e.stopPropagation();
        setShowPerfStats((prev) => !prev);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setIsShiftPressed(false);
      if (scoreboardCode && e.code === scoreboardCode) setIsTabHeld(false);
    };

    const onBlur = () => {
      setIsTabHeld(false);
      setIsShiftPressed(false);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    isShopOpen,
    isTabPinned,
    isSettingsOpen,
    scoreboardCode,
    matchEndedRef,
    activeHandleRef,
    setIsShiftPressed,
    setIsTabHeld,
    setIsTabPinned,
    setIsSettingsOpen,
    setShowPerfStats,
  ]);
}
