import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAMPION_REGISTRY, KIKICHA } from '@zoonexus/content';
import { WebSocket } from 'ws';
import { LobbyCoordinator, LobbySocket } from '../src/room/lobby_coordinator';

function createMockSocket(): LobbySocket {
  return {
    readyState: WebSocket.OPEN,
    send: vi.fn(),
  };
}

describe('LobbyCoordinator Champion Select Lock-In Countdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not shorten countdown to 5s until all players lock in', () => {
    const lobby = new LobbyCoordinator();
    const onCountdownZero = vi.fn();

    const p1Id = lobby.addPlayer(createMockSocket(), 'Alice');
    const p2Id = lobby.addPlayer(createMockSocket(), 'Bob');
    const p1 = lobby.players.get(p1Id)!;
    const p2 = lobby.players.get(p2Id)!;

    expect(p1.lobbyData.championId).toBeUndefined();
    expect(p2.lobbyData.championId).toBeUndefined();

    lobby.toggleReady(p1, true, onCountdownZero);
    lobby.toggleReady(p2, true, onCountdownZero);

    expect(lobby.getRoomState().phase).toBe('CHAMPION_SELECT');
    expect(lobby.getRoomState().countdownSeconds).toBe(30);

    // Only one player locks in -> countdown must remain at 30s
    lobby.selectChampion(p1, 'kikicha');
    expect(lobby.getRoomState().countdownSeconds).toBe(30);
    expect(p1.lobbyData.championId).toBe('kikicha');
    expect(p2.lobbyData.championId).toBeUndefined();

    // Advance 2 seconds; still waiting on second player
    vi.advanceTimersByTime(2000);
    expect(lobby.getRoomState().countdownSeconds).toBe(28);

    // Second player locks in -> countdown jumps to 5s
    lobby.selectChampion(p2, 'kikicha');
    expect(lobby.getRoomState().countdownSeconds).toBe(5);
    expect(onCountdownZero).not.toHaveBeenCalled();

    vi.advanceTimersByTime(5000);
    expect(onCountdownZero).toHaveBeenCalledTimes(1);
    lobby.clearCountdown();
  });

  it('shortens countdown to 5s when the only remaining unlocked player disconnects', () => {
    const lobby = new LobbyCoordinator();
    const onCountdownZero = vi.fn();
    const onRoomEmptied = vi.fn();

    const p1Id = lobby.addPlayer(createMockSocket(), 'Alice');
    const p2Id = lobby.addPlayer(createMockSocket(), 'Bob');
    const p1 = lobby.players.get(p1Id)!;
    const p2 = lobby.players.get(p2Id)!;

    lobby.toggleReady(p1, true, onCountdownZero);
    lobby.toggleReady(p2, true, onCountdownZero);
    lobby.selectChampion(p1, 'kikicha');
    expect(lobby.getRoomState().countdownSeconds).toBe(30);

    lobby.removePlayer(p2Id, onRoomEmptied);
    expect(onRoomEmptied).not.toHaveBeenCalled();
    expect(lobby.getRoomState().countdownSeconds).toBe(5);
    lobby.clearCountdown();
  });

  it('clears previous champion selections when returning to lobby and starting a new match', () => {
    const lobby = new LobbyCoordinator();
    const onCountdownZero = vi.fn();

    const p1Id = lobby.addPlayer(createMockSocket(), 'Alice');
    const p2Id = lobby.addPlayer(createMockSocket(), 'Bob');
    const p1 = lobby.players.get(p1Id)!;
    const p2 = lobby.players.get(p2Id)!;

    lobby.toggleReady(p1, true, onCountdownZero);
    lobby.toggleReady(p2, true, onCountdownZero);
    lobby.selectChampion(p1, 'kikicha');
    lobby.selectChampion(p2, 'kikicha');
    expect(lobby.getRoomState().countdownSeconds).toBe(5);

    lobby.resetToLobby();
    expect(p1.lobbyData.championId).toBeUndefined();
    expect(p2.lobbyData.championId).toBeUndefined();

    lobby.toggleReady(p1, true, onCountdownZero);
    lobby.toggleReady(p2, true, onCountdownZero);
    expect(lobby.getRoomState().countdownSeconds).toBe(30);

    lobby.selectChampion(p1, 'kikicha');
    expect(lobby.getRoomState().countdownSeconds).toBe(30);
    lobby.clearCountdown();
  });

  it('tracks and broadcasts hoveredChampionId, blocks hover after lock-in, and clears on lock-in/reset', () => {
    CHAMPION_REGISTRY.test_hero = { ...KIKICHA, id: 'test_hero', name: 'Test Hero' };
    try {
      const lobby = new LobbyCoordinator();
      const onCountdownZero = vi.fn();

      const p1Id = lobby.addPlayer(createMockSocket(), 'Alice');
      const p2Id = lobby.addPlayer(createMockSocket(), 'Bob');
      const p1 = lobby.players.get(p1Id)!;
      const p2 = lobby.players.get(p2Id)!;

      // Hover outside CHAMPION_SELECT is ignored
      lobby.hoverChampion(p1, 'kikicha');
      expect(p1.lobbyData.hoveredChampionId).toBeUndefined();

      lobby.toggleReady(p1, true, onCountdownZero);
      lobby.toggleReady(p2, true, onCountdownZero);

      // Invalid champion ID is ignored
      lobby.hoverChampion(p1, 'unknown_hero');
      expect(p1.lobbyData.hoveredChampionId).toBeUndefined();

      // Valid hover updates hoveredChampionId without shortening countdown
      lobby.hoverChampion(p1, 'kikicha');
      lobby.hoverChampion(p2, 'test_hero');
      expect(p1.lobbyData.hoveredChampionId).toBe('kikicha');
      expect(p2.lobbyData.hoveredChampionId).toBe('test_hero');
      expect(lobby.getRoomState().countdownSeconds).toBe(30);

      // Lock-in sets championId and clears hoveredChampionId
      lobby.selectChampion(p1, 'test_hero');
      expect(p1.lobbyData.championId).toBe('test_hero');
      expect(p1.lobbyData.hoveredChampionId).toBeUndefined();

      // Hover after lock-in is ignored
      lobby.hoverChampion(p1, 'kikicha');
      expect(p1.lobbyData.championId).toBe('test_hero');
      expect(p1.lobbyData.hoveredChampionId).toBeUndefined();

      // Reset to lobby clears hoveredChampionId
      lobby.resetToLobby();
      expect(p2.lobbyData.hoveredChampionId).toBeUndefined();
      lobby.clearCountdown();
    } finally {
      delete CHAMPION_REGISTRY.test_hero;
    }
  });
});
