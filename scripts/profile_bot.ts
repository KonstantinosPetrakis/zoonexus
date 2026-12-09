import { setTimeout as sleep } from 'node:timers/promises';
import type {
  ChampionSpellsSnapshot,
  ClientMessage,
  EntitySnapshot,
  PlayerCommand,
  RoomStatePacket,
  ServerMessage,
  SpellSlot,
} from '../packages/shared/src/protocol/types';
import type { Vector2D } from '../packages/shared/src/math/vector2d';

export type BotMode = 'hold' | 'duel';

export interface ProfileBotStats {
  spellsCast: number;
  attacksIssued: number;
}

const HOLD_POINT: Vector2D = { x: 28, z: -63 };
const DUEL_POINT: Vector2D = { x: 6, z: -63 };
const DUEL_CENTER: Vector2D = { x: 0, z: -63 };

export class ProfileKikichaBot {
  private readonly socket: WebSocket;
  private readonly readyPromise: Promise<void>;
  private inputSeq = 1;
  private roomId: string | null = null;
  private playerId: string | null = null;
  private entityId: number | null = null;
  private roomState: RoomStatePacket | null = null;
  private mode: BotMode = 'hold';
  private closed = false;
  private upgradedInitialSpells = false;
  private selectedChamp = false;
  private sentReady = false;
  private loopTimer: ReturnType<typeof setInterval> | null = null;
  private selfSnapshot: EntitySnapshot | null = null;
  private enemySnapshot: EntitySnapshot | null = null;
  private lastHoldOrderMs = 0;
  private stepCount = 0;
  private stats: ProfileBotStats = { spellsCast: 0, attacksIssued: 0 };

