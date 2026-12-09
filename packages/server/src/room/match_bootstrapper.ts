import { DEFAULT_CHAMPION_ID, getChampionArchetype } from '@zoonexus/content';
import {
  computeChampionStats,
  computeElevation,
  createInitialItemInventory,
  DamagePopupPacket,
  GameEntity,
  GameEventBus,
  GameWorld,
  getTotalXPForLevel,
  getXPToNextLevel,
  HARVEST_VALLEY_OBJECTIVES,
  isObjectiveActive,
  MapDefinition,
  mobaToMeters,
  PRIMAL_HARVEST_DURATION_SECONDS,
  setWorldDamageObserver,
  setWorldSpellShieldObserver,
  SpellVisualEvent,
  STARTING_GOLD,
  TURRET_MINION_VULNERABILITY_ID,
} from '@zoonexus/shared';
import { WebSocket } from 'ws';
import { AltarManager } from '../altars/altar_manager';
import { isTurretObjective } from '../combat/combat_helpers';
import {
  isPracticeModeEnabled,
  isPracticeWaveClashEnabled,
  PRACTICE_START_TIME_SECONDS,
  PRACTICE_STARTING_GOLD,
  spawnPracticeDummies,
  spawnPracticeWaveClash,
} from '../combat/practice_dummy';
import { EconomyManager } from '../economy/economy_manager';
import { ItemActiveEngine } from '../items/active_engine';
import { ItemPassiveCallbacks, ItemPassiveEngine } from '../items/passive_engine';
import { ShopManager } from '../items/shop_manager';
import { JungleCampManager } from '../jungle/jungle_camp_manager';
import { RelicManager } from '../relics/relic_manager';
import { SpellController } from '../spells/spell_controller';
import { LobbyCoordinator } from './lobby_coordinator';
import { getTeamSpawnPosition } from './snapshot_builder';

export interface MatchBootstrapContext {
  world: GameWorld;
  map: MapDefinition;
  lobby: LobbyCoordinator;
  eventBus: GameEventBus;
  altarManager: AltarManager;
  relicManager: RelicManager;
  jungleManager: JungleCampManager;
  economyManager: EconomyManager;
  shopManager: ShopManager;
  itemPassiveEngine: ItemPassiveEngine;
  itemActiveEngine: ItemActiveEngine;
  spellController: SpellController;
  destroyedObjectives: Set<string>;
  recentChampionDamageByVictim: Map<number, Map<number, number>>;
  primalHarvestUntilSimSec: Record<'blue' | 'red', number>;
  pendingSpellEvents: SpellVisualEvent[];
  pendingAnimationEvents: Array<{ entityId: number; trigger: string }>;
  getGameTimeSeconds: () => number;
  getIsFastForwarding: () => boolean;
  nextEntityId: () => number;
  getItemCallbacks: () => ItemPassiveCallbacks;
  applyMinionPrimalHarvest: (minion: GameEntity, isPrimal: boolean) => void;
  canTeamSeeTarget: (team: 'blue' | 'red', target: GameEntity) => boolean;
  fastForwardSimulationTo: (targetSeconds: number) => void;
}

export function isStartAtLevel18Enabled(): boolean {
  return (
    process.env.START_AT_LEVEL_18 === 'true' ||
    process.env.START_LEVEL === '18' ||
    process.env.START_LEVEL_18 === 'true'
  );
}

