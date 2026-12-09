import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChatMessage, LobbyPlayer } from '@zoonexus/shared';
import { DEFAULT_CHAMPION_ID, resolveChampion } from '@zoonexus/content';
import { playShopToggleSound, playUiClick, playUiPanelToggle } from '../audio';
import {
  formatKeyCode,
  getClientSettings,
  PersistedClientSettings,
  subscribeClientSettings,
} from '../settings/client_settings';
import { isPolylineDebugEnabled } from '../debug/polyline_editor/config';
import { PolylineEditorUI } from '../debug/polyline_editor/PolylineEditorUI';
import { SettingsModal } from './SettingsModal';
import { InGameChat } from './InGameChat';
import { GameOverOverlay } from './GameOverOverlay';
import { Minimap } from './Minimap';
import { ShopModal, ShopTab } from './ShopModal';
import { ChampionScoreboardModal } from './ChampionScoreboardModal';
import { UnitInspectPanel } from './UnitInspectPanel';
import { PerfStatsOverlay } from './PerfStatsOverlay';
import { ArenaLoadingOverlay } from './ArenaLoadingOverlay';
import { useGameEngine } from './hooks/useGameEngine';
import { useGameHotkeys } from './hooks/useGameHotkeys';
import { HudTopBar } from './hud/HudTopBar';
import { HudPortraitPanel } from './hud/HudPortraitPanel';
import { HudVitalsAndSpells } from './hud/HudVitalsAndSpells';
import { HudInventoryDock } from './hud/HudInventoryDock';

interface GameViewProps {
  localTeam: 'blue' | 'red';
  localChampionId?: string;
  chatMessages: ChatMessage[];
  localEntityId?: number;
  lobbyPlayers?: readonly LobbyPlayer[];
  onExitToTitle?: () => void;
  onLeaveMatch?: () => void;
}

