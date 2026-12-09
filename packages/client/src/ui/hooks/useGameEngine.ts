import { useEffect, useRef, useState } from 'react';
import {
  ChampionSpellsSnapshot,
  computeChampionStats,
  EntitySnapshot,
  EntityStatusEffects,
  getXPToNextLevel,
  MatchEndedPacket,
  PlayerLocationInfo,
  STARTING_GOLD,
} from '@zoonexus/shared';
import { ChampionDefinition, getChampionArchetype } from '@zoonexus/content';
import { PolylineRenderer } from '../../debug/polyline_editor/polyline_renderer';
import {
  getGraphicsSettings,
  GraphicsSettings,
  requiresEngineRecreate,
  subscribeGraphicsSettings,
} from '../../game/graphics_settings';
import {
  CastHudState,
  LocalCombatHudState,
  LocalItemHudState,
  MultiplayerEngineHandle,
  ObjectiveHudState,
  ScoreboardChampionState,
  startMultiplayerEngine,
} from '../../game/multiplayer_engine';
import { EngineLoadProgress } from '../../game/load_progress';
import { gameClient } from '../../network/game_client';
import { areGraphicsSettingsEqual } from '../shared/formatters';

interface UseGameEngineOptions {
  localTeam: 'blue' | 'red';
  localEntityId?: number;
  champDef: ChampionDefinition;
  debugPolylineEnabled: boolean;
  onToggleShop: () => void;
  onMatchEndedCleanup: () => void;
}