export function bootstrapMatchWorld(ctx: MatchBootstrapContext): void {
  spawnObjectives(ctx);
  wireSubsystemHooks(ctx);
  wireWorldObservers(ctx);
  spawnPlayerChampions(ctx);

  const practiceMode = isPracticeModeEnabled();
  const initialLevel = isStartAtLevel18Enabled() ? 18 : 1;

  if (practiceMode) {
    spawnPracticeDummies(ctx.world, ctx.map, ctx.nextEntityId, initialLevel);
    ctx.fastForwardSimulationTo(PRACTICE_START_TIME_SECONDS);
    for (const player of ctx.lobby.players.values()) {
      if (!player.entityId) continue;
      const entity = ctx.world.entities.find((e: GameEntity) => e.id === player.entityId);
      if (entity?.wallet) {
        entity.wallet.currentGold = PRACTICE_STARTING_GOLD;
        entity.wallet.totalGoldEarned = PRACTICE_STARTING_GOLD;
      }
    }
    if (isPracticeWaveClashEnabled()) {
      spawnPracticeWaveClash(ctx.world, ctx.map, ctx.nextEntityId);
    }
  }

  ctx.lobby.broadcastRoomState();
  ctx.lobby.broadcastChat('System', 'Match started! Welcome to Zoonexus.');
  if (practiceMode) {
    ctx.lobby.broadcastChat(
      'System',
      'Practice Mode active: 100,000 starting gold, spawn target dummies & match started at 03:00.'
    );
  }
}

function spawnObjectives(ctx: MatchBootstrapContext): void {
  for (const [objId, objDef] of Object.entries(HARVEST_VALLEY_OBJECTIVES)) {
    const landmark = ctx.map.landmarks.find((lm) => lm.id === objId);
    const position = landmark
      ? { x: landmark.position.x, z: landmark.position.z, yVisual: landmark.height }
      : { x: 0, z: 0, yVisual: 0 };

    const isStandardTurret = isTurretObjective(objDef.type);
    const isArmedTurret = isStandardTurret || objDef.type === 'fountain_turret';

    ctx.world.add({
      id: ctx.nextEntityId(),
      position,
      velocity: { vx: 0, vz: 0 },
      health: { current: objDef.maxHealth, max: objDef.maxHealth },
      stats: {
        attackDamage: objDef.attackDamage,
        abilityPower: 0,
        armor: objDef.armor,
        magicResist: objDef.magicResist,
        moveSpeed: 0,
        healthRegenPer5s: objDef.healthRegenPer5s,
      },
      team: objDef.team,
      objectiveState: {
        id: objDef.id,
        type: objDef.type,
        team: objDef.team,
        lane: objDef.lane,
        isActive: isObjectiveActive(objDef.id, ctx.destroyedObjectives),
        destroyed: false,
        untargetable: objDef.untargetable,
      },
      autoAttack:
        isArmedTurret && objDef.attackDamage > 0
          ? {
              attackRange: mobaToMeters(objDef.attackRange),
              attackDamage: objDef.attackDamage,
              cooldownRemaining: 0,
              attackSpeed: objDef.attackSpeed,
              projectileSpeed: mobaToMeters(objDef.projectileSpeed),
            }
          : undefined,
      passives: isStandardTurret ? [TURRET_MINION_VULNERABILITY_ID] : undefined,
    });
  }
}

