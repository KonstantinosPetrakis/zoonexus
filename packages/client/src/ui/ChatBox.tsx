import React, { useState } from 'react';
import { ChatMessage } from '@zoonexus/shared';
import { playUiChatSend } from '../audio';
import { gameClient } from '../network/game_client';

interface ChatLineProps {
  message: ChatMessage;
}

export const ChatLine: React.FC<ChatLineProps> = ({ message }) => {
  const isSystem = message.senderName === 'System';
  const teamClass = message.team ? `team-${message.team}` : '';
  return (
    <div className={`chat-line ${isSystem ? 'chat-system' : ''}`}>
      <span className={`chat-author ${teamClass}`}>
        {message.senderName}:
      </span>
      <span className="chat-text"> {message.text}</span>
    </div>
  );
};

interface ChatBoxProps {
  messages: ChatMessage[];
  compact?: boolean;
}

export const ChatBox: React.FC<ChatBoxProps> = ({ messages, compact = false }) => {
  const [inputVal, setInputVal] = useState('');

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputVal.trim();
    if (!text) return;
    playUiChatSend();
    gameClient.sendChat(text);
    setInputVal('');
  };

  return (
    <div className={`chat-box ${compact ? 'chat-box-compact' : ''}`}>
      <div className="chat-messages">
        {messages.map((m) => (
          <ChatLine key={m.id} message={m} />
        ))}
      </div>
      <form onSubmit={handleSend} className="chat-input-form">
        <input
          type="text"
          placeholder="Press Enter to chat..."
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          className="chat-input"
        />
        <button type="submit" className="chat-send-btn">
          Send
        </button>
      </form>
    </div>
  );
};
