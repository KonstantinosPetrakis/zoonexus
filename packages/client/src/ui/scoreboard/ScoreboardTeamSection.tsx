import React from 'react';
import { MAX_ITEM_SLOTS, SummonerSpellId } from '@zoonexus/shared';
import { getChampion, ITEM_CATALOG_BY_ID, SUMMONER_SPELL_REGISTRY } from '@zoonexus/content';
import { ScoreboardChampionState } from '../../game/hud_sync';
import { HoveredItemTarget } from '../ItemHoverTooltip';
import { hideImageOnError } from '../shared/dom_hooks';
import { formatCooldown } from '../shared/formatters';

export type ScoreboardHoverTarget =
  | ({ kind: 'item' } & HoveredItemTarget)
  | {
      kind: 'summoner';
      slot: 'D' | 'F';
      spellId: SummonerSpellId;
      cooldownRemaining?: number;
      summonerCooldownReduction?: number;
      anchorRect: DOMRect;
    };

interface ScoreboardTeamSectionProps {
  team: 'blue' | 'red';
  label: string;
  members: readonly ScoreboardChampionState[];
  localTeam: 'blue' | 'red';
  onHoverChange: (target: ScoreboardHoverTarget | null) => void;
}

export const ScoreboardTeamSection: React.FC<ScoreboardTeamSectionProps> = ({
  team,
  label,
  members,
  localTeam,
  onHoverChange,
}) => {
  const teamKills = members.reduce((sum, m) => sum + m.kills, 0);

  return (
    <section className={`scoreboard-team-section team-${team}`}>
      <div className="scoreboard-team-header">
        <span className={`scoreboard-team-dot ${team}`} />
        <span className="scoreboard-team-title">{label}</span>
        <span className="scoreboard-team-kills" title="Total Team Kills">
          ⚔ {teamKills}
        </span>
        <span className="scoreboard-team-count">{members.length}</span>
      </div>

      {members.length === 0 ? (
        <div className="scoreboard-empty-team">No champions on this team.</div>
      ) : (
        <div className="scoreboard-rows">
          {members.map((champ) => {
            const champDef = getChampion(champ.championId);
            const champName = champDef?.name ?? champ.championId;
            const displayName = champ.playerName || champName;
            const isEnemyInFog = champ.team !== localTeam && !champ.isVisible;
            const elixirEntry = champ.activeElixir
              ? ITEM_CATALOG_BY_ID[champ.activeElixir.itemId]
              : undefined;

            return (
              <div
                key={champ.entityId}
                className={`scoreboard-row ${champ.isLocalPlayer ? 'is-local' : ''} ${champ.isDead ? 'is-dead' : ''} ${isEnemyInFog ? 'is-fogged' : ''}`}
              >
                <div className="scoreboard-champ-col">
                  <div className="scoreboard-avatar-wrap">
                    <img
                      src={`/champion_icons/${champ.championId}.png`}
                      alt={champName}
                      className="scoreboard-avatar-img"
                    />
                    <span className="scoreboard-level-badge">{champ.level}</span>
                  </div>
                  <div className="scoreboard-names">
                    <div className="scoreboard-player-line">
                      <span className="scoreboard-player-name">{displayName}</span>
                      {champ.isLocalPlayer && <span className="scoreboard-tag you">YOU</span>}
                      {champ.isDead && (
                        <span className="scoreboard-tag dead">
                          {champ.respawnRemainingSec && champ.respawnRemainingSec > 0
                            ? `DEAD ${champ.respawnRemainingSec}s`
                            : 'DEAD'}
                        </span>
                      )}
                      {isEnemyInFog && !champ.isDead && (
                        <span className="scoreboard-tag fog" title="Not currently in team vision">
                          FOG
                        </span>
                      )}
                    </div>
                    <span className="scoreboard-champ-sub">{champName}</span>
                  </div>
                </div>

                <div className="scoreboard-summoners-col">
                  {(['D', 'F'] as const).map((slot) => {
                    const spellId = champ.summonerSpells?.[slot];
                    const def = spellId ? SUMMONER_SPELL_REGISTRY[spellId] : undefined;
                    const slotSnap = slot === 'D' ? champ.spellD : champ.spellF;
                    const cdRem = champ.team === localTeam ? (slotSnap?.cooldownRemaining ?? 0) : 0;

                    if (!def || !spellId) {
                      return <div key={slot} className="scoreboard-summoner-slot empty" />;
                    }

                    return (
                      <div
                        key={slot}
                        className={`scoreboard-summoner-slot ${cdRem > 0 ? 'on-cooldown' : ''}`}
                        onMouseEnter={(e) =>
                          onHoverChange({
                            kind: 'summoner',
                            slot,
                            spellId,
                            cooldownRemaining: cdRem,
                            summonerCooldownReduction: champ.summonerCooldownReduction,
                            anchorRect: e.currentTarget.getBoundingClientRect(),
                          })
                        }
                        onMouseLeave={() => onHoverChange(null)}
                      >
                        <span className="scoreboard-summoner-fallback">{def.name.charAt(0)}</span>
                        <img
                          src={def.icon}
                          alt={def.name}
                          className="scoreboard-slot-img"
                          onError={hideImageOnError}
                        />
                        <span className="scoreboard-slot-key">{slot}</span>
                        {cdRem > 0 && (
                          <span className="scoreboard-slot-cd">{formatCooldown(cdRem)}</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div
                  className="scoreboard-kda-col"
                  title={`Kills: ${champ.kills} • Deaths: ${champ.deaths} • Assists: ${champ.assists}`}
                >
                  <span className="scoreboard-stat-val">
                    <span className="kda-k">{champ.kills}</span>
                    <span className="kda-sep">/</span>
                    <span className="kda-d">{champ.deaths}</span>
                    <span className="kda-sep">/</span>
                    <span className="kda-a">{champ.assists}</span>
                  </span>
                  <span className="scoreboard-stat-label">KDA</span>
                </div>

                <div
                  className="scoreboard-cs-col"
                  title={`Minions: ${champ.minionKills} • Monsters: ${champ.monsterKills}`}
                >
                  <span className="scoreboard-stat-val">
                    {champ.minionKills + champ.monsterKills}
                  </span>
                  <span className="scoreboard-stat-label">CS</span>
                </div>

                <div className="scoreboard-items-col">
                  {Array.from({ length: MAX_ITEM_SLOTS }, (_, slotIdx) => {
                    const slotSnap = champ.inventory.find((s) => s.slotIndex === slotIdx);
                    const entry = slotSnap ? ITEM_CATALOG_BY_ID[slotSnap.itemId] : undefined;

                    if (!entry || !slotSnap) {
                      return <div key={slotIdx} className="scoreboard-item-slot empty" />;
                    }

                    return (
                      <div
                        key={slotIdx}
                        className="scoreboard-item-slot occupied"
                        onMouseEnter={(e) =>
                          onHoverChange({
                            kind: 'item',
                            itemId: entry.id,
                            slotSnap,
                            anchorRect: e.currentTarget.getBoundingClientRect(),
                          })
                        }
                        onMouseLeave={() => onHoverChange(null)}
                      >
                        <img src={entry.icon} alt={entry.name} className="scoreboard-slot-img" />
                        {slotSnap.countText && (
                          <span className="scoreboard-item-count">{slotSnap.countText}</span>
                        )}
                      </div>
                    );
                  })}

                  {elixirEntry && champ.activeElixir && (
                    <div
                      className="scoreboard-item-slot elixir"
                      onMouseEnter={(e) =>
                        onHoverChange({
                          kind: 'item',
                          itemId: elixirEntry.id,
                          elixirRemainingSec: champ.activeElixir?.remainingSec,
                          anchorRect: e.currentTarget.getBoundingClientRect(),
                        })
                      }
                      onMouseLeave={() => onHoverChange(null)}
                    >
                      <img
                        src={elixirEntry.icon}
                        alt={elixirEntry.name}
                        className="scoreboard-slot-img"
                      />
                      <span className="scoreboard-item-count">
                        {Math.ceil(champ.activeElixir.remainingSec)}s
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
