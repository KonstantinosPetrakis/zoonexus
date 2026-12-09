import {
  ActiveCastComponent,
  applyBramblehornShred,
  applyCrowdControl,
  BRAMBLEHORN_SHRED_RANGED_STACKS,
  DamageResult,
  EntityAnimationEvent,
  FOUNTAIN_PULSE_HEALTH_PERCENT,
  FOUNTAIN_PULSE_INTERVAL_SECONDS,
  FOUNTAIN_PULSE_MANA_PERCENT,
  GameEntity,
  GameEventBus,
  GameWorld,
  getEntityCenterYOffset,
  getEntityLaunchYOffset,
  HARVEST_VALLEY_OBJECTIVES,
  isEntityDead,
  isPlayableTeam,
  isPointOnAlliedFountain,
  MapDefinition,
  MeleeHitEffect,
  NavGrid,
  AStarPathfinder,
  RecentCombatTracker,
  resolveWorldEntityCollisions,
  ServerMessage,
  SnapshotPacket,
  SpellSlot,
  SpellVisualEvent,
  stepProjectiles,
  Vector2D,
} from '@zoonexus/shared';
import { WebSocket } from 'ws';
import { AltarManager } from '../altars/altar_manager';
import { PlayerCombatController } from '../combat/player_combat_controller';
import {
  isPracticeClashSustainEnabled,
  isPracticeModeEnabled,
  stepPracticeClashSustain,
  stepPracticeDummies,
} from '../combat/practice_dummy';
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
import { buildTeamSnapshotPacket } from '../vision/snapshot_filter';
import { VisionManager } from '../vision/vision_manager';
import { LobbyCoordinator } from './lobby_coordinator';
import { isStartAtLevel18Enabled } from './match_bootstrapper';
import { buildEntitySnapshots, getTeamSpawnPosition } from './snapshot_builder';

export interface TickRunnerState {
  world: GameWorld;
  map: MapDefinition;
  navGrid: NavGrid | null;
  pathfinder: AStarPathfinder | null;
  lobby: LobbyCoordinator;
  eventBus: GameEventBus;
  waveSpawner: MinionWaveSpawner;
  combatTracker: RecentCombatTracker;
  altarManager: AltarManager;
  relicManager: RelicManager;
  jungleManager: JungleCampManager;
  economyManager: EconomyManager;
  playerCombat: PlayerCombatController;
  minionCombat: MinionCombatController;
  turretCombat: TurretCombatController;
  spellController: SpellController;
  shopManager: ShopManager;
  itemPassiveEngine: ItemPassiveEngine;
  itemActiveEngine: ItemActiveEngine;
  visionManager: VisionManager | null;
  destroyedObjectives: Set<string>;
  pendingSpellEvents: SpellVisualEvent[];
  pendingMeleeHits: MeleeHitEffect[];
  pendingAnimationEvents: EntityAnimationEvent[];
  currentTick: number;
  gameTimeSeconds: number;
  speedMultiplier: number;
  fountainPulseTimer: number;
  isFastForwarding: boolean;
  nextEntityId: () => number;
  isTeamPrimalHarvestActive: (team: 'blue' | 'red') => boolean;
  applyMinionPrimalHarvest: (minion: GameEntity, isPrimal: boolean) => void;
  handleEntityDeath: (target: GameEntity, killer?: GameEntity) => void;
  recordMeleeHit: (attacker: GameEntity, target: GameEntity) => void;
  recordAttackWindup: (
    attacker: GameEntity,
    target: GameEntity,
    windupSec: number,
    durationSec: number
  ) => void;
  getItemCallbacks: () => ItemPassiveCallbacks;
  completeSpellCastWindup: (caster: GameEntity, activeCast: ActiveCastComponent) => void;
  executeSpellCast: (
    caster: GameEntity,
    slot: SpellSlot,
    targetPos?: Vector2D,
    targetEntityId?: number
  ) => void;
  createCombatVisibilityLookup: (
    entityById: ReadonlyMap<number, GameEntity>
  ) => (viewerTeam: 'blue' | 'red', target: GameEntity) => boolean;
  updateObjectiveActiveStates: () => void;
  stepCorpseDespawn: (simDt: number) => void;
  onTeamSnapshot?: (team: 'blue' | 'red', payload: string) => void;
}

