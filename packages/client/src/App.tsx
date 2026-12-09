import React, { useEffect, useRef, useState } from 'react';
import { ChatMessage, RoomPhase, RoomStatePacket, RoomSummary } from '@zoonexus/shared';
import { audioManager, musicController, playUiPanelToggle, roomAudioController } from './audio';
import { GameInitPayload, gameClient } from './network/game_client';
import { ConnectView } from './ui/ConnectView';
import { RoomBrowserView } from './ui/RoomBrowserView';
import { LobbyView } from './ui/LobbyView';
import { ChampionSelectView } from './ui/ChampionSelectView';
import { GameView } from './ui/GameView';
import { ArenaLoadingOverlay } from './ui/ArenaLoadingOverlay';
import { SettingsModal } from './ui/SettingsModal';
import { isTypingElement } from './ui/shared/dom_hooks';
import { isPolylineDebugEnabled } from './debug/polyline_editor/config';

const PregameSettingsOverlay: React.FC<{
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
}> = ({ isOpen, onOpen, onClose }) => (
  <>
    <button
      type="button"
      className="pregame-settings-btn"
      onClick={onOpen}
      title="Open Settings [Esc]"
    >
      ⚙ Settings [Esc]
    </button>
    <SettingsModal isOpen={isOpen} onClose={onClose} />
  </>
);

