import React, { useEffect, useMemo, useRef } from 'react';
import { Scene } from '@babylonjs/core';
import {
  ChampionSpellsSnapshot,
  EntityStatusEffects,
  getXPToNextLevel,
  HARVEST_VALLEY_MAP,
  ITEM_ID,
  PlayerLocationInfo,
} from '@zoonexus/shared';
import { resolveChampion } from '@zoonexus/content';
import {
  CastHudState,
  LocalCombatHudState,
  LocalItemHudState,
  MultiplayerEngineHandle,
} from '@client/game/multiplayer_engine';
import { MinimapEntityMarker, MinimapFrameData } from '@client/game/minimap_types';
import { GameOverOverlay } from '@client/ui/GameOverOverlay';
import { HudInventoryDock } from '@client/ui/hud/HudInventoryDock';
import { HudPortraitPanel } from '@client/ui/hud/HudPortraitPanel';
import { HudTopBar } from '@client/ui/hud/HudTopBar';
import { HudVitalsAndSpells } from '@client/ui/hud/HudVitalsAndSpells';
import { Minimap } from '@client/ui/Minimap';
import { getClientSettings } from '@client/settings/client_settings';
import { AspectPreset } from '../promo_types';

export interface PromoHudState {
  visible: boolean;
  championId: string;
  team: 'blue' | 'red';
  level: number;
  health: { current: number; max: number };
  mana: { current: number; max: number };
  shield: { current: number; max: number } | null;
  gold: number;
  gameTimeSeconds: number;
  combatStats: LocalCombatHudState;
  location: (PlayerLocationInfo & { x: number; z: number }) | null;
  spells: ChampionSpellsSnapshot;
  statusEffects: EntityStatusEffects | null;
  castInfo: CastHudState | null;
  itemHud: LocalItemHudState;
  minimapEntities: readonly MinimapEntityMarker[];
  cameraFootprint: readonly { x: number; z: number }[];
}

export interface PromoVictoryState {
  visible: boolean;
  winningTeam: 'blue' | 'red';
  destroyedNexusTeam: 'blue' | 'red';
}

export interface PromoLogoStageState {
  visible: boolean;
  frames: readonly ImageBitmap[];
  frameIndex: number;
  scale: number;
  opacity: number;
  offsetYpx: number;
  glowStrength: number;
}

export interface PromoOverlayProps {
  aspect: AspectPreset;
  hud: PromoHudState | null;
  victory: PromoVictoryState | null;
  logoStage: PromoLogoStageState | null;
  babylonScene: Scene | null;
}

export function createDefaultKikichaHudState(): PromoHudState {
  return {
    visible: false,
    championId: 'kikicha',
    team: 'blue',
    level: 11,
    health: { current: 1420, max: 1420 },
    mana: { current: 960, max: 960 },
    shield: null,
    gold: 1640,
    gameTimeSeconds: 1124,
    combatStats: {
      kills: 4,
      deaths: 1,
      assists: 3,
      minionKills: 128,
      monsterKills: 14,
    },
    location: {
      areaName: 'Middle River',
      floor: 1,
      elevation: 0,
      isOnRamp: false,
      x: -12,
      z: 10,
    },
    spells: {
      spellPoints: 0,
      passiveMilestone: 2,
      P: { rank: 1, cooldownRemaining: 0, maxCooldown: 10, manaCost: 0, canUpgrade: false },
      Q: { rank: 5, cooldownRemaining: 0, maxCooldown: 4.2, manaCost: 55, canUpgrade: false },
      W: { rank: 3, cooldownRemaining: 0, maxCooldown: 9.0, manaCost: 70, canUpgrade: false },
      E: { rank: 2, cooldownRemaining: 0, maxCooldown: 11.0, manaCost: 60, canUpgrade: false },
      R: { rank: 2, cooldownRemaining: 0, maxCooldown: 75.0, manaCost: 100, canUpgrade: false },
      D: { rank: 1, cooldownRemaining: 0, maxCooldown: 240, manaCost: 0, canUpgrade: false },
      F: { rank: 1, cooldownRemaining: 0, maxCooldown: 180, manaCost: 0, canUpgrade: false },
      summonerSpells: { D: 'flash', F: 'ignite' },
    },
    statusEffects: null,
    castInfo: null,
    itemHud: {
      stats: {
        attackDamage: 74,
        abilityPower: 268,
        armor: 62,
        magicResist: 48,
        moveSpeed: 395,
        healthRegenPer5s: 11,
        manaRegenPer5s: 22,
        attackSpeed: 0.78,
        attackRange: 550,
      },
      inventory: [
        { slotIndex: 0, itemId: ITEM_ID.SERAPHS_EMBRACE, quantity: 1, stacks: 1, cooldownRemaining: 0, maxCooldown: 0 },
        { slotIndex: 1, itemId: ITEM_ID.LIANDRYS_TORMENT, quantity: 1, stacks: 1, cooldownRemaining: 0, maxCooldown: 0 },
        { slotIndex: 2, itemId: ITEM_ID.BANSHEES_VEIL, quantity: 1, stacks: 1, cooldownRemaining: 0, maxCooldown: 0 },
        { slotIndex: 3, itemId: '3020', quantity: 1, stacks: 1, cooldownRemaining: 0, maxCooldown: 0 },
        { slotIndex: 4, itemId: ITEM_ID.SPELLBINDER, quantity: 1, stacks: 1, cooldownRemaining: 0, maxCooldown: 0 },
        { slotIndex: 5, itemId: '2003', quantity: 2, stacks: 2, cooldownRemaining: 0, maxCooldown: 0 },
      ],
      activeElixir: { itemId: ITEM_ID.ELIXIR_OF_SORCERY, remainingSec: 112, durationSec: 180 },
      canUndoShop: false,
      isOnFountain: false,
      isDead: false,
      pendingItemSlot: null,
      pendingSpellSlot: null,
    },
    minimapEntities: [],
    cameraFootprint: [
      { x: -25, z: -2 },
      { x: 1, z: -2 },
      { x: 1, z: 22 },
      { x: -25, z: 22 },
    ],
  };
}