export function runSimulationTick(
  state: TickRunnerState,
  simDt: number,
  fastForward: boolean
): number {
  const tickStartMs = performance.now();

  stepEnvironmentAndWaves(state, simDt);

  const entityById = new Map<number, GameEntity>();
  for (const entity of state.world.entities) {
    entityById.set(entity.id, entity);
  }

  stepRespawnsRegenAndRecall(state, entityById, simDt);
  stepSpellsAndItems(state, entityById, simDt);
  stepCombatAndCollision(state, entityById, simDt);
  stepWorldProjectiles(state, simDt);
  state.stepCorpseDespawn(simDt);

  if (fastForward) {
    state.pendingMeleeHits.length = 0;
    state.pendingSpellEvents.length = 0;
    state.pendingAnimationEvents.length = 0;
    return 0;
  }

  return broadcastTickSnapshots(state, entityById, tickStartMs);
}

function stepEnvironmentAndWaves(state: TickRunnerState, simDt: number): void {
  state.waveSpawner.checkSpawn(
    state.gameTimeSeconds,
    state.world,
    state.nextEntityId,
    state.map,
    (team) => state.isTeamPrimalHarvestActive(team)
  );
  for (const entity of state.world.entities) {
    if (
      entity.minion?.isPrimalHarvest &&
      !entity.deathState?.isDead &&
      isPlayableTeam(entity.team) &&
      !state.isTeamPrimalHarvestActive(entity.team)
    ) {
      state.applyMinionPrimalHarvest(entity, false);
    }
  }
  state.combatTracker.cleanup(state.gameTimeSeconds);
  state.economyManager.stepPassiveGold(state.world, simDt);

  if (isPracticeModeEnabled()) {
    stepPracticeDummies(state.world, state.gameTimeSeconds, isStartAtLevel18Enabled() ? 18 : 1);
    if (isPracticeClashSustainEnabled()) {
      stepPracticeClashSustain(state.world);
    }
  }

  state.altarManager.step(
    state.world,
    simDt,
    state.gameTimeSeconds,
    state.eventBus,
    (s, t) => {
      if (!state.isFastForwarding) state.lobby.broadcastChat(s, t);
    },
    () => {
      for (const entity of state.world.entities) {
        if (entity.champion && !entity.champion.isPracticeDummy) {
          state.shopManager.recalculateStats(entity, state.world, state.gameTimeSeconds);
        }
      }
    }
  );

  state.relicManager.step(state.world, simDt, state.gameTimeSeconds, (recipient) => {
    if (!recipient.position) return;
    state.pendingSpellEvents.push({
      type: 'heal_cast',
      casterId: recipient.id,
      casterPos: {
        x: recipient.position.x,
        yVisual: recipient.position.yVisual ?? 0,
        z: recipient.position.z,
      },
    });
  });

  state.jungleManager.step(
    state.world,
    simDt,
    state.gameTimeSeconds,
    state.nextEntityId,
    state.map,
    state.combatTracker,
    state.handleEntityDeath,
    state.recordMeleeHit,
    (tgt, src, dmgType, isAA, finalDamage) => {
      state.itemPassiveEngine.onDamageReceivedPost(
        tgt,
        src,
        dmgType,
        isAA,
        finalDamage,
        state.world,
        state.gameTimeSeconds,
        state.getItemCallbacks()
      );
    },
    {
      onAttackWindupStart: state.recordAttackWindup,
      onMonsterAggro: (monster, target) => {
        if (!target.position) return;
        state.pendingAnimationEvents.push({
          entityId: monster.id,
          trigger: 'aggro',
          targetPos: { x: target.position.x, z: target.position.z },
        });
      },
      onShockwaveStart: (monster, target, windupSec, durationSec) => {
        if (!target.position) return;
        state.pendingAnimationEvents.push({
          entityId: monster.id,
          trigger: 'attack_shockwave',
          targetPos: { x: target.position.x, z: target.position.z },
          windupSec,
          durationSec,
        });
      },
      onSpellEvent: (evt) => state.pendingSpellEvents.push(evt),
      onStatsDirty: (entity) => {
        state.shopManager.recalculateStats(entity, state.world, state.gameTimeSeconds);
      },
    }
  );
}