export const App: React.FC = () => {
  const [connected, setConnected] = useState<boolean>(false);
  const [playerName, setPlayerName] = useState<string>('Summoner');
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [roomState, setRoomState] = useState<RoomStatePacket | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [gameInit, setGameInit] = useState<GameInitPayload | null>(null);
  const [exitedPostGame, setExitedPostGame] = useState<boolean>(false);
  const [isPregameSettingsOpen, setIsPregameSettingsOpen] = useState<boolean>(false);
  const roomPhaseRef = useRef<RoomPhase | null>(null);
  const localPlayerIdRef = useRef<string | null>(null);
  roomPhaseRef.current = roomState?.phase ?? null;
  localPlayerIdRef.current = localPlayerId;

  const isInPregameOverlayScope =
    connected &&
    (roomState === null ||
      roomState.phase === 'LOBBY' ||
      roomState.phase === 'CHAMPION_SELECT' ||
      (roomState.phase === 'POST_GAME' && exitedPostGame));

  useEffect(() => {
    audioManager.installUnlockListeners();
    audioManager.preloadClips([
      'sfx_ui_click',
      'sfx_ui_hover',
      'sfx_ui_lobby_join',
      'sfx_ui_lobby_ready',
      'sfx_ui_chat_lobby',
      'sfx_ui_chat_send',
      'sfx_ui_panel_open',
      'sfx_ui_panel_close',
    ]);

    const unsubWelcome = gameClient.onSessionWelcome((payload) => {
      setPlayerName(payload.playerName);
      setRooms(payload.rooms);
      setRoomError(null);
      setConnected(true);
    });

    const unsubRoomList = gameClient.onRoomList((nextRooms) => {
      setRooms(nextRooms);
    });

    const unsubRoomJoined = gameClient.onRoomJoined((payload) => {
      localPlayerIdRef.current = payload.playerId;
      setLocalPlayerId(payload.playerId);
      setChatMessages([]);
      setRoomError(null);
      setExitedPostGame(false);
      roomAudioController.onRoomJoined();
    });

    const unsubRoomLeft = gameClient.onRoomLeft(() => {
      localPlayerIdRef.current = null;
      setRoomState(null);
      setGameInit(null);
      setLocalPlayerId(null);
      setChatMessages([]);
      setExitedPostGame(false);
      roomAudioController.reset();
    });

    const unsubRoomError = gameClient.onRoomError((reason) => {
      setRoomError(reason);
      roomAudioController.onRoomError();
    });

    const unsubRoom = gameClient.onRoomState((state) => {
      setRoomState(state);
      roomAudioController.onRoomState(state, localPlayerIdRef.current);
      if (state.phase === 'LOBBY') {
        setGameInit(null);
        setExitedPostGame(false);
      }
      if (state.phase !== 'LOBBY' && state.phase !== 'CHAMPION_SELECT' && state.phase !== 'POST_GAME') {
        setIsPregameSettingsOpen(false);
      }
    });

    const unsubChat = gameClient.onChat((msg) => {
      setChatMessages((prev) => [...prev.slice(-49), msg]); // Keep last 50
      roomAudioController.onChatMessage(msg, roomPhaseRef.current, localPlayerIdRef.current);
    });

    const unsubGameInit = gameClient.onGameInit((init) => {
      localPlayerIdRef.current = init.localPlayerId;
      setLocalPlayerId(init.localPlayerId);
      setGameInit(init);
    });

    return () => {
      unsubWelcome();
      unsubRoomList();
      unsubRoomJoined();
      unsubRoomLeft();
      unsubRoomError();
      unsubRoom();
      unsubChat();
      unsubGameInit();
    };
  }, []);

  useEffect(() => {
    if (!isInPregameOverlayScope) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isPregameSettingsOpen || (e.code !== 'Escape' && e.key !== 'Escape')) return;
      if (isTypingElement(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      playUiPanelToggle(true);
      setIsPregameSettingsOpen(true);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isInPregameOverlayScope, isPregameSettingsOpen]);

  // When polyline debugging is enabled via VITE_DEBUGGING_CREATE_POLYLINES=true, open map directly
  if (isPolylineDebugEnabled()) {
    return <GameView localTeam="blue" chatMessages={[]} />;
  }

  const handleConnect = async (name: string, url: string) => {
    setPlayerName(name);
    setRoomError(null);
    await gameClient.connect(url, name);
    setConnected(true);
  };

  const handleDisconnect = () => {
    roomAudioController.reset();
    gameClient.disconnect();
    setConnected(false);
    setRooms([]);
    setRoomState(null);
    setGameInit(null);
    setLocalPlayerId(null);
    setChatMessages([]);
    setRoomError(null);
    setExitedPostGame(false);
    setIsPregameSettingsOpen(false);
  };

  const handleJoinRoom = (roomId: string) => {
    setRoomError(null);
    gameClient.joinRoom(roomId);
  };

  const handleLeaveRoom = () => {
    gameClient.leaveRoom();
  };

  const handleReturnToLobby = () => {
    musicController.stopMusic(0.45);
    gameClient.returnToLobby();
    setExitedPostGame(true);
    setGameInit(null);
  };

  if (!connected) {
    return <ConnectView onConnect={handleConnect} />;
  }

  if (!roomState) {
    return (
      <>
        <RoomBrowserView
          playerName={playerName}
          rooms={rooms}
          errorMsg={roomError}
          onJoinRoom={handleJoinRoom}
          onRefresh={() => gameClient.listRooms()}
          onDisconnect={handleDisconnect}
        />
      <PregameSettingsOverlay
        isOpen={isPregameSettingsOpen}
        onOpen={() => {
          playUiPanelToggle(true);
          setIsPregameSettingsOpen(true);
        }}
        onClose={() => {
          playUiPanelToggle(false);
          setIsPregameSettingsOpen(false);
        }}
      />
      </>
    );
  }

  if (roomState.phase === 'LOBBY' || (roomState.phase === 'POST_GAME' && exitedPostGame)) {
    return (
      <>
        <LobbyView
          roomState={roomState}
          chatMessages={chatMessages}
          localPlayerName={playerName}
          localPlayerId={localPlayerId}
          isWaitingForPostGame={roomState.phase === 'POST_GAME' && exitedPostGame}
          onLeaveRoom={handleLeaveRoom}
        />
      <PregameSettingsOverlay
        isOpen={isPregameSettingsOpen}
        onOpen={() => {
          playUiPanelToggle(true);
          setIsPregameSettingsOpen(true);
        }}
        onClose={() => {
          playUiPanelToggle(false);
          setIsPregameSettingsOpen(false);
        }}
      />
      </>
    );
  }

  if (roomState.phase === 'CHAMPION_SELECT') {
    return (
      <>
        <ChampionSelectView
          roomState={roomState}
          chatMessages={chatMessages}
          localPlayerId={localPlayerId}
          localPlayerName={playerName}
        />
      <PregameSettingsOverlay
        isOpen={isPregameSettingsOpen}
        onOpen={() => {
          playUiPanelToggle(true);
          setIsPregameSettingsOpen(true);
        }}
        onClose={() => {
          playUiPanelToggle(false);
          setIsPregameSettingsOpen(false);
        }}
      />
      </>
    );
  }

  // Phase is IN_GAME or POST_GAME: wait for game_init so GameView mounts with the player's true team
  if (!gameInit) {
    return (
      <div className="game-container">
        <ArenaLoadingOverlay progress={{ percent: 0, label: 'Connecting to match…' }} />
      </div>
    );
  }

  return (
    <GameView
      localTeam={gameInit.team}
      localChampionId={gameInit.championId}
      chatMessages={chatMessages}
      localEntityId={gameInit.entityId}
      lobbyPlayers={roomState.players}
      onExitToTitle={handleReturnToLobby}
      onLeaveMatch={handleLeaveRoom}
    />
  );
};