  constructor(serverUrl: string) {
    this.socket = new WebSocket(serverUrl);
    this.readyPromise = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Kikicha bot WebSocket connection timed out.')), 15_000);
      this.socket.addEventListener('open', () => {
        clearTimeout(timeout);
        this.send({ type: 'hello', name: 'KikichaBot' });
        resolve();
      });
      this.socket.addEventListener('error', () => {
        clearTimeout(timeout);
        reject(new Error('Kikicha bot WebSocket failed to connect.'));
      });
    });

    this.socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }
      this.handleServerMessage(msg);
    });
  }

  private send(msg: ClientMessage): void {
    if (this.closed || this.socket.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify(msg));
  }

  private sendCommand(command: PlayerCommand): void {
    this.send({ type: 'input', input: { seq: this.inputSeq++, command } });
  }

  private handleServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'room_joined':
        this.roomId = msg.roomId;
        this.playerId = msg.playerId;
        break;
      case 'room_state':
        this.roomState = msg.state;
        this.syncPregameState(msg.state);
        break;
      case 'game_init':
        this.entityId = msg.entityId ?? null;
        this.startCombatLoop();
        break;
      case 'snapshot':
        this.updateFromSnapshot(msg.snapshot.entities);
        break;
    }
  }

  private syncPregameState(state: RoomStatePacket): void {
    const me = this.playerId
      ? state.players.find((p) => p.id === this.playerId)
      : state.players.find((p) => p.name === 'KikichaBot');
    if (!me) return;

    if (state.phase === 'LOBBY') {
      if (me.team !== 'red') {
        this.send({ type: 'switch_team', team: 'red' });
        return;
      }
      if (!this.sentReady && state.players.length >= 2 && !me.ready) {
        this.sentReady = true;
        this.send({ type: 'toggle_ready', ready: true });
      }
    } else if (state.phase === 'CHAMPION_SELECT' && !this.selectedChamp) {
      this.selectedChamp = true;
      this.send({ type: 'select_summoner_spells', slotD: 'flash', slotF: 'ignite' });
      this.send({ type: 'select_champion', championId: 'kikicha' });
    }
  }

  private updateFromSnapshot(entities: readonly EntitySnapshot[]): void {
    let me: EntitySnapshot | null = null;
    let enemy: EntitySnapshot | null = null;

    for (const entity of entities) {
      if (this.entityId !== null && entity.id === this.entityId) {
        me = entity;
      } else if (
        (entity.entityType ?? 'champion') === 'champion' &&
        !entity.isPracticeDummy &&
        entity.team === 'blue' &&
        !entity.isDead
      ) {
        enemy = entity;
      }
    }

    if (me) this.selfSnapshot = me;
    if (enemy) this.enemySnapshot = enemy;
  }

  private upgradeAllSpellsOnce(): void {
    if (this.upgradedInitialSpells) return;
    this.upgradedInitialSpells = true;
    const order: ReadonlyArray<'Q' | 'W' | 'E' | 'R'> = [
      'R', 'R', 'R',
      'Q', 'Q', 'Q', 'Q', 'Q',
      'W', 'W', 'W', 'W', 'W',
      'E', 'E', 'E', 'E', 'E',
    ];
    for (const slot of order) {
      this.sendCommand({ type: 'upgrade_spell', slot });
    }
  }

  private startCombatLoop(): void {
    if (this.loopTimer) return;
    this.upgradeAllSpellsOnce();
    this.loopTimer = setInterval(() => this.tickCombat(), 250);
  }

  private isSpellReady(spells: ChampionSpellsSnapshot | undefined, slot: 'Q' | 'W' | 'E' | 'R'): boolean {
    if (!spells) return false;
    const entry = spells[slot];
    return entry.rank > 0 && entry.cooldownRemaining <= 0;
  }

  private tickCombat(): void {
    if (this.closed || !this.selfSnapshot || this.selfSnapshot.isDead) return;
    const me = this.selfSnapshot;
    const now = performance.now();

    if (this.mode === 'hold') {
      const distToHold = Math.hypot(me.position.x - HOLD_POINT.x, me.position.z - HOLD_POINT.z);
      if (distToHold > 2.5 && now - this.lastHoldOrderMs > 1000) {
        this.lastHoldOrderMs = now;
        this.sendCommand({ type: 'move', target: HOLD_POINT });
      }
      return;
    }

    const enemy = this.enemySnapshot;
    const distToDuel = Math.hypot(me.position.x - DUEL_POINT.x, me.position.z - DUEL_POINT.z);
    if (!enemy) {
      if (distToDuel > 2.5) {
        this.sendCommand({ type: 'move', target: DUEL_POINT });
      }
      return;
    }

    const distToEnemy = Math.hypot(enemy.position.x - me.position.x, enemy.position.z - me.position.z);
    if (distToEnemy > 13.5) {
      this.sendCommand({ type: 'move', target: { x: enemy.position.x, z: enemy.position.z } });
      return;
    }

    this.stepCount++;
    const spells = me.spells;
    let castSlot: SpellSlot | null = null;
    if (this.isSpellReady(spells, 'E')) {
      castSlot = 'E';
      this.sendCommand({ type: 'cast', slot: 'E' });
    } else if (this.isSpellReady(spells, 'Q')) {
      castSlot = 'Q';
      this.sendCommand({ type: 'cast', slot: 'Q', targetEntityId: enemy.id });
    } else if (this.isSpellReady(spells, 'W')) {
      castSlot = 'W';
      this.sendCommand({ type: 'cast', slot: 'W', targetPos: { x: enemy.position.x, z: enemy.position.z } });
    } else if (this.isSpellReady(spells, 'R')) {
      castSlot = 'R';
      this.sendCommand({ type: 'cast', slot: 'R', targetPos: { x: enemy.position.x, z: enemy.position.z } });
    }

    if (castSlot) {
      this.stats.spellsCast++;
      return;
    }

    if (this.stepCount % 7 === 0) {
      const zOffset = this.stepCount % 14 === 0 ? 2.8 : -2.8;
      this.sendCommand({ type: 'move', target: { x: DUEL_POINT.x, z: DUEL_POINT.z + zOffset } });
    } else {
      this.sendCommand({ type: 'attack', targetEntityId: enemy.id });
      this.stats.attacksIssued++;
    }
  }

  public async joinRoom(roomId = 'room_1'): Promise<void> {
    await this.readyPromise;
    this.send({ type: 'join_room', roomId, name: 'KikichaBot' });
    const deadline = performance.now() + 15_000;
    while (performance.now() < deadline) {
      if (this.roomId === roomId && this.roomState) return;
      await sleep(50);
    }
    throw new Error('Kikicha bot did not receive room_joined confirmation.');
  }

  public async waitForMatchInit(timeoutMs = 30_000): Promise<void> {
    const deadline = performance.now() + timeoutMs;
    while (performance.now() < deadline) {
      if (this.entityId !== null && this.selfSnapshot !== null) return;
      await sleep(50);
    }
    throw new Error('Kikicha bot did not enter IN_GAME snapshot state.');
  }

  public setMode(mode: BotMode): void {
    this.mode = mode;
    if (mode === 'hold') {
      this.sendCommand({ type: 'move', target: HOLD_POINT });
    } else {
      this.sendCommand({ type: 'move', target: DUEL_POINT });
    }
  }

  public async waitUntilAtDuelPosition(timeoutMs = 25_000): Promise<void> {
    const deadline = performance.now() + timeoutMs;
    while (performance.now() < deadline) {
      const pos = this.selfSnapshot?.position;
      if (pos && Math.hypot(pos.x - DUEL_CENTER.x, pos.z - DUEL_CENTER.z) <= 10.5) {
        return;
      }
      this.sendCommand({ type: 'move', target: DUEL_POINT });
      await sleep(200);
    }
    throw new Error('Kikicha bot did not reach the bot-lane duel staging point.');
  }

  public getStats(): ProfileBotStats {
    return { ...this.stats };
  }

  public close(): void {
    this.closed = true;
    if (this.loopTimer) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    if (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING) {
      this.socket.close();
    }
  }
}
