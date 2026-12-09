import { describe, expect, it, vi } from 'vitest';
import { LobbyPlayer } from '@zoonexus/shared';
import { HudSyncEmitter, ScoreboardChampionState } from '../src/game/hud_sync';
import { mergeChampionsWithLobby } from '../src/ui/ChampionScoreboardModal';

describe('Champion Scoreboard Sync & Lobby Merge', () => {
  it('merges unseen lobby players without duplicating matched live champions', () => {
    const live: ScoreboardChampionState[] = [
      {
        entityId: 1,
        playerId: 'p1',
        playerName: 'Alice',
        championId: 'kikicha',
        team: 'blue',
        isLocalPlayer: true,
        level: 4,
        isDead: false,
        isVisible: true,
        kills: 2,
        deaths: 1,
        assists: 3,
        minionKills: 14,
        monsterKills: 2,
        inventory: [
          { slotIndex: 0, itemId: '1001', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 },
        ],
        activeElixir: null,
        summonerSpells: { D: 'flash', F: 'ignite' },
      },
    ];

    const lobby: LobbyPlayer[] = [
      {
        id: 'p1',
        name: 'Alice',
        team: 'blue',
        ready: true,
        championId: 'kikicha',
        summonerSpells: { D: 'flash', F: 'ignite' },
      },
      {
        id: 'p2',
        name: 'Bob',
        team: 'red',
        ready: true,
        championId: 'kikicha',
        summonerSpells: { D: 'ghost', F: 'smite' },
      },
    ];

    const merged = mergeChampionsWithLobby(live, lobby);
    expect(merged).toHaveLength(2);
    expect(merged[0]?.playerName).toBe('Alice');
    expect(merged[0]?.kills).toBe(2);
    expect(merged[0]?.minionKills).toBe(14);
    expect(merged[0]?.monsterKills).toBe(2);
    expect(merged[0]?.inventory).toHaveLength(1);
    expect(merged[1]?.playerName).toBe('Bob');
    expect(merged[1]?.team).toBe('red');
    expect(merged[1]?.isVisible).toBe(false);
    expect(merged[1]?.kills).toBe(0);
    expect(merged[1]?.minionKills).toBe(0);
    expect(merged[1]?.summonerSpells).toEqual({ D: 'ghost', F: 'smite' });
  });

  it('diff-guards HudSyncEmitter.emitScoreboard against unchanged snapshots', () => {
    const emitter = new HudSyncEmitter();
    const cb = vi.fn();
    const base: ScoreboardChampionState[] = [
      {
        entityId: 1,
        playerId: 'p1',
        playerName: 'Alice',
        championId: 'kikicha',
        team: 'blue',
        isLocalPlayer: true,
        level: 1,
        isDead: false,
        isVisible: true,
        kills: 2,
        deaths: 1,
        assists: 3,
        minionKills: 14,
        monsterKills: 2,
        inventory: [],
        activeElixir: null,
        summonerSpells: { D: 'flash', F: 'heal' },
      },
    ];

    emitter.emitScoreboard(base, cb);
    emitter.emitScoreboard([{ ...base[0]! }], cb);
    expect(cb).toHaveBeenCalledTimes(1);

    emitter.emitScoreboard(
      [
        {
          ...base[0]!,
          inventory: [
            { slotIndex: 0, itemId: '1036', quantity: 1, cooldownRemaining: 0, maxCooldown: 0 },
          ],
        },
      ],
      cb
    );
    expect(cb).toHaveBeenCalledTimes(2);

    emitter.emitScoreboard([{ ...base[0]!, minionKills: 3, monsterKills: 1 }], cb);
    expect(cb).toHaveBeenCalledTimes(3);

    emitter.emitScoreboard([{ ...base[0]!, minionKills: 3, monsterKills: 1, kills: 1 }], cb);
    expect(cb).toHaveBeenCalledTimes(4);
  });

  it('diff-guards HudSyncEmitter.emitCombatStats against unchanged KDA and CS', () => {
    const emitter = new HudSyncEmitter();
    const cb = vi.fn();

    emitter.emitCombatStats(
      { kills: 0, deaths: 0, assists: 0, minionKills: 0, monsterKills: 0 },
      cb
    );
    emitter.emitCombatStats(
      { kills: 0, deaths: 0, assists: 0, minionKills: 0, monsterKills: 0 },
      cb
    );
    expect(cb).toHaveBeenCalledTimes(1);

    emitter.emitCombatStats(
      { kills: 0, deaths: 0, assists: 0, minionKills: 1, monsterKills: 0 },
      cb
    );
    emitter.emitCombatStats(
      { kills: 1, deaths: 0, assists: 2, minionKills: 1, monsterKills: 3 },
      cb
    );
    expect(cb).toHaveBeenCalledTimes(3);
  });
});
