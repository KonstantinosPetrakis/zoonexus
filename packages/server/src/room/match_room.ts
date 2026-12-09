import { DEFAULT_CHAMPION_ID } from '@zoonexus/content';
import { WebSocket } from 'ws';
import {
  ActiveCastComponent,
  AStarPathfinder,
  ClientMessage,
  createGameWorld,
  DEFAULT_CONFIG,
  EntityAnimationEvent,
  GameEntity,
  GameEventBus,
  GameWorld,
  generateLaneCenterlines,
  getEntityWorldMetrics,
  getMinionStatsAtGameTime,
  HarvestValleyMapProvider,
  InputPacket,
  isObjectiveActive,
  MapDefinition,
  MeleeHitEffect,
  NavGrid,
  PlayerCommand,
  RecentCombatTracker,
  RoomPhase,
  setWorldDamageObserver,
  setWorldSpellShieldObserver,
  SpellSlot,
  SpellVisualEvent,
  SummonerSpellId,
  Vector2D,
} from '@zoonexus/shared';
import { loadServerConfig } from '../config';
import { AltarManager } from '../altars/altar_manager';
import { clearPlayerMovementAndCombatState } from '../combat/combat_helpers';
import { PlayerCombatController } from '../combat/player_combat_controller';
import { TurretCombatController } from '../combat/turret_combat_controller';
import { EconomyManager } from '../economy/economy_manager';
import { ItemActiveEngine } from '../items/active_engine';
import { ItemPassiveCallbacks, ItemPassiveEngine } from '../items/passive_engine';
import { ShopManager } from '../items/shop_manager';
import { JungleCampManager } from '../jungle/jungle_camp_manager';
import { MinionCombatController } from '../minions/minion_combat_controller';
import { MinionWaveSpawner } from '../minions/wave_spawner';
import { RelicManager } from '../relics/relic_manager';
import { SpellController } from '../spells/spell_controller';
import { TeamVisibilityView, VisionManager } from '../vision/vision_manager';
import { processEntityDeath } from './death_and_assist_processor';
import { ConnectedPlayer, LobbyCoordinator, LobbySocket } from './lobby_coordinator';
import { bootstrapMatchWorld } from './match_bootstrapper';
import { CommandRouterContext, routePlayerCommand, routeShopMessage } from './player_command_router';
import { runSimulationTick } from './simulation_tick_runner';

export interface MatchRoomRosterPlayer {
  id: string;
  name: string;
  team: 'blue' | 'red';
  championId: string;
  summonerSpells?: { D: SummonerSpellId; F: SummonerSpellId };
}

export interface MatchRoomHooks {
  roomName?: string;
  onTeamSnapshot?: (team: 'blue' | 'red', payload: string) => void;
  onPhaseChanged?: (phase: RoomPhase) => void;
  onMatchFinished?: () => void;
  onPerfMetrics?: (metrics: { serverTickMs: number; tickRateHz: number }) => void;
}

const CLOSED_SOCKET: LobbySocket = {
  readyState: WebSocket.CLOSED,
  send() {},
};

export class MatchRoom {
  public id: string;
  private lobby: LobbyCoordinator;
  private hooks?: MatchRoomHooks;

  private world: GameWorld;
  private map: MapDefinition | null = null;
  private navGrid: NavGrid | null = null;
  private pathfinder: AStarPathfinder | null = null;
  private tickInterval: NodeJS.Timeout | null = null;
  private postGameResetTimer: ReturnType<typeof setTimeout> | null = null;
  private currentTick = 0;
  private nextEntityId = 1;
  private speedMultiplier: number;
  private gameTimeSeconds = 0;
  private destroyedObjectives = new Set<string>();
  private waveSpawner = new MinionWaveSpawner();
  private combatTracker = new RecentCombatTracker();
  private recentChampionDamageByVictim = new Map<number, Map<number, number>>();
  private eventBus = new GameEventBus();
  private altarManager = new AltarManager();
  private relicManager = new RelicManager();
  private jungleManager = new JungleCampManager();
  private economyManager = new EconomyManager();
  private playerCombat = new PlayerCombatController();
  private minionCombat = new MinionCombatController();
  private turretCombat = new TurretCombatController();
  private spellController = new SpellController();
  private shopManager = new ShopManager();
  private itemPassiveEngine = new ItemPassiveEngine();
  private itemActiveEngine = new ItemActiveEngine();
  private visionManager: VisionManager | null = null;
  private pendingSpellEvents: SpellVisualEvent[] = [];
  private pendingMeleeHits: MeleeHitEffect[] = [];
  private pendingAnimationEvents: EntityAnimationEvent[] = [];
  private primalHarvestUntilSimSec: Record<'blue' | 'red', number> = { blue: 0, red: 0 };
  private fountainPulseTimer = 0;
  private lastTickDurationMs = 0;
  private isFastForwarding = false;

