import { describe, it, expect, vi } from 'vitest';
import { GameEventBus, ChampionKillEvent, AltarCapturedEvent } from '../../src/events/game_events';

describe('GameEventBus', () => {
  it('dispatches typed events to registered listeners', () => {
    const bus = new GameEventBus();
    const handler = vi.fn();

    bus.on('champion:kill', handler);

    const killEvent: ChampionKillEvent = {
      gameTime: 120,
      victimId: 10,
      killerId: 5,
      killerTeam: 'blue',
      assistIds: [6, 7],
      isFirstBlood: true,
      victimLevel: 3,
      killerLevel: 3,
    };

    bus.emit('champion:kill', killEvent);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(killEvent);
  });

  it('unsubscribes listeners cleanly', () => {
    const bus = new GameEventBus();
    const handler = vi.fn();

    const unsubscribe = bus.on('altar:captured', handler);

    const event: AltarCapturedEvent = {
      gameTime: 200,
      altarId: 'altar_west',
      capturedByTeam: 'blue',
      contributingChampionIds: [1, 2],
    };

    bus.emit('altar:captured', event);
    expect(handler).toHaveBeenCalledTimes(1);

    unsubscribe();
    bus.emit('altar:captured', event);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('clears all listeners on reset', () => {
    const bus = new GameEventBus();
    const handler1 = vi.fn();
    const handler2 = vi.fn();

    bus.on('champion:kill', handler1);
    bus.on('altar:captured', handler2);

    bus.clear();

    bus.emit('champion:kill', {
      gameTime: 100,
      victimId: 1,
      killerId: 2,
      killerTeam: 'red',
      assistIds: [],
      isFirstBlood: false,
      victimLevel: 1,
      killerLevel: 1,
    });

    expect(handler1).not.toHaveBeenCalled();
    expect(handler2).not.toHaveBeenCalled();
  });
});