export const GameView: React.FC<GameViewProps> = ({
  localTeam,
  localChampionId = DEFAULT_CHAMPION_ID,
  chatMessages,
  localEntityId,
  lobbyPlayers = [],
  onExitToTitle,
  onLeaveMatch,
}) => {
  const champDef = resolveChampion(localChampionId);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [debugPolylineEnabled] = useState<boolean>(() => isPolylineDebugEnabled());
  const [isShiftPressed, setIsShiftPressed] = useState(false);
  const [isShopOpen, setIsShopOpen] = useState(false);
  const [shopTab, setShopTab] = useState<ShopTab>(champDef.role);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [clientSettings, setClientSettings] = useState<PersistedClientSettings>(() => getClientSettings());
  const [isTabHeld, setIsTabHeld] = useState(false);
  const [isTabPinned, setIsTabPinned] = useState(false);
  const [showPerfStats, setShowPerfStats] = useState(false);

  const handleToggleShop = useCallback(() => {
    setIsShopOpen((prev) => !prev);
  }, []);

  const handleMatchEndedCleanup = useCallback(() => {
    setIsShopOpen(false);
    setIsTabHeld(false);
    setIsTabPinned(false);
  }, []);

  const prevShopOpenRef = useRef(false);
  const prevSettingsOpenRef = useRef(false);
  const prevScoreboardOpenRef = useRef(false);

  const {
    canvasRef,
    matchEndedRef,
    activeHandleRef,
    engineRevision,
    engineHandle,
    arenaStatus,
    loadProgress,
    polylineRenderer,
    health,
    mana,
    shield,
    progression,
    location,
    cameraLocked,
    gameTimeSeconds,
    matchEndedPayload,
    showGameOverBanner,
    recallInfo,
    castInfo,
    spells,
    statusEffects,
    shopError,
    inspectedUnit,
    setInspectedUnit,
    scoreboardChampions,
    objectives,
    combatStats,
    itemHud,
  } = useGameEngine({
    localTeam,
    localEntityId,
    champDef,
    debugPolylineEnabled,
    onToggleShop: handleToggleShop,
    onMatchEndedCleanup: handleMatchEndedCleanup,
  });

  useEffect(() => subscribeClientSettings(setClientSettings), []);

  const isScoreboardOpen = (isTabHeld || isTabPinned) && !isShopOpen && !matchEndedPayload;

  useEffect(() => {
    if (prevShopOpenRef.current === isShopOpen) return;
    prevShopOpenRef.current = isShopOpen;
    if (!matchEndedRef.current) {
      if (engineHandle?.notifyShopOpenChange) {
        engineHandle.notifyShopOpenChange(isShopOpen);
      } else {
        playShopToggleSound(isShopOpen);
      }
    }
  }, [isShopOpen, engineHandle, matchEndedRef]);

  useEffect(() => {
    if (prevSettingsOpenRef.current === isSettingsOpen) return;
    prevSettingsOpenRef.current = isSettingsOpen;
    playUiPanelToggle(isSettingsOpen);
  }, [isSettingsOpen]);

  useEffect(() => {
    if (prevScoreboardOpenRef.current === isScoreboardOpen) return;
    prevScoreboardOpenRef.current = isScoreboardOpen;
    if (!matchEndedRef.current) {
      playUiPanelToggle(isScoreboardOpen);
    }
  }, [isScoreboardOpen, matchEndedRef]);

  const scoreboardCode = clientSettings.keybinds.bindings.scoreboard;

  useGameHotkeys({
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
  });

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    void (async () => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        } else {
          await document.exitFullscreen();
        }
      } catch (err) {
        console.warn('Fullscreen transition failed:', err);
      }
    })();
  }, []);

  const handleToggleScoreboard = useCallback(() => {
    if (!prevShopOpenRef.current && !matchEndedRef.current) setIsTabPinned((prev) => !prev);
  }, [matchEndedRef]);

  const handleToggleFullscreenClick = useCallback(() => {
    playUiClick();
    toggleFullscreen();
  }, [toggleFullscreen]);

  const handleOpenSettings = useCallback(() => setIsSettingsOpen(true), []);
  const handleCloseSettings = useCallback(() => setIsSettingsOpen(false), []);
  const handleCloseShop = useCallback(() => setIsShopOpen(false), []);
  const handleCloseScoreboard = useCallback(() => {
    setIsTabPinned(false);
    setIsTabHeld(false);
  }, []);
  const handleCloseInspect = useCallback(() => {
    playUiClick();
    setInspectedUnit(null);
  }, [setInspectedUnit]);
  const handleToggleShopClick = useCallback(() => {
    if (!matchEndedRef.current) handleToggleShop();
  }, [handleToggleShop, matchEndedRef]);
  const handleShopIntent = useCallback(
    (action: 'buy' | 'sell' | 'undo') => engineHandle?.notifyShopIntent?.(action),
    [engineHandle]
  );

  const keyBindings = clientSettings.keybinds.bindings;
  const cameraLockLabel = useMemo(() => formatKeyCode(keyBindings.cameraLock), [keyBindings.cameraLock]);
  const scoreboardLabel = useMemo(() => formatKeyCode(keyBindings.scoreboard), [keyBindings.scoreboard]);
  const recallLabel = useMemo(() => formatKeyCode(keyBindings.recall), [keyBindings.recall]);
  const shopLabel = useMemo(() => formatKeyCode(keyBindings.shop), [keyBindings.shop]);
  const spellHotkeyLabels = useMemo<Record<'Q' | 'W' | 'E' | 'R' | 'D' | 'F', string>>(
    () => ({
      Q: formatKeyCode(keyBindings.spellQ),
      W: formatKeyCode(keyBindings.spellW),
      E: formatKeyCode(keyBindings.spellE),
      R: formatKeyCode(keyBindings.spellR),
      D: formatKeyCode(keyBindings.spellD),
      F: formatKeyCode(keyBindings.spellF),
    }),
    [
      keyBindings.spellQ,
      keyBindings.spellW,
      keyBindings.spellE,
      keyBindings.spellR,
      keyBindings.spellD,
      keyBindings.spellF,
    ]
  );
  const inventoryDock = useMemo(
    () => (
      <HudInventoryDock
        itemHud={itemHud}
        gold={progression.gold}
        shopLabel={shopLabel}
        keyBindings={keyBindings}
        engineHandle={engineHandle}
        onToggleShop={handleToggleShopClick}
      />
    ),
    [itemHud, progression.gold, shopLabel, keyBindings, engineHandle, handleToggleShopClick]
  );

  return (
    <div className="game-container">
      <canvas key={engineRevision} id="renderCanvas" ref={canvasRef} />
      {arenaStatus !== 'ready' && (
        <ArenaLoadingOverlay
          progress={loadProgress}
          isFailed={arenaStatus === 'failed'}
        />
      )}

      {debugPolylineEnabled && (
        <PolylineEditorUI
          renderer={polylineRenderer}
          onRegisterClickHandler={(handler) => engineHandle?.setGroundClickHandler(handler)}
        />
      )}

      <div className={`hud-overlay team-${localTeam}`}>
        <HudTopBar
          localTeam={localTeam}
          showTeamAndPosition={clientSettings.misc.showTeamAndPosition}
          cameraLockLabel={cameraLockLabel}
          cameraLocked={cameraLocked}
          scoreboardLabel={scoreboardLabel}
          isFullscreen={isFullscreen}
          gameTimeSeconds={gameTimeSeconds}
          combatStats={combatStats}
          location={location}
          onToggleScoreboard={handleToggleScoreboard}
          onToggleFullscreen={handleToggleFullscreenClick}
          onOpenSettings={handleOpenSettings}
        />

        <PerfStatsOverlay visible={showPerfStats} />

        {itemHud.isDead && (itemHud.respawnRemainingSec ?? 0) > 0 && (
          <div className="respawn-timer-banner" role="status" aria-live="polite">
            <span className="respawn-timer-label">RESPAWNING IN</span>
            <span className="respawn-timer-value">{itemHud.respawnRemainingSec}s</span>
          </div>
        )}

        <UnitInspectPanel unit={inspectedUnit} onClose={handleCloseInspect} />
        <InGameChat messages={chatMessages} disabled={showGameOverBanner} />

        <HudPortraitPanel
          champDef={champDef}
          isDead={itemHud.isDead}
          respawnRemainingSec={itemHud.respawnRemainingSec}
          level={progression.level}
          currentXP={progression.currentXP}
          targetXP={progression.targetXP}
          spellPoints={spells?.spellPoints}
          stats={itemHud.stats ?? undefined}
        />

        <div className="hud-bottom">
          <HudVitalsAndSpells
            champDef={champDef}
            health={health}
            mana={mana}
            shield={shield}
            level={progression.level}
            spells={spells}
            statusEffects={statusEffects}
            itemHud={itemHud}
            castInfo={castInfo}
            recallInfo={recallInfo}
            isShiftPressed={isShiftPressed}
            spellHotkeyLabels={spellHotkeyLabels}
            recallLabel={recallLabel}
            engineHandle={engineHandle}
            inventoryDock={inventoryDock}
          />
        </div>

        <div className="hud-bottom-right">
          <Minimap engineHandle={engineHandle} cameraLocked={cameraLocked} />
        </div>
      </div>

      {isShopOpen && !matchEndedPayload && (
        <ShopModal
          isOpen
          onClose={handleCloseShop}
          currentGold={progression.gold}
          championLevel={progression.level}
          championRole={champDef.role}
          championName={champDef.name}
          hasSmite={
            spells?.summonerSpells?.D === 'smite' || spells?.summonerSpells?.F === 'smite'
          }
          inventory={itemHud.inventory}
          activeElixir={itemHud.activeElixir}
          canUndoShop={itemHud.canUndoShop}
          isOnFountain={itemHud.isOnFountain}
          isDead={itemHud.isDead}
          shopError={shopError}
          localTeam={localTeam}
          activeTab={shopTab}
          onTabChange={setShopTab}
          onShopIntent={handleShopIntent}
        />
      )}

      {isScoreboardOpen && (
        <ChampionScoreboardModal
          isOpen
          isPinned={isTabPinned}
          localTeam={localTeam}
          champions={scoreboardChampions}
          lobbyPlayers={lobbyPlayers}
          gameTimeSeconds={gameTimeSeconds}
          objectives={objectives}
          onClose={handleCloseScoreboard}
        />
      )}

      {isSettingsOpen && (
        <SettingsModal
          isOpen
          onClose={handleCloseSettings}
          onLeaveMatch={onLeaveMatch}
        />
      )}

      {showGameOverBanner && matchEndedPayload && (
        <GameOverOverlay
          isWinner={matchEndedPayload.winningTeam === localTeam}
          winningTeam={matchEndedPayload.winningTeam}
          destroyedNexusTeam={matchEndedPayload.destroyedNexusTeam}
          onReturnToTitle={onExitToTitle ?? (() => {})}
        />
      )}
    </div>
  );
};