  constructor(id = 'default_room', hooks?: MatchRoomHooks) {
    this.id = id;
    this.hooks = hooks;
    this.lobby = new LobbyCoordinator({ roomId: id, roomName: hooks?.roomName });
    this.world = createGameWorld();
    this.speedMultiplier = loadServerConfig().gameSpeedMultiplier;
  }

  public async initialize(): Promise<void> {
    const provider = new HarvestValleyMapProvider();
    this.map = await provider.loadMap('harvest_valley');
    this.navGrid = new NavGrid(this.map);
    this.pathfinder = new AStarPathfinder(this.navGrid);
    generateLaneCenterlines(this.navGrid);
    this.visionManager = new VisionManager(this.map);
  }

  public addPlayer(socket: LobbySocket, name: string): string {
    return this.lobby.addPlayer(socket, name);
  }

  public removePlayer(playerId: string): void {
    this.lobby.removePlayer(playerId, () => this.resetToLobby());
  }

  public startMatchFromRoster(
    players: readonly MatchRoomRosterPlayer[],
    createSocket: (playerId: string) => LobbySocket
  ): void {
    this.lobby.clearCountdown();
    this.lobby.players.clear();
    for (const p of players) {
      this.lobby.addPlayer(createSocket(p.id), p.name, {
        id: p.id,
        team: p.team,
        championId: p.championId,
        summonerSpells: p.summonerSpells,
        connected: true,
        silent: true,
      });
    }
    this.startGame();
  }

  public markPlayerDisconnected(playerId: string): void {
    const player = this.lobby.setPlayerConnected(playerId, false, CLOSED_SOCKET);
    if (!player) return;
    player.bufferedCommand = null;
    player.pendingCast = null;
    this.lobby.broadcastChat('System', `${player.lobbyData.name} disconnected.`);
    this.lobby.broadcastRoomState();
  }

  public markPlayerReconnected(playerId: string, socket: LobbySocket): void {
    const player = this.lobby.setPlayerConnected(playerId, true, socket);
    if (!player) return;
    this.lobby.send(socket, { type: 'room_state', state: this.lobby.getRoomState() });
    const entity = player.entityId
      ? this.world.entities.find((e: GameEntity) => e.id === player.entityId)
      : undefined;
    this.lobby.send(socket, {
      type: 'game_init',
      localPlayerId: player.id,
      team: player.lobbyData.team,
      championId: entity?.champion?.championId ?? player.lobbyData.championId ?? DEFAULT_CHAMPION_ID,
      entityId: player.entityId,
    });
    this.lobby.broadcastChat('System', `${player.lobbyData.name} reconnected!`);
    this.lobby.broadcastRoomState();
  }

  public getPerformanceMetrics(): { serverTickMs: number; tickRateHz: number } {
    return {
      serverTickMs: this.lastTickDurationMs,
      tickRateHz: DEFAULT_CONFIG.tickRate,
    };
  }

  public getGameTimeSeconds(): number {
    return this.gameTimeSeconds;
  }

  public getWorld(): GameWorld {
    return this.world;
  }

  public handleMessage(playerId: string, message: ClientMessage): void {
    const player = this.lobby.players.get(playerId);
    if (!player) return;

    switch (message.type) {
      case 'switch_team':
        this.lobby.switchTeam(player, message.team);
        break;
      case 'toggle_ready':
        this.lobby.toggleReady(player, message.ready, () => this.startGame());
        break;
      case 'hover_champion':
        this.lobby.hoverChampion(player, message.championId);
        break;
      case 'select_champion':
        this.lobby.selectChampion(player, message.championId);
        break;
      case 'select_summoner_spells':
        this.lobby.selectSummonerSpells(player, message.slotD, message.slotF);
        break;
      case 'chat': {
        const text = message.text.trim();
        if (text.length > 0) {
          this.lobby.broadcastChat(player.lobbyData.name, text, player.lobbyData.team);
        }
        break;
      }
      case 'input':
        if (this.lobby.phase === 'IN_GAME') {
          this.handlePlayerInput(player, message.input);
        }
        break;
      case 'shop_buy':
      case 'shop_sell':
      case 'shop_undo':
      case 'shop_swap_slots':
        routeShopMessage(player, message, this.createCommandRouterContext());
        break;
    }
  }