function stepRespawnsRegenAndRecall(
  state: TickRunnerState,
  entityById: ReadonlyMap<number, GameEntity>,
  simDt: number
): void {
  for (const entity of state.world.entities) {
    if (
      entity.objectiveState?.destroyed &&
      entity.objectiveState.respawnRemainingMs !== undefined
    ) {
      entity.objectiveState.respawnRemainingMs -= simDt * 1000;
      if (entity.objectiveState.respawnRemainingMs <= 0) {
        entity.objectiveState.destroyed = false;
        entity.objectiveState.respawnRemainingMs = undefined;
        state.destroyedObjectives.delete(entity.objectiveState.id);
        if (entity.health) entity.health.current = entity.health.max;

        const objDef = HARVEST_VALLEY_OBJECTIVES[entity.objectiveState.id];
        if (!state.isFastForwarding) {
          state.lobby.broadcastChat('System', `${objDef?.name ?? entity.objectiveState.id} has respawned!`);
        }
        state.updateObjectiveActiveStates();
      }
      continue;
    }

    if (
      entity.objectiveState &&
      !entity.objectiveState.destroyed &&
      entity.health &&
      entity.stats?.healthRegenPer5s &&
      entity.health.current > 0 &&
      entity.health.current < entity.health.max
    ) {
      entity.health.current = Math.min(
        entity.health.max,
        entity.health.current + (entity.stats.healthRegenPer5s / 5) * simDt
      );
    }
  }

  for (const player of state.lobby.players.values()) {
    if (!player.entityId) continue;
    const entity = entityById.get(player.entityId);
    if (!entity) continue;

    if (entity.deathState?.isDead) {
      if (entity.deathState.respawnRemainingSec !== undefined) {
        entity.deathState.respawnRemainingSec -= simDt;
      }
      if ((entity.deathState.respawnRemainingSec ?? 0) <= 0) {
        entity.deathState.isDead = false;
        entity.deathState.respawnRemainingSec = undefined;
        entity.dashState = undefined;
        if (entity.health) entity.health.current = entity.health.max;
        if (entity.mana) entity.mana.current = entity.mana.max;

        const spawnPos = getTeamSpawnPosition(player.lobbyData.team, state.map);
        if (entity.position) {
          entity.position.x = spawnPos.x;
          entity.position.z = spawnPos.z;
          entity.position.yVisual = spawnPos.yVisual;
        }
        player.targetMove = null;
        player.targetEntityId = null;
        player.path = undefined;
        state.pendingAnimationEvents.push({ entityId: entity.id, trigger: 'spawn' });
        if (!state.isFastForwarding) {
          state.lobby.broadcastChat('System', `${player.lobbyData.name} has respawned!`);
        }
      }
      continue;
    }

    if (entity.health && entity.stats?.healthRegenPer5s && entity.health.current < entity.health.max) {
      entity.health.current = Math.min(
        entity.health.max,
        entity.health.current + (entity.stats.healthRegenPer5s / 5) * simDt
      );
    }
    if (entity.mana && entity.stats?.manaRegenPer5s && entity.mana.current < entity.mana.max) {
      entity.mana.current = Math.min(
        entity.mana.max,
        entity.mana.current + (entity.stats.manaRegenPer5s / 5) * simDt
      );
    }

    if (entity.recallState) {
      entity.recallState.elapsed += simDt;
      if (entity.recallState.elapsed >= entity.recallState.duration) {
        const team: 'blue' | 'red' =
          entity.team === 'red' || (entity.team !== 'blue' && player.lobbyData.team === 'red')
            ? 'red'
            : 'blue';
        const spawnPos = getTeamSpawnPosition(team, state.map);
        if (entity.position) {
          entity.position.x = spawnPos.x;
          entity.position.z = spawnPos.z;
          entity.position.yVisual = spawnPos.yVisual;
        }
        entity.recallState = undefined;
        player.targetMove = null;
        player.targetEntityId = null;
        player.path = undefined;
      }
    }
  }

  state.fountainPulseTimer += simDt;
  if (state.fountainPulseTimer >= FOUNTAIN_PULSE_INTERVAL_SECONDS) {
    const pulseCount = Math.floor(state.fountainPulseTimer / FOUNTAIN_PULSE_INTERVAL_SECONDS);
    state.fountainPulseTimer -= pulseCount * FOUNTAIN_PULSE_INTERVAL_SECONDS;

    for (const player of state.lobby.players.values()) {
      if (!player.entityId) continue;
      const entity = entityById.get(player.entityId);
      if (!entity || !entity.position || entity.deathState?.isDead) continue;
      const team: 'blue' | 'red' =
        entity.team === 'red' || (entity.team !== 'blue' && player.lobbyData.team === 'red')
          ? 'red'
          : 'blue';
      if (isPointOnAlliedFountain({ x: entity.position.x, z: entity.position.z }, team, state.map)) {
        if (entity.health && entity.health.current < entity.health.max) {
          entity.health.current = Math.min(
            entity.health.max,
            entity.health.current + entity.health.max * FOUNTAIN_PULSE_HEALTH_PERCENT * pulseCount
          );
        }
        if (entity.mana && entity.mana.current < entity.mana.max) {
          entity.mana.current = Math.min(
            entity.mana.max,
            entity.mana.current + entity.mana.max * FOUNTAIN_PULSE_MANA_PERCENT * pulseCount
          );
        }
      }
    }
  }
}

