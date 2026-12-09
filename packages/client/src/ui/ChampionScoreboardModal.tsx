import React, { useMemo, useState } from 'react';
import { LobbyPlayer } from '@zoonexus/shared';
import { DEFAULT_CHAMPION_ID, SUMMONER_SPELL_REGISTRY } from '@zoonexus/content';
import { ObjectiveHudState, ScoreboardChampionState } from '../game/hud_sync';
import { ItemHoverTooltip } from './ItemHoverTooltip';
import { ScoreboardObjectivesBar } from './scoreboard/ScoreboardObjectivesBar';
import {
  ScoreboardHoverTarget,
  ScoreboardTeamSection,
} from './scoreboard/ScoreboardTeamSection';
import { hideImageOnError } from './shared/dom_hooks';
import { computeEffectiveSummonerCd, formatGameTime } from './shared/formatters';
import { computeTooltipPosition } from './ShopRecipeTree';

interface ChampionScoreboardModalProps {
  isOpen: boolean;
  isPinned: boolean;
  localTeam: 'blue' | 'red';
  champions: readonly ScoreboardChampionState[];
  lobbyPlayers: readonly LobbyPlayer[];
  gameTimeSeconds: number;
  objectives?: ObjectiveHudState | null;
  onClose?: () => void;
}

export function mergeChampionsWithLobby(
  champions: readonly ScoreboardChampionState[],
  lobbyPlayers: readonly LobbyPlayer[]
): ScoreboardChampionState[] {
  const lobbyById = new Map<string, LobbyPlayer>();
  for (const p of lobbyPlayers) {
    lobbyById.set(p.id, p);
  }

  const matchedPlayerIds = new Set<string>();
  const merged = champions.map((c) => {
    const lobby = c.playerId ? lobbyById.get(c.playerId) : undefined;
    if (lobby) matchedPlayerIds.add(lobby.id);
    return {
      ...c,
      playerName: c.playerName ?? lobby?.name,
      summonerSpells: c.summonerSpells ?? lobby?.summonerSpells,
    };
  });

  lobbyPlayers.forEach((p, idx) => {
    if (matchedPlayerIds.has(p.id)) return;
    merged.push({
      entityId: -1 - idx,
      playerId: p.id,
      playerName: p.name,
      championId: p.championId ?? DEFAULT_CHAMPION_ID,
      team: p.team,
      isLocalPlayer: false,
      level: 1,
      isDead: false,
      isVisible: false,
      kills: 0,
      deaths: 0,
      assists: 0,
      minionKills: 0,
      monsterKills: 0,
      inventory: [],
      activeElixir: null,
      summonerSpells: p.summonerSpells ?? { D: 'flash', F: 'ignite' },
    });
  });

  return merged;
}

const ScoreboardTooltip: React.FC<{ hovered: ScoreboardHoverTarget }> = ({ hovered }) => {
  const pos = computeTooltipPosition(hovered.anchorRect, 280, 290);

  if (hovered.kind === 'summoner') {
    const def = SUMMONER_SPELL_REGISTRY[hovered.spellId];
    const baseCd = computeEffectiveSummonerCd(
      def.cooldownSeconds,
      hovered.summonerCooldownReduction ?? 0
    );
    const remCd = hovered.cooldownRemaining ?? 0;

    return (
      <div
        className="shop-hover-tooltip scoreboard-hover-tooltip"
        style={{ top: `${pos.top}px`, left: `${pos.left}px`, width: '280px' }}
      >
        <div className="shop-hover-tooltip-head">
          <div className="scoreboard-tooltip-summoner-icon-wrap">
            <span className="scoreboard-summoner-fallback">{def.name.charAt(0)}</span>
            <img
              src={def.icon}
              alt={def.name}
              className="shop-hover-tooltip-icon"
              onError={hideImageOnError}
            />
          </div>
          <div className="shop-hover-tooltip-meta">
            <div className="shop-hover-tooltip-name">
              {def.name} <span className="item-tooltip-hotkey">[{hovered.slot}]</span>
            </div>
            <div className="shop-hover-tooltip-cost">
              {remCd > 0 ? `On Cooldown: ${remCd.toFixed(1)}s` : `Cooldown: ${baseCd}s`}
            </div>
          </div>
        </div>
        <div className="shop-hover-tooltip-desc">
          <p>{def.description}</p>
        </div>
      </div>
    );
  }

  return <ItemHoverTooltip hovered={hovered} className="scoreboard-hover-tooltip" />;
};

const ChampionScoreboardContent: React.FC<ChampionScoreboardModalProps> = ({
  isPinned,
  localTeam,
  champions,
  lobbyPlayers,
  gameTimeSeconds,
  objectives,
  onClose,
}) => {
  const [hovered, setHovered] = useState<ScoreboardHoverTarget | null>(null);

  const allChampions = useMemo(
    () => mergeChampionsWithLobby(champions, lobbyPlayers),
    [champions, lobbyPlayers]
  );

  const blueTeam = allChampions.filter((c) => c.team === 'blue');
  const redTeam = allChampions.filter((c) => c.team === 'red');

  return (
    <div
      className={`scoreboard-backdrop team-${localTeam}`}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseLeave={() => setHovered(null)}
    >
      <div className="scoreboard-panel">
        <header className="scoreboard-header">
          <div className="scoreboard-header-left">
            <h2 className="scoreboard-title">CHAMPIONS &amp; LOADOUTS</h2>
            <span className="scoreboard-time-pill">⏱️ {formatGameTime(gameTimeSeconds)}</span>
          </div>
          <div className="scoreboard-header-right">
            <span className="scoreboard-hint">
              {isPinned ? 'Click Close or press [Esc]' : 'Hold [Tab] • Hover items & spells'}
            </span>
            {isPinned && onClose && (
              <button
                type="button"
                className="shop-btn-close"
                onClick={onClose}
                title="Close Scoreboard [Esc]"
              >
                ✕
              </button>
            )}
          </div>
        </header>

        <div className="scoreboard-body">
          <ScoreboardObjectivesBar objectives={objectives} gameTimeSeconds={gameTimeSeconds} />
          <ScoreboardTeamSection
            team="blue"
            label="BLUE TEAM"
            members={blueTeam}
            localTeam={localTeam}
            onHoverChange={setHovered}
          />
          <ScoreboardTeamSection
            team="red"
            label="RED TEAM"
            members={redTeam}
            localTeam={localTeam}
            onHoverChange={setHovered}
          />
        </div>
      </div>

      {hovered && <ScoreboardTooltip hovered={hovered} />}
    </div>
  );
};

export const ChampionScoreboardModal: React.FC<ChampionScoreboardModalProps> = React.memo(
  (props) => {
    if (!props.isOpen) return null;
    return <ChampionScoreboardContent {...props} />;
  }
);