  public startGame(options: { startTickLoop?: boolean } = {}): void {
    if (!this.map) return;

    this.lobby.phase = 'IN_GAME';
    this.destroyedObjectives.clear();
    this.gameTimeSeconds = 0;

    bootstrapMatchWorld({
      world: this.world,
      map: this.map,
      lobby: this.lobby,
      eventBus: this.eventBus,
      altarManager: this.altarManager,
      relicManager: this.relicManager,
      jungleManager: this.jungleManager,
      economyManager: this.economyManager,
      shopManager: this.shopManager,
      itemPassiveEngine: this.itemPassiveEngine,
      itemActiveEngine: this.itemActiveEngine,
      spellController: this.spellController,
      destroyedObjectives: this.destroyedObjectives,
      recentChampionDamageByVictim: this.recentChampionDamageByVictim,
      primalHarvestUntilSimSec: this.primalHarvestUntilSimSec,
      pendingSpellEvents: this.pendingSpellEvents,
      pendingAnimationEvents: this.pendingAnimationEvents,
      getGameTimeSeconds: () => this.gameTimeSeconds,
      getIsFastForwarding: () => this.isFastForwarding,
      nextEntityId: () => this.nextEntityId++,
      getItemCallbacks: () => this.getItemCallbacks(),
      applyMinionPrimalHarvest: (minion, isPrimal) => this.applyMinionPrimalHarvest(minion, isPrimal),
      canTeamSeeTarget: (team, target) => this.canTeamSeeTarget(team, target),
      fastForwardSimulationTo: (targetSeconds) => this.fastForwardSimulationTo(targetSeconds),
    });

    if (options.startTickLoop === false) return;

    let lastTickTime = performance.now();
    this.tickInterval = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTickTime) / 1000);
      lastTickTime = now;
      this.stepSimulation(dt);
    }, DEFAULT_CONFIG.tickIntervalMs);
  }

  public dispose(): void {
    this.resetToLobby();
  }

  public fastForwardSimulationTo(targetSeconds: number, stepSeconds = 0.1): void {
    if (!this.map) return;
    this.isFastForwarding = true;
    try {
      while (this.gameTimeSeconds < targetSeconds) {
        const dt = Math.min(stepSeconds, targetSeconds - this.gameTimeSeconds);
        this.stepSimulation(dt, { fastForward: true });
      }
    } finally {
      this.isFastForwarding = false;
    }
  }

  private handlePlayerInput(player: ConnectedPlayer, input: InputPacket): void {
    if (this.lobby.phase !== 'IN_GAME') {
      clearPlayerMovementAndCombatState(player, { clearPendingCast: false });
      player.bufferedCommand = null;
      return;
    }
    player.lastProcessedSeq = input.seq;
    this.processPlayerCommand(player, input.command);
  }

  private processPlayerCommand(player: ConnectedPlayer, command: PlayerCommand): void {
    routePlayerCommand(player, command, this.createCommandRouterContext());
  }

  private createCommandRouterContext(): CommandRouterContext {
    return {
      world: this.world,
      map: this.map,
      pathfinder: this.pathfinder,
      lobby: this.lobby,
      shopManager: this.shopManager,
      itemActiveEngine: this.itemActiveEngine,
      itemPassiveEngine: this.itemPassiveEngine,
      spellController: this.spellController,
      gameTimeSeconds: this.gameTimeSeconds,
      pendingAnimationEvents: this.pendingAnimationEvents,
      pendingSpellEvents: this.pendingSpellEvents,
      nextEntityId: () => this.nextEntityId++,
      getItemCallbacks: () => this.getItemCallbacks(),
      canTeamSeeTarget: (team, target) => this.canTeamSeeTarget(team, target),
      executeSpellCast: (entity, slot, targetPos, targetEntityId) =>
        this.executeSpellCast(entity, slot, targetPos, targetEntityId),
    };
  }

  private stepSimulation(dt: number, options?: { fastForward?: boolean }): void {
    if (this.lobby.phase === 'POST_GAME' || !this.map) return;
    const fastForward = options?.fastForward ?? false;
    this.currentTick++;

    const simDt = fastForward ? dt : dt * this.speedMultiplier;
    this.gameTimeSeconds += simDt;

    const tickState = {
      world: this.world,
      map: this.map,
      navGrid: this.navGrid,
      pathfinder: this.pathfinder,
      lobby: this.lobby,
      eventBus: this.eventBus,
      waveSpawner: this.waveSpawner,
      combatTracker: this.combatTracker,
      altarManager: this.altarManager,
      relicManager: this.relicManager,
      jungleManager: this.jungleManager,
      economyManager: this.economyManager,
      playerCombat: this.playerCombat,
      minionCombat: this.minionCombat,
      turretCombat: this.turretCombat,
      spellController: this.spellController,
      shopManager: this.shopManager,
      itemPassiveEngine: this.itemPassiveEngine,
      itemActiveEngine: this.itemActiveEngine,
      visionManager: this.visionManager,
      destroyedObjectives: this.destroyedObjectives,
      pendingSpellEvents: this.pendingSpellEvents,
      pendingMeleeHits: this.pendingMeleeHits,
      pendingAnimationEvents: this.pendingAnimationEvents,
      currentTick: this.currentTick,
      gameTimeSeconds: this.gameTimeSeconds,
      speedMultiplier: this.speedMultiplier,
      fountainPulseTimer: this.fountainPulseTimer,
      isFastForwarding: this.isFastForwarding,
      nextEntityId: () => this.nextEntityId++,
      isTeamPrimalHarvestActive: (team: 'blue' | 'red') => this.isTeamPrimalHarvestActive(team),
      applyMinionPrimalHarvest: (minion: GameEntity, isPrimal: boolean) =>
        this.applyMinionPrimalHarvest(minion, isPrimal),
      handleEntityDeath: (tgt: GameEntity, killer?: GameEntity) => this.handleEntityDeath(tgt, killer),
      recordMeleeHit: (att: GameEntity, tgt: GameEntity) => this.recordMeleeHit(att, tgt),
      recordAttackWindup: (att: GameEntity, tgt: GameEntity, w: number, d: number) =>
        this.recordAttackWindup(att, tgt, w, d),
      getItemCallbacks: () => this.getItemCallbacks(),
      completeSpellCastWindup: (caster: GameEntity, cast: ActiveCastComponent) =>
        this.completeSpellCastWindup(caster, cast),
      executeSpellCast: (caster: GameEntity, slot: SpellSlot, pos?: Vector2D, tgtId?: number) =>
        this.executeSpellCast(caster, slot, pos, tgtId),
      createCombatVisibilityLookup: (entityById: ReadonlyMap<number, GameEntity>) =>
        this.createCombatVisibilityLookup(entityById),
      updateObjectiveActiveStates: () => this.updateObjectiveActiveStates(),
      stepCorpseDespawn: (stepDt: number) => this.stepCorpseDespawn(stepDt),
      onTeamSnapshot: this.hooks?.onTeamSnapshot,
    };

    const tickDurationMs = runSimulationTick(tickState, simDt, fastForward);
    this.fountainPulseTimer = tickState.fountainPulseTimer;
    if (!fastForward) {
      this.lastTickDurationMs = tickDurationMs;
      if (this.currentTick % 30 === 0) {
        this.hooks?.onPerfMetrics?.(this.getPerformanceMetrics());
      }
    }
  }

  private isTeamPrimalHarvestActive(team: 'blue' | 'red'): boolean {
    return this.primalHarvestUntilSimSec[team] > this.gameTimeSeconds;
  }

  private applyMinionPrimalHarvest(minion: GameEntity, isPrimal: boolean): void {
    if (!minion.minion || Boolean(minion.minion.isPrimalHarvest) === isPrimal) return;
    minion.minion.isPrimalHarvest = isPrimal || undefined;
    const stats = getMinionStatsAtGameTime(minion.minion.type, this.gameTimeSeconds, isPrimal);
    if (minion.stats) {
      minion.stats.attackDamage = stats.attackDamage;
      minion.stats.armor = stats.armor;
      minion.stats.magicResist = stats.magicResist;
    }
    if (minion.autoAttack) {
      minion.autoAttack.attackDamage = stats.attackDamage;
      minion.autoAttack.attackRange = stats.worldStats.attackRange;
    }
  }

  private stepCorpseDespawn(simDt: number): void {
    const expired: GameEntity[] = [];
    for (const entity of this.world.entities) {
      const rem = entity.deathState?.corpseDespawnRemainingSec;
      if (rem === undefined || !entity.deathState?.isDead) continue;
      entity.deathState.corpseDespawnRemainingSec = rem - simDt;
      if (entity.deathState.corpseDespawnRemainingSec <= 0) {
        expired.push(entity);
      }
    }
    for (const entity of expired) {
      this.world.remove(entity);
    }
  }

  private recordAttackWindup(
    attacker: GameEntity,
    target: GameEntity,
    windupSec: number,
    durationSec: number
  ): void {
    if (!target.position) return;
    this.pendingAnimationEvents.push({
      entityId: attacker.id,
      trigger: 'attack',
      targetPos: { x: target.position.x, z: target.position.z },
      windupSec,
      durationSec,
    });
  }

  private recordMeleeHit(attacker: GameEntity, target: GameEntity): void {
    if (!attacker.position || !target.position) return;
    const category = attacker.minion ? 'minion' : attacker.monster ? 'monster' : 'champion';
    const subType = attacker.minion?.type ?? attacker.monster?.monsterType;
    const fallbackRange = getEntityWorldMetrics(category, subType).attackRange;
    const attackRange = attacker.autoAttack?.attackRange ?? fallbackRange;

    this.pendingMeleeHits.push({
      attackerId: attacker.id,
      targetId: target.id,
      attackerPos: {
        x: attacker.position.x,
        yVisual: attacker.position.yVisual ?? 0,
        z: attacker.position.z,
      },
      targetPos: {
        x: target.position.x,
        yVisual: target.position.yVisual ?? 0,
        z: target.position.z,
      },
      team: attacker.team,
      range: attackRange,
    });
  }

  private canTeamSeeTarget(viewerTeam: 'blue' | 'red', target: GameEntity): boolean {
    if (!this.visionManager) return true;
    return this.visionManager
      .computeTeamVisibility(this.world, viewerTeam, this.gameTimeSeconds)
      .canSeeEntity(target);
  }

  private createCombatVisibilityLookup(
    entityById?: ReadonlyMap<number, GameEntity>
  ): (viewerTeam: 'blue' | 'red', target: GameEntity) => boolean {
    if (!this.visionManager) return () => true;
    const visMgr = this.visionManager;
    let blueVis: TeamVisibilityView | null = null;
    let redVis: TeamVisibilityView | null = null;

    return (viewerTeam, target) => {
      if (viewerTeam === 'blue') {
        blueVis ??= visMgr.computeTeamVisibility(this.world, 'blue', this.gameTimeSeconds, entityById);
        return blueVis.canSeeEntity(target);
      }
      redVis ??= visMgr.computeTeamVisibility(this.world, 'red', this.gameTimeSeconds, entityById);
      return redVis.canSeeEntity(target);
    };
  }

  private executeSpellCast(
    caster: GameEntity,
    slot: SpellSlot,
    targetPos?: Vector2D,
    targetEntityId?: number
  ): void {
    if (!this.map) return;
    this.spellController.startSpellCast(
      caster,
      slot,
      this.world,
      () => this.nextEntityId++,
      this.map,
      targetPos,
      targetEntityId,
      (evt) => this.pendingSpellEvents.push(evt),
      (tgt, killer) => this.handleEntityDeath(tgt, killer),
      (src, tgt) => {
        const team = src.team;
        return team === 'blue' || team === 'red' ? this.canTeamSeeTarget(team, tgt) : true;
      },
      (src, tgt) => {
        this.visionManager?.recordAttackReveal(src, tgt, this.world, this.gameTimeSeconds);
      },
      undefined,
      (entity, castSlot, resolvedTargetPos, castTimeSec, durationSec) => {
        const triggerMap = {
          Q: 'cast_q',
          W: 'cast_w',
          E: 'cast_e',
          R: 'cast_r',
        } as const;
        this.pendingAnimationEvents.push({
          entityId: entity.id,
          trigger: triggerMap[castSlot],
          targetPos: resolvedTargetPos,
          windupSec: castTimeSec,
          durationSec,
        });
      }
    );
  }

  private completeSpellCastWindup(caster: GameEntity, activeCast: ActiveCastComponent): void {
    if (!this.map) return;
    this.spellController.castSpell(
      caster,
      activeCast.slot,
      this.world,
      () => this.nextEntityId++,
      this.map,
      activeCast.targetPos,
      activeCast.targetEntityId,
      (evt) => this.pendingSpellEvents.push(evt),
      (tgt, killer) => this.handleEntityDeath(tgt, killer),
      (src, tgt) => {
        const team = src.team;
        return team === 'blue' || team === 'red' ? this.canTeamSeeTarget(team, tgt) : true;
      },
      (src, tgt) => {
        this.visionManager?.recordAttackReveal(src, tgt, this.world, this.gameTimeSeconds);
      },
      undefined,
      undefined,
      { skipAnimationCallback: true, bypassCcCheck: true }
    );

    const player = Array.from(this.lobby.players.values()).find((p) => p.entityId === caster.id);
    if (player?.bufferedCommand && !caster.deathState?.isDead) {
      const buffered = player.bufferedCommand;
      player.bufferedCommand = null;
      this.processPlayerCommand(player, buffered);
    }
  }

  private handleEntityDeath(target: GameEntity, killer?: GameEntity): void {
    processEntityDeath(target, killer, {
      world: this.world,
      lobby: this.lobby,
      eventBus: this.eventBus,
      shopManager: this.shopManager,
      jungleManager: this.jungleManager,
      combatTracker: this.combatTracker,
      recentChampionDamageByVictim: this.recentChampionDamageByVictim,
      destroyedObjectives: this.destroyedObjectives,
      gameTimeSeconds: this.gameTimeSeconds,
      isFastForwarding: this.isFastForwarding,
      updateObjectiveActiveStates: () => this.updateObjectiveActiveStates(),
      onPostGameStarted: () => this.hooks?.onPhaseChanged?.('POST_GAME'),
      schedulePostGameReset: (delayMs) => {
        if (this.postGameResetTimer) clearTimeout(this.postGameResetTimer);
        this.postGameResetTimer = setTimeout(() => {
          this.postGameResetTimer = null;
          if (this.lobby.phase !== 'POST_GAME') return;
          if (this.hooks?.onMatchFinished) {
            this.hooks.onMatchFinished();
            return;
          }
          this.resetToLobby();
        }, delayMs);
      },
    });
  }

  private updateObjectiveActiveStates(): void {
    for (const entity of this.world.entities) {
      if (entity.objectiveState) {
        entity.objectiveState.isActive = isObjectiveActive(
          entity.objectiveState.id,
          this.destroyedObjectives
        );
      }
    }
  }

  private resetToLobby(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    if (this.postGameResetTimer) {
      clearTimeout(this.postGameResetTimer);
      this.postGameResetTimer = null;
    }
    setWorldDamageObserver(this.world, undefined);
    setWorldSpellShieldObserver(this.world, undefined);
    this.world.clear();
    this.destroyedObjectives.clear();
    this.gameTimeSeconds = 0;
    this.waveSpawner.reset();
    this.combatTracker.clear();
    this.recentChampionDamageByVictim.clear();
    this.altarManager.reset();
    this.relicManager.reset();
    this.jungleManager.reset();
    this.economyManager.reset();
    this.itemPassiveEngine.reset();
    this.itemActiveEngine.reset();
    this.eventBus.clear();
    this.fountainPulseTimer = 0;
    this.lastTickDurationMs = 0;
    this.isFastForwarding = false;
    this.visionManager?.reset();
    this.pendingMeleeHits = [];
    this.pendingSpellEvents = [];
    this.pendingAnimationEvents = [];
    this.primalHarvestUntilSimSec = { blue: 0, red: 0 };
    this.lobby.resetToLobby();
  }

  private getItemCallbacks(): ItemPassiveCallbacks {
    return {
      grantGold: (entity, amount) => this.economyManager.grantGold(entity, amount),
      onEntityDeath: (tgt, killer) => this.handleEntityDeath(tgt, killer),
      onVisualEvent: (evt) => this.pendingSpellEvents.push(evt),
    };
  }
}