function stepSpellsAndItems(
  state: TickRunnerState,
  entityById: ReadonlyMap<number, GameEntity>,
  simDt: number
): void {
  state.spellController.step(
    state.world,
    simDt,
    state.map,
    state.handleEntityDeath,
    (evt) => state.pendingSpellEvents.push(evt),
    entityById,
    state.completeSpellCastWindup,
    state.nextEntityId,
    state.gameTimeSeconds
  );
  state.itemActiveEngine.step(
    state.world,
    simDt,
    state.gameTimeSeconds,
    state.getItemCallbacks(),
    state.itemPassiveEngine,
    entityById
  );
  state.itemPassiveEngine.step(
    state.world,
    simDt,
    state.gameTimeSeconds,
    state.map,
    state.shopManager,
    state.visionManager,
    state.getItemCallbacks(),
    entityById
  );
  state.visionManager?.pruneExpired(state.gameTimeSeconds);
}

function stepCombatAndCollision(
  state: TickRunnerState,
  entityById: ReadonlyMap<number, GameEntity>,
  simDt: number
): void {
  const recordAttackReveal = (attacker: GameEntity, target: GameEntity): void => {
    state.visionManager?.recordAttackReveal(attacker, target, state.world, state.gameTimeSeconds);
  };

  state.playerCombat.step(
    state.world,
    state.lobby.players.values(),
    state.pathfinder,
    state.map,
    simDt,
    state.gameTimeSeconds,
    state.combatTracker,
    state.nextEntityId,
    state.handleEntityDeath,
    state.recordMeleeHit,
    state.executeSpellCast,
    (attacker, target, finalDamage) => {
      state.spellController.handleAutoAttackHit(
        attacker,
        target,
        state.world,
        state.handleEntityDeath,
        (evt) => state.pendingSpellEvents.push(evt)
      );
      state.itemPassiveEngine.onAutoAttackHit(
        attacker,
        target,
        state.world,
        state.gameTimeSeconds,
        state.getItemCallbacks()
      );
      if ((finalDamage ?? 0) > 0 && target.champion) {
        state.itemPassiveEngine.onDamageReceivedPost(
          target,
          attacker,
          'physical',
          true,
          finalDamage ?? 0,
          state.world,
          state.gameTimeSeconds,
          state.getItemCallbacks()
        );
      }
    },
    state.createCombatVisibilityLookup(entityById),
    (attacker, target, projectile) => {
      recordAttackReveal(attacker, target);
      state.spellController.handleAutoAttackExecuted(attacker);
      state.itemPassiveEngine.onAttackExecuted(
        attacker,
        target,
        projectile ?? null,
        state.world,
        state.gameTimeSeconds,
        state.nextEntityId,
        state.shopManager,
        state.getItemCallbacks()
      );
    },
    entityById,
    state.recordAttackWindup
  );

  const postPlayerCanSee = state.createCombatVisibilityLookup(entityById);

  state.turretCombat.step(
    state.world,
    simDt,
    state.gameTimeSeconds,
    state.combatTracker,
    state.nextEntityId,
    postPlayerCanSee,
    recordAttackReveal,
    state.handleEntityDeath,
    (evt) => state.pendingSpellEvents.push(evt),
    state.map
  );

  state.minionCombat.step(
    state.world,
    state.pathfinder,
    state.map,
    simDt,
    state.gameTimeSeconds,
    state.combatTracker,
    state.nextEntityId,
    state.handleEntityDeath,
    state.recordMeleeHit,
    postPlayerCanSee,
    recordAttackReveal,
    (tgt, src, dmgType, isAA, finalDamage) => {
      state.itemPassiveEngine.onDamageReceivedPost(
        tgt,
        src,
        dmgType,
        isAA,
        finalDamage,
        state.world,
        state.gameTimeSeconds,
        state.getItemCallbacks()
      );
    },
    state.recordAttackWindup
  );

  resolveWorldEntityCollisions(state.world.entities, state.map);
}