const PromoLogoCanvas: React.FC<{ state: PromoLogoStageState }> = ({ state }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || state.frames.length === 0) return;
    const bmp = state.frames[Math.max(0, Math.min(state.frames.length - 1, state.frameIndex))];
    if (!bmp) return;

    if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
      canvas.width = bmp.width;
      canvas.height = bmp.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0);
  }, [state.frames, state.frameIndex]);

  const sizePx = 'min(52vw, 52vh)';
  const dropShadowPx = Math.round(18 + state.glowStrength * 34);

  return (
    <div className="promo-logo-stage" style={{ opacity: state.opacity }}>
      <canvas
        ref={canvasRef}
        style={{
          width: sizePx,
          height: sizePx,
          objectFit: 'contain',
          transform: `translateY(${state.offsetYpx.toFixed(1)}px) scale(${state.scale.toFixed(4)})`,
          filter: `drop-shadow(0 0 ${dropShadowPx}px rgba(132, 245, 72, ${(0.45 + state.glowStrength * 0.45).toFixed(2)})) drop-shadow(0 18px 34px rgba(0, 0, 0, 0.78))`,
        }}
      />
    </div>
  );
};

export const PromoOverlayRoot: React.FC<PromoOverlayProps> = ({
  aspect,
  hud,
  victory,
  logoStage,
  babylonScene,
}) => {
  const minimapListenersRef = useRef(new Set<(frame: MinimapFrameData) => void>());

  const mockEngineHandle = useMemo<MultiplayerEngineHandle | null>(() => {
    if (!babylonScene) return null;
    return {
      dispose: () => {},
      scene: babylonScene,
      setGroundClickHandler: () => {},
      setLocalEntityId: () => {},
      getMapData: () => HARVEST_VALLEY_MAP,
      subscribeMinimapFrame: (listener) => {
        minimapListenersRef.current.add(listener);
        return () => {
          minimapListenersRef.current.delete(listener);
        };
      },
    };
  }, [babylonScene]);

  useEffect(() => {
    if (!hud || !hud.visible) return;
    const frame: MinimapFrameData = {
      gameTimeSeconds: hud.gameTimeSeconds,
      localTeam: hud.team,
      entities: hud.minimapEntities,
      cameraFootprint: hud.cameraFootprint,
      fogMask: null,
    };
    for (const listener of minimapListenersRef.current) {
      listener(frame);
    }
  }, [hud]);

  const champDef = resolveChampion(hud?.championId ?? 'kikicha');
  const targetXP = getXPToNextLevel(hud?.level ?? 11);
  const currentXP = Math.floor(targetXP * 0.62);
  const aspectClass = aspect === '9:16' ? 'promo-aspect-9-16' : '';

  return (
    <>
      {hud?.visible && (
        <div className={`hud-overlay team-${hud.team} promo-hud-mode ${aspectClass}`}>
          <HudTopBar
            localTeam={hud.team}
            showTeamAndPosition={true}
            cameraLockLabel="Y"
            cameraLocked={true}
            scoreboardLabel="TAB"
            isFullscreen={false}
            gameTimeSeconds={hud.gameTimeSeconds}
            combatStats={hud.combatStats}
            location={hud.location}
            onToggleScoreboard={() => {}}
            onToggleFullscreen={() => {}}
            onOpenSettings={() => {}}
          />

          <HudPortraitPanel
            champDef={champDef}
            isDead={false}
            level={hud.level}
            currentXP={currentXP}
            targetXP={targetXP}
            spellPoints={hud.spells.spellPoints}
            stats={hud.itemHud.stats ?? undefined}
          />

          <div className="hud-bottom">
            <HudVitalsAndSpells
              champDef={champDef}
              health={hud.health}
              mana={hud.mana}
              shield={hud.shield}
              level={hud.level}
              spells={hud.spells}
              statusEffects={hud.statusEffects}
              itemHud={hud.itemHud}
              castInfo={hud.castInfo}
              recallInfo={null}
              isShiftPressed={false}
              spellHotkeyLabels={{ Q: 'Q', W: 'W', E: 'E', R: 'R', D: 'D', F: 'F' }}
              recallLabel="B"
              engineHandle={mockEngineHandle}
              inventoryDock={
                <HudInventoryDock
                  itemHud={hud.itemHud}
                  gold={hud.gold}
                  shopLabel="P"
                  keyBindings={getClientSettings().keybinds.bindings}
                  engineHandle={mockEngineHandle}
                  onToggleShop={() => {}}
                />
              }
            />
          </div>

          <div className="hud-bottom-right">
            <Minimap engineHandle={mockEngineHandle} cameraLocked={true} />
          </div>
        </div>
      )}

      {victory?.visible && (
        <div className="promo-clean-victory">
          <GameOverOverlay
            isWinner={true}
            winningTeam={victory.winningTeam}
            destroyedNexusTeam={victory.destroyedNexusTeam}
            onReturnToTitle={() => {}}
            initialCountdown={8}
          />
        </div>
      )}

      {logoStage?.visible && <PromoLogoCanvas state={logoStage} />}
    </>
  );
};