export function useGameEngine({
  localTeam,
  localEntityId,
  champDef,
  debugPolylineEnabled,
  onToggleShop,
  onMatchEndedCleanup,
}: UseGameEngineOptions) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const matchEndedRef = useRef(false);
  const graphicsRef = useRef<GraphicsSettings>(getGraphicsSettings());
  const activeHandleRef = useRef<MultiplayerEngineHandle | null>(null);

  const [engineRevision, setEngineRevision] = useState(0);
  const [engineHandle, setEngineHandle] = useState<MultiplayerEngineHandle | null>(null);
  const [arenaStatus, setArenaStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [loadProgress, setLoadProgress] = useState<EngineLoadProgress>({
    percent: 0,
    label: 'Preparing Harvest Valley…',
  });
  const [polylineRenderer, setPolylineRenderer] = useState<PolylineRenderer | null>(null);

  const [health, setHealth] = useState({
    current: champDef.baseStats.maxHealth,
    max: champDef.baseStats.maxHealth,
  });
  const [mana, setMana] = useState({
    current: champDef.baseStats.maxMana,
    max: champDef.baseStats.maxMana,
  });
  const [shield, setShield] = useState<{ current: number; max: number } | null>(null);
  const [progression, setProgression] = useState({
    level: 1,
    currentXP: 0,
    targetXP: getXPToNextLevel(1),
    gold: STARTING_GOLD,
  });
  const [location, setLocation] = useState<(PlayerLocationInfo & { x: number; z: number }) | null>(null);
  const [cameraLocked, setCameraLocked] = useState(false);
  const [gameTimeSeconds, setGameTimeSeconds] = useState(0);
  const [matchEndedPayload, setMatchEndedPayload] = useState<MatchEndedPacket | null>(null);
  const [showGameOverBanner, setShowGameOverBanner] = useState(false);
  const [recallInfo, setRecallInfo] = useState<{
    isRecalling: boolean;
    elapsed: number;
    duration: number;
  } | null>(null);
  const [castInfo, setCastInfo] = useState<CastHudState | null>(null);
  const [spells, setSpells] = useState<ChampionSpellsSnapshot | null>(null);
  const [statusEffects, setStatusEffects] = useState<EntityStatusEffects | null>(null);
  const [shopError, setShopError] = useState<string | null>(null);
  const [inspectedUnit, setInspectedUnit] = useState<EntitySnapshot | null>(null);
  const [scoreboardChampions, setScoreboardChampions] = useState<ScoreboardChampionState[]>([]);
  const [objectives, setObjectives] = useState<ObjectiveHudState | null>(null);
  const [combatStats, setCombatStats] = useState<LocalCombatHudState>({
    kills: 0,
    deaths: 0,
    assists: 0,
    minionKills: 0,
    monsterKills: 0,
  });
  const [itemHud, setItemHud] = useState<LocalItemHudState>(() => {
    const base = computeChampionStats(getChampionArchetype(champDef.id), 1);
    return {
      stats: {
        attackDamage: base.attackDamage,
        abilityPower: 0,
        armor: base.armor,
        magicResist: base.magicResist,
        moveSpeed: base.moveSpeed,
        healthRegenPer5s: base.healthRegenPer5s,
        manaRegenPer5s: base.manaRegenPer5s,
        attackSpeed: base.attackSpeed,
        attackRange: base.attackRange,
      },
      inventory: [],
      activeElixir: null,
      canUndoShop: false,
      isOnFountain: true,
      isDead: false,
      pendingItemSlot: null,
      pendingSpellSlot: null,
    };
  });

  useEffect(() => {
    let errorTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubError = gameClient.onShopError((reason) => {
      setShopError(reason);
      if (errorTimer) clearTimeout(errorTimer);
      errorTimer = setTimeout(() => setShopError(null), 3200);
    });
    return () => {
      unsubError();
      if (errorTimer) clearTimeout(errorTimer);
    };
  }, []);

  useEffect(() => {
    let bannerTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubMatchEnd = gameClient.onMatchEnded((payload) => {
      matchEndedRef.current = true;
      setMatchEndedPayload(payload);
      onMatchEndedCleanup();
      engineHandle?.cancelPendingCastTarget?.();

      if (engineHandle?.triggerNexusExplosion) {
        engineHandle.triggerNexusExplosion(payload.nexusPosition, payload.destroyedNexusTeam);
      }

      bannerTimer = setTimeout(() => {
        setShowGameOverBanner(true);
      }, 1400);
    });

    return () => {
      unsubMatchEnd();
      if (bannerTimer) clearTimeout(bannerTimer);
    };
  }, [engineHandle, onMatchEndedCleanup]);

  useEffect(() => {
    return subscribeGraphicsSettings((next) => {
      const prev = graphicsRef.current;
      graphicsRef.current = next;
      if (requiresEngineRecreate(prev, next)) {
        setEngineRevision((rev) => rev + 1);
      } else {
        void activeHandleRef.current?.applyGraphicsSettings?.(next);
      }
    });
  }, []);

  useEffect(() => {
    if (!canvasRef.current) return;
    setArenaStatus('loading');
    setLoadProgress({ percent: 0, label: 'Preparing Harvest Valley…' });

    const abortController = new AbortController();
    let isCancelled = false;
    let activeHandle: MultiplayerEngineHandle | null = null;
    const initialGraphics = getGraphicsSettings();
    graphicsRef.current = initialGraphics;

    (async () => {
      try {
        const handle = await startMultiplayerEngine({
          canvas: canvasRef.current!,
          localTeam,
          onVitalsUpdate: (h, m, sh) => {
            setHealth(h);
            setMana(m);
            setShield(sh ?? null);
          },
          onLocationUpdate: setLocation,
          initialLocalEntityId: localEntityId,
          onCameraLockUpdate: setCameraLocked,
          onGameTimeUpdate: setGameTimeSeconds,
          onProgressionUpdate: setProgression,
          onRecallUpdate: setRecallInfo,
          abortSignal: abortController.signal,
          onSpellsUpdate: setSpells,
          onStatusEffectsUpdate: setStatusEffects,
          onItemHudUpdate: setItemHud,
          onShopToggleRequest: () => {
            if (!matchEndedRef.current) onToggleShop();
          },
          onInspectedUnitUpdate: setInspectedUnit,
          onScoreboardUpdate: setScoreboardChampions,
          initialGraphics,
          onCastUpdate: setCastInfo,
          onObjectivesUpdate: setObjectives,
          onCombatStatsUpdate: setCombatStats,
          onLoadProgress: (progress) => {
            if (!isCancelled) setLoadProgress(progress);
          },
        });

        if (isCancelled || abortController.signal.aborted) {
          handle.dispose();
          return;
        }

        activeHandle = handle;
        activeHandleRef.current = handle;
        setEngineHandle(handle);

        const latestGraphics = graphicsRef.current;
        if (requiresEngineRecreate(initialGraphics, latestGraphics)) {
          setEngineRevision((rev) => rev + 1);
          return;
        }
        if (!areGraphicsSettingsEqual(latestGraphics, initialGraphics)) {
          void handle.applyGraphicsSettings?.(latestGraphics);
        }

        handle.scene.executeWhenReady(() => {
          if (!isCancelled) {
            setLoadProgress({ percent: 100, label: 'Ready' });
            setArenaStatus('ready');
          }
        }, true);

        if (debugPolylineEnabled) {
          setPolylineRenderer(new PolylineRenderer(handle.scene));
        }
      } catch (err) {
        if (!isCancelled && !abortController.signal.aborted) {
          setArenaStatus('failed');
          console.error('[GameView] Failed to start engine:', err);
        }
      }
    })();

    return () => {
      isCancelled = true;
      abortController.abort();
      if (activeHandleRef.current === activeHandle) activeHandleRef.current = null;
      if (activeHandle) {
        activeHandle.dispose();
      }
      setEngineHandle(null);
      setPolylineRenderer((prev) => {
        prev?.dispose();
        return null;
      });
    };
  }, [localTeam, debugPolylineEnabled, engineRevision]);

  useEffect(() => {
    if (localEntityId !== undefined && engineHandle) {
      engineHandle.setLocalEntityId?.(localEntityId);
    }
  }, [localEntityId, engineHandle]);

  return {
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
  };
}
