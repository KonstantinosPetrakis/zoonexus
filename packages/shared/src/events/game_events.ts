import { ObjectiveType } from '../combat/types';
import { MonsterTypeId } from '../jungle/types';

export interface BaseGameEvent {
  gameTime: number;
}

export interface UnitDeathEvent extends BaseGameEvent {
  victimId: number;
  killerId?: number;
  killerTeam?: 'blue' | 'red';
  assistEntityIds: number[];
  victimType: 'champion' | 'minion' | 'monster' | 'objective';
  position: { x: number; z: number };
}

export interface ChampionKillEvent extends BaseGameEvent {
  victimId: number;
  killerId: number;
  killerTeam: 'blue' | 'red';
  assistIds: number[];
  isFirstBlood: boolean;
  victimLevel: number;
  killerLevel: number;
}

export interface MinionKillEvent extends BaseGameEvent {
  victimId: number;
  killerId?: number;
  killerTeam?: 'blue' | 'red';
  minionType: 'melee' | 'ranged' | 'siege';
  position: { x: number; z: number };
}

export interface MonsterKillEvent extends BaseGameEvent {
  victimId: number;
  killerId: number;
  campId: string;
  monsterId: string;
  monsterType?: MonsterTypeId;
  monsterLevel: number;
  isEpicBoss: boolean;
  position: { x: number; z: number };
}

export interface ObjectiveDestroyedEvent extends BaseGameEvent {
  objectiveId: string;
  objectiveType: ObjectiveType;
  team: 'blue' | 'red';
  killerId?: number;
  killerTeam?: 'blue' | 'red';
  position: { x: number; z: number };
}

export interface AltarCapturedEvent extends BaseGameEvent {
  altarId: string;
  capturedByTeam: 'blue' | 'red';
  previousTeam?: 'blue' | 'red' | 'neutral';
  contributingChampionIds: number[];
}

export interface GameEventMap {
  'unit:death': UnitDeathEvent;
  'champion:kill': ChampionKillEvent;
  'minion:kill': MinionKillEvent;
  'monster:kill': MonsterKillEvent;
  'objective:destroyed': ObjectiveDestroyedEvent;
  'altar:captured': AltarCapturedEvent;
}

type EventListener<T> = (event: T) => void;

export class GameEventBus {
  private listeners = new Map<keyof GameEventMap, Set<EventListener<unknown>>>();

  public on<K extends keyof GameEventMap>(type: K, handler: (event: GameEventMap[K]) => void): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    const genericHandler = handler as EventListener<unknown>;
    set.add(genericHandler);
    return () => {
      set.delete(genericHandler);
    };
  }

  public emit<K extends keyof GameEventMap>(type: K, event: GameEventMap[K]): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const handler of set) {
      const typedHandler = handler as EventListener<GameEventMap[K]>;
      typedHandler(event);
    }
  }

  public clear(): void {
    this.listeners.clear();
  }
}
