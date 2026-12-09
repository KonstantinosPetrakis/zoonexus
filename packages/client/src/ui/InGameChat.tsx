import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChatMessage } from '@zoonexus/shared';
import { playUiChatSend } from '../audio';
import { gameClient } from '../network/game_client';
import { ChatLine } from './ChatBox';

const INACTIVITY_HIDE_MS = 5000;

interface InGameChatProps {
  messages: ChatMessage[];
  disabled?: boolean;
}

export const InGameChat: React.FC<InGameChatProps> = React.memo(({ messages, disabled = false }) => {
  const [isVisible, setIsVisible] = useState(() => messages.length > 0);
  const [isInputOpen, setIsInputOpen] = useState(false);
  const [inputVal, setInputVal] = useState('');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isInputOpenRef = useRef(isInputOpen);
  const disabledRef = useRef(disabled);
  const inputValRef = useRef(inputVal);
  const messageCountRef = useRef(messages.length);
  const prevLatestIdRef = useRef<string | undefined>(messages[messages.length - 1]?.id);

  isInputOpenRef.current = isInputOpen;
  disabledRef.current = disabled;
  inputValRef.current = inputVal;
  messageCountRef.current = messages.length;

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current === null) return;
    clearTimeout(hideTimerRef.current);
    hideTimerRef.current = null;
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = setTimeout(() => {
      setIsVisible(false);
      hideTimerRef.current = null;
    }, INACTIVITY_HIDE_MS);
  }, [clearHideTimer]);

  const scrollToBottom = useCallback(() => {
    if (!messagesRef.current) return;
    messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
  }, []);

  const closeInputMode = useCallback(
    (clearText: boolean) => {
      setIsInputOpen(false);
      if (clearText) setInputVal('');
      inputRef.current?.blur();

      if (messageCountRef.current === 0) {
        clearHideTimer();
        setIsVisible(false);
        return;
      }
      scheduleHide();
    },
    [clearHideTimer, scheduleHide]
  );

  const submitAndClose = useCallback(() => {
    const text = inputValRef.current.trim();
    if (text) {
      playUiChatSend();
      gameClient.sendChat(text);
    }
    closeInputMode(true);
  }, [closeInputMode]);

  useEffect(() => {
    if (messageCountRef.current > 0) {
      scrollToBottom();
      scheduleHide();
    }
    return () => clearHideTimer();
  }, [clearHideTimer, scheduleHide, scrollToBottom]);

  const latestMessageId = messages[messages.length - 1]?.id;
  useEffect(() => {
    if (!latestMessageId || latestMessageId === prevLatestIdRef.current) return;
    prevLatestIdRef.current = latestMessageId;
    setIsVisible(true);
    scrollToBottom();
    if (!isInputOpenRef.current) {
      scheduleHide();
    }
  }, [latestMessageId, scheduleHide, scrollToBottom]);

  useEffect(() => {
    if (!isInputOpen) return;
    clearHideTimer();
    inputRef.current?.focus();
    scrollToBottom();
  }, [clearHideTimer, isInputOpen, scrollToBottom]);

  useEffect(() => {
    if (disabled && isInputOpen) {
      closeInputMode(false);
    }
  }, [closeInputMode, disabled, isInputOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.repeat) return;
      const isEnter = e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter';

      if (isInputOpenRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          closeInputMode(true);
          return;
        }
        if (isEnter) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          submitAndClose();
        }
        return;
      }

      if (!isEnter || disabledRef.current) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (
        e.target instanceof HTMLElement &&
        (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')
      ) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      clearHideTimer();
      setIsVisible(true);
      setIsInputOpen(true);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [clearHideTimer, closeInputMode, submitAndClose]);

  useEffect(() => {
    if (!isInputOpen) return;

    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && containerRef.current?.contains(e.target)) return;
      closeInputMode(false);
    };
    const onWindowBlur = () => closeInputMode(false);

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [closeInputMode, isInputOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitAndClose();
  };

  const stateClass = isInputOpen ? 'visible input-open' : isVisible ? 'visible' : '';

  return (
    <div
      ref={containerRef}
      className={`in-game-chat ${stateClass}`}
      aria-hidden={!isVisible && !isInputOpen}
    >
      <div ref={messagesRef} className="in-game-chat-messages">
        <div className="in-game-chat-spacer" />
        {messages.map((m) => (
          <ChatLine key={m.id} message={m} />
        ))}
      </div>

      {isInputOpen && (
        <form onSubmit={handleSubmit} className="in-game-chat-input-form">
          <span className="in-game-chat-prompt">&gt;</span>
          <input
            ref={inputRef}
            type="text"
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            placeholder="Type a message... (Enter to send, Esc to cancel)"
            className="in-game-chat-input"
            maxLength={240}
          />
        </form>
      )}
    </div>
  );
});