function handleSpookyGhostImpact(
  state: TickRunnerState,
  target: GameEntity,
  result: DamageResult,
  source: GameEntity | undefined
): void {
  if (!source || !target.position || result.isDead || isEntityDead(target)) return;
  applyCrowdControl(target, {
    type: 'slow',
    sourceEntityId: source.id,
    duration: 3.0,
    remainingDuration: 3.0,
    expiresAt: 0,
    slowPercent: 0.4,
  });
  state.shopManager.recalculateStats(target, state.world, state.gameTimeSeconds);
  const viewerTeam: 'blue' | 'red' = source.team === 'red' ? 'red' : 'blue';
  target.revealState = target.revealState ?? { blueUntilSimSec: 0, redUntilSimSec: 0 };
  if (viewerTeam === 'blue') {
    target.revealState.blueUntilSimSec = Math.max(
      target.revealState.blueUntilSimSec,
      state.gameTimeSeconds + 4
    );
  } else {
    target.revealState.redUntilSimSec = Math.max(
      target.revealState.redUntilSimSec,
      state.gameTimeSeconds + 4
    );
  }
  state.pendingSpellEvents.push({
    type: 'item_active_vfx',
    casterId: source.id,
    behaviorId: 'spooky_ghost_impact',
    position: {
      x: target.position.x,
      yVisual: target.position.yVisual ?? 0,
      z: target.position.z,
    },
    radius: 1.6,
    team: source.team,
  });
}

function stepWorldProjectiles(state: TickRunnerState, simDt: number): void {
  stepProjectiles(
    state.world,
    simDt,
    (target, result, source, proj) => {
      if (proj?.projectile && !proj.projectile.hasBeenSnapshotted && proj.position && target.position) {
        const launchY = source?.position
          ? (source.position.yVisual ?? 0) + getEntityLaunchYOffset(source)
          : proj.position.yVisual;
        const targetY = (target.position.yVisual ?? 0) + getEntityCenterYOffset(target);
        state.pendingSpellEvents.push({
          type: 'projectile_flight',
          id: proj.id,
          startPos: {
            x: source?.position?.x ?? proj.position.x,
            yVisual: launchY,
            z: source?.position?.z ?? proj.position.z,
          },
          endPos: {
            x: target.position.x,
            yVisual: targetY,
            z: target.position.z,
          },
          speed: proj.projectile.speed,
          spellId: proj.projectile.spellId,
          sourceEntityId: proj.projectile.sourceId,
          sourceChampionId: source?.champion?.championId,
          minionType: source?.minion?.type,
          monsterType: source?.monster?.monsterType,
          isEmpowered: Boolean(proj.projectile.isCritical || source?.minion?.isPrimalHarvest) || undefined,
          team: proj.team,
        });
      }
      const callbacks = state.getItemCallbacks();
      if (proj?.projectile?.spellId === 'item_spooky_ghost') {
        handleSpookyGhostImpact(state, target, result, source);
        return;
      }
      if (source?.champion) {
        if (!proj?.projectile?.spellId || proj.projectile.spellId === 'runaans_bolt') {
          if (!proj?.projectile?.spellId) {
            state.spellController.handleAutoAttackHit(
              source,
              target,
              state.world,
              state.handleEntityDeath,
              (evt) => state.pendingSpellEvents.push(evt)
            );
          }
          state.itemPassiveEngine.onAutoAttackHit(
            source,
            target,
            state.world,
            state.gameTimeSeconds,
            callbacks,
            {
              projectile: proj,
              skipRunaans: proj?.projectile?.spellId === 'runaans_bolt',
            }
          );
        } else {
          state.itemPassiveEngine.onSpellHit(
            source,
            target,
            result.finalDamage,
            state.world,
            state.gameTimeSeconds,
            proj.projectile.isSingleTarget ?? true,
            callbacks
          );
        }
      }
      if (result.finalDamage > 0 && target.champion) {
        state.itemPassiveEngine.onDamageReceivedPost(
          target,
          source,
          proj?.projectile?.damageType ?? 'physical',
          Boolean(proj?.projectile?.isAutoAttack),
          result.finalDamage,
          state.world,
          state.gameTimeSeconds,
          callbacks
        );
      }

      if (source?.monster?.monsterType === 'vilemaw' && !result.isDead) {
        applyBramblehornShred(target, BRAMBLEHORN_SHRED_RANGED_STACKS, source.id);
        state.shopManager.recalculateStats(target, state.world, state.gameTimeSeconds);
      }

      if (result.isDead) {
        state.handleEntityDeath(target, source);
      }
    },
    state.gameTimeSeconds
  );
}