function wireSubsystemHooks(ctx: MatchBootstrapContext): void {
  ctx.itemPassiveEngine.reset();
  ctx.itemActiveEngine.reset();
  ctx.altarManager.initialize(ctx.world, ctx.nextEntityId);
  ctx.relicManager.initialize(ctx.world, ctx.nextEntityId);
  ctx.jungleManager.initialize();

  ctx.economyManager.setItemHooks({
    onLevelUp: (entity) => {
      ctx.itemPassiveEngine.onLevelUp(entity);
      ctx.shopManager.recalculateStats(entity, ctx.world, ctx.getGameTimeSeconds());
    },
    onUnitKilled: (killer, victim, assistIds) => {
      ctx.itemPassiveEngine.onUnitKilled(
        killer,
        victim,
        assistIds,
        ctx.world,
        ctx.getGameTimeSeconds(),
        ctx.getItemCallbacks()
      );
      ctx.shopManager.recalculateStats(killer, ctx.world, ctx.getGameTimeSeconds());
    },
    onPrimalHarvestAwarded: (team, livingAllies) => {
      ctx.primalHarvestUntilSimSec[team] =
        ctx.getGameTimeSeconds() + PRIMAL_HARVEST_DURATION_SECONDS;
      for (const ally of livingAllies) {
        ctx.shopManager.recalculateStats(ally, ctx.world, ctx.getGameTimeSeconds());
      }
      for (const entity of ctx.world.entities) {
        if (entity.minion && entity.team === team && !entity.deathState?.isDead) {
          ctx.applyMinionPrimalHarvest(entity, true);
        }
      }
    },
  });

  ctx.spellController.setItemHooks({
    onSpellCast: (caster, slot, manaSpent, world) => {
      ctx.itemPassiveEngine.onSpellCast(caster, slot, manaSpent, world, ctx.getGameTimeSeconds());
      ctx.shopManager.recalculateStats(caster, world, ctx.getGameTimeSeconds());
    },
    onSpellHit: (caster, target, damage, world, isSingleTarget) => {
      ctx.itemPassiveEngine.onSpellHit(
        caster,
        target,
        damage,
        world,
        ctx.getGameTimeSeconds(),
        isSingleTarget,
        ctx.getItemCallbacks()
      );
    },
    onHealOrShieldAlly: (caster, ally) => {
      ctx.itemPassiveEngine.onHealOrShieldAlly(caster, ally);
    },
    onStatsDirty: (entity) => {
      ctx.shopManager.recalculateStats(entity, ctx.world, ctx.getGameTimeSeconds());
    },
    onDamageReceivedPost: (target, source, damageType, isAutoAttack, finalDamage, world) => {
      ctx.itemPassiveEngine.onDamageReceivedPost(
        target,
        source,
        damageType,
        isAutoAttack,
        finalDamage,
        world,
        ctx.getGameTimeSeconds(),
        ctx.getItemCallbacks()
      );
    },
  });

  ctx.economyManager.initialize(
    ctx.world,
    ctx.eventBus,
    (team) => ctx.altarManager.hasAltarBuff(team),
    (s, t) => {
      if (!ctx.getIsFastForwarding()) ctx.lobby.broadcastChat(s, t);
    },
    (entityId, gold, xp, position) => {
      if (ctx.getIsFastForwarding()) return;
      const player = Array.from(ctx.lobby.players.values()).find((p) => p.entityId === entityId);
      if (player && player.socket.readyState === WebSocket.OPEN) {
        ctx.lobby.send(player.socket, {
          type: 'reward_popup',
          popup: {
            entityId,
            gold,
            xp,
            position: {
              x: position.x,
              yVisual: computeElevation(position.x, position.z, ctx.map),
              z: position.z,
            },
          },
        });
      }
    }
  );
}

function wireWorldObservers(ctx: MatchBootstrapContext): void {
  setWorldDamageObserver(ctx.world, (target, source, damage, result) => {
    ctx.spellController.handleDamageReceived(target, source, damage, result.finalDamage);
    if (
      result.finalDamage > 0 &&
      target.champion &&
      !target.champion.isPracticeDummy &&
      source?.champion &&
      !source.champion.isPracticeDummy &&
      source.team !== target.team
    ) {
      let victimMap = ctx.recentChampionDamageByVictim.get(target.id);
      if (!victimMap) {
        victimMap = new Map<number, number>();
        ctx.recentChampionDamageByVictim.set(target.id, victimMap);
      }
      victimMap.set(source.id, ctx.getGameTimeSeconds());
    }
    if (ctx.getIsFastForwarding() || !target.position) return;
    const amount = Math.round(result.finalDamage);
    if (amount < 1) return;

    const sourceId = source?.id ?? damage.sourceEntityId;
    if (!target.champion && sourceId === undefined) return;
    const popup: DamagePopupPacket = {
      targetId: target.id,
      sourceId,
      amount,
      damageType: damage.type,
      isCritical: damage.isCritical || undefined,
      position: {
        x: target.position.x,
        yVisual: target.position.yVisual ?? 0,
        z: target.position.z,
      },
    };

    for (const player of ctx.lobby.players.values()) {
      if (player.socket.readyState !== WebSocket.OPEN || !player.entityId) continue;
      const isVictim = player.entityId === target.id;
      const isAttacker = sourceId !== undefined && player.entityId === sourceId;
      if (!isVictim && (!isAttacker || !ctx.canTeamSeeTarget(player.lobbyData.team, target))) {
        continue;
      }
      ctx.lobby.send(player.socket, { type: 'damage_popup', popup });
    }
  });

  setWorldSpellShieldObserver(ctx.world, (target) => {
    if (ctx.getIsFastForwarding() || !target.position) return;
    ctx.pendingSpellEvents.push({
      type: 'item_active_vfx',
      casterId: target.id,
      behaviorId: 'spell_shield_block',
      position: {
        x: target.position.x,
        yVisual: target.position.yVisual ?? 0,
        z: target.position.z,
      },
      radius: 1.8,
      team: target.team,
    });
  });
}

function spawnPlayerChampions(ctx: MatchBootstrapContext): void {
  const practiceMode = isPracticeModeEnabled();
  const initialLevel = isStartAtLevel18Enabled() ? 18 : 1;
  const startingGold = practiceMode ? PRACTICE_STARTING_GOLD : STARTING_GOLD;

  for (const player of ctx.lobby.players.values()) {
    const spawnPos = getTeamSpawnPosition(player.lobbyData.team, ctx.map);
    const entityId = ctx.nextEntityId();
    player.entityId = entityId;

    const championId =
      player.lobbyData.championId ?? player.lobbyData.hoveredChampionId ?? DEFAULT_CHAMPION_ID;
    player.lobbyData.championId = championId;
    player.lobbyData.hoveredChampionId = undefined;
    const champBaseline = computeChampionStats(getChampionArchetype(championId), initialLevel);

    const entity: GameEntity = {
      id: entityId,
      position: { x: spawnPos.x, z: spawnPos.z, yVisual: spawnPos.yVisual },
      velocity: { vx: 0, vz: 0 },
      health: { current: champBaseline.maxHealth, max: champBaseline.maxHealth },
      mana: { current: champBaseline.maxMana, max: champBaseline.maxMana },
      stats: {
        attackDamage: champBaseline.attackDamage,
        abilityPower: 0,
        armor: champBaseline.armor,
        magicResist: champBaseline.magicResist,
        moveSpeed: champBaseline.moveSpeed,
        healthRegenPer5s: champBaseline.healthRegenPer5s,
        manaRegenPer5s: champBaseline.manaRegenPer5s,
      },
      wallet: {
        currentGold: startingGold,
        totalGoldEarned: startingGold,
        passiveGoldDebt: 0,
      },
      combatStats: {
        kills: 0,
        deaths: 0,
        assists: 0,
        minionKills: 0,
        monsterKills: 0,
      },
      progression: {
        level: initialLevel,
        currentXP: 0,
        targetXP: getXPToNextLevel(initialLevel),
        totalXP: getTotalXPForLevel(initialLevel),
      },
      team: player.lobbyData.team,
      champion: { championId },
      itemInventory: createInitialItemInventory(),
      autoAttack: {
        attackRange: mobaToMeters(champBaseline.attackRange),
        attackDamage: champBaseline.attackDamage,
        cooldownRemaining: 0,
        attackSpeed: champBaseline.attackSpeed,
        projectileSpeed: mobaToMeters(champBaseline.projectileSpeed),
        windupDuration: champBaseline.windupDuration,
      },
    };

    ctx.world.add(entity);
    ctx.pendingAnimationEvents.push({ entityId: entity.id, trigger: 'spawn' });
    ctx.spellController.initializeChampionSpells(
      entity,
      championId,
      initialLevel,
      player.lobbyData.summonerSpells ?? { D: 'flash', F: 'ignite' }
    );
    ctx.shopManager.recalculateStats(entity, ctx.world, 0);

    ctx.lobby.send(player.socket, {
      type: 'game_init',
      localPlayerId: player.id,
      team: player.lobbyData.team,
      championId,
      entityId: entity.id,
    });
  }
}