function broadcastTickSnapshots(
  state: TickRunnerState,
  entityById: Map<number, GameEntity>,
  tickStartMs: number
): number {
  const serverTime = Date.now();
  const entitiesSnapshot = buildEntitySnapshots(
    state.world,
    state.lobby.players.values(),
    state.map,
    state.gameTimeSeconds,
    serverTime
  );

  const meleeHitsCopy = [...state.pendingMeleeHits];
  const spellEventsCopy = [...state.pendingSpellEvents];
  const animationEventsCopy = [...state.pendingAnimationEvents];
  state.pendingMeleeHits.length = 0;
  state.pendingSpellEvents.length = 0;
  state.pendingAnimationEvents.length = 0;

  const tickDurationMs = Math.round((performance.now() - tickStartMs) * 100) / 100;

  if (state.visionManager) {
    entityById.clear();
    for (const entity of state.world.entities) {
      entityById.set(entity.id, entity);
    }

    const blueVis = state.visionManager.computeTeamVisibility(
      state.world,
      'blue',
      state.gameTimeSeconds,
      entityById
    );
    const redVis = state.visionManager.computeTeamVisibility(
      state.world,
      'red',
      state.gameTimeSeconds,
      entityById
    );

    const bluePayload = JSON.stringify({
      type: 'snapshot',
      snapshot: buildTeamSnapshotPacket(
        state.currentTick,
        serverTime,
        state.gameTimeSeconds,
        state.speedMultiplier,
        entitiesSnapshot,
        entityById,
        meleeHitsCopy,
        spellEventsCopy,
        'blue',
        blueVis,
        redVis,
        state.visionManager,
        tickDurationMs,
        animationEventsCopy
      ),
    } satisfies ServerMessage);

    const redPayload = JSON.stringify({
      type: 'snapshot',
      snapshot: buildTeamSnapshotPacket(
        state.currentTick,
        serverTime,
        state.gameTimeSeconds,
        state.speedMultiplier,
        entitiesSnapshot,
        entityById,
        meleeHitsCopy,
        spellEventsCopy,
        'red',
        redVis,
        blueVis,
        state.visionManager,
        tickDurationMs,
        animationEventsCopy
      ),
    } satisfies ServerMessage);

    if (state.onTeamSnapshot) {
      state.onTeamSnapshot('blue', bluePayload);
      state.onTeamSnapshot('red', redPayload);
      return tickDurationMs;
    }

    for (const player of state.lobby.players.values()) {
      if (player.socket.readyState === WebSocket.OPEN) {
        player.socket.send(player.lobbyData.team === 'red' ? redPayload : bluePayload);
      }
    }
    return tickDurationMs;
  }

  const snapshotPacket: SnapshotPacket = {
    tick: state.currentTick,
    serverTime,
    serverTickMs: tickDurationMs,
    gameTimeSeconds: Math.floor(state.gameTimeSeconds),
    speedMultiplier: state.speedMultiplier,
    entities: entitiesSnapshot,
    meleeHits: meleeHitsCopy.length > 0 ? meleeHitsCopy : undefined,
    spellEvents: spellEventsCopy.length > 0 ? spellEventsCopy : undefined,
    animationEvents: animationEventsCopy.length > 0 ? animationEventsCopy : undefined,
  };
  const payload = JSON.stringify({
    type: 'snapshot',
    snapshot: snapshotPacket,
  } satisfies ServerMessage);

  for (const player of state.lobby.players.values()) {
    if (player.socket.readyState === WebSocket.OPEN) {
      player.socket.send(payload);
    }
  }
  return tickDurationMs;
}
