import {
  BRAMBLEHORN_BUFF_ID,
  calculateRespawnTimeSeconds,
  clearEntityMovementAndCC,
  GameEntity,
  GameEventBus,
  GameWorld,
  HARVEST_VALLEY_OBJECTIVES,
  INHIBITOR_RESPAWN_MS,
  isPlayableTeam,
  MatchEndedPacket,
  RecentCombatTracker,
} from '@zoonexus/shared';
import { JungleCampManager } from '../jungle/jungle_camp_manager';
import { ShopManager } from '../items/shop_manager';
import { LobbyCoordinator } from './lobby_coordinator';

const ASSIST_WINDOW_SEC = 10;
const POST_GAME_RESET_DELAY_MS = 12000;

export interface DeathProcessorContext {
  world: GameWorld;
  lobby: LobbyCoordinator;
  eventBus: GameEventBus;
  shopManager: ShopManager;
  jungleManager: JungleCampManager;
  combatTracker: RecentCombatTracker;
  recentChampionDamageByVictim: Map<number, Map<number, number>>;
  destroyedObjectives: Set<string>;
  gameTimeSeconds: number;
  isFastForwarding: boolean;
  updateObjectiveActiveStates: () => void;
  schedulePostGameReset: (delayMs: number) => void;
  onPostGameStarted?: () => void;
}

export function processEntityDeath(
  target: GameEntity,
  killer: GameEntity | undefined,
  ctx: DeathProcessorContext
): void {
  if (target.champion?.isPracticeDummy || target.deathState?.isDead || target.objectiveState?.destroyed) {
    return;
  }
  clearEntityMovementAndCC(target);

  if (target.champion) {
    processChampionDeath(target, killer, ctx);
    return;
  }

  if (target.objectiveState) {
    processObjectiveDeath(target, killer, ctx);
    return;
  }

  if (target.minion && !target.deathState?.isDead) {
    ctx.eventBus.emit('minion:kill', {
      gameTime: ctx.gameTimeSeconds,
      victimId: target.id,
      killerId: killer?.id,
      killerTeam: isPlayableTeam(killer?.team) ? killer.team : undefined,
      minionType: target.minion.type,
      position: {
        x: target.position?.x ?? 0,
        z: target.position?.z ?? 0,
      },
    });
    target.combatTarget = undefined;
    target.pathNav = undefined;
    if (target.autoAttack) {
      target.autoAttack.windupRemaining = undefined;
    }
    target.deathState = {
      isDead: true,
      respawnAt: 0,
      corpseDespawnRemainingSec: 1.3,
    };
    return;
  }

  if (target.monster) {
    ctx.jungleManager.handleMonsterDeath(
      target,
      killer,
      ctx.world,
      ctx.gameTimeSeconds,
      ctx.eventBus,
      (s, t) => {
        if (!ctx.isFastForwarding) ctx.lobby.broadcastChat(s, t);
      }
    );
  }
}

function processChampionDeath(
  target: GameEntity,
  killer: GameEntity | undefined,
  ctx: DeathProcessorContext
): void {
  if (target.buffs?.some((b) => b.id === BRAMBLEHORN_BUFF_ID)) {
    target.buffs = target.buffs.filter((b) => b.id !== BRAMBLEHORN_BUFF_ID);
    ctx.shopManager.recalculateStats(target, ctx.world, ctx.gameTimeSeconds);
  }
  const respawnSec = calculateRespawnTimeSeconds(ctx.gameTimeSeconds);
  target.deathState = {
    isDead: true,
    respawnAt: 0,
    respawnRemainingSec: respawnSec,
  };
  target.combatStats = target.combatStats ?? {
    kills: 0,
    deaths: 0,
    assists: 0,
    minionKills: 0,
    monsterKills: 0,
  };
  target.combatStats.deaths += 1;

  const player = Array.from(ctx.lobby.players.values()).find((p) => p.entityId === target.id);
  if (player) {
    player.targetMove = null;
    player.targetEntityId = null;
    player.path = undefined;
    player.bufferedCommand = null;
  }
  ctx.lobby.broadcastChat('System', `${player?.lobbyData.name ?? 'A champion'} was slain! Respawn in ${respawnSec}s.`);

  const victimDamageMap = ctx.recentChampionDamageByVictim.get(target.id);
  const recentChampAttackers: number[] = [];
  if (victimDamageMap) {
    const entries = Array.from(victimDamageMap.entries())
      .filter(([, hitSimSec]) => ctx.gameTimeSeconds - hitSimSec <= ASSIST_WINDOW_SEC)
      .sort((a, b) => b[1] - a[1]);
    for (const [attackerId] of entries) {
      recentChampAttackers.push(attackerId);
    }
    ctx.recentChampionDamageByVictim.delete(target.id);
  }
  for (const attackerId of ctx.combatTracker.getRecentAttackersOf(target.id, ctx.gameTimeSeconds, ASSIST_WINDOW_SEC)) {
    if (recentChampAttackers.includes(attackerId)) continue;
    const attacker = ctx.world.entities.find((e: GameEntity) => e.id === attackerId);
    if (attacker?.champion && !attacker.champion.isPracticeDummy && attacker.team !== target.team) {
      recentChampAttackers.push(attackerId);
    }
  }

  let killerEntity: GameEntity | undefined =
    killer?.champion && !killer.champion.isPracticeDummy && killer.team !== target.team
      ? killer
      : undefined;
  if (!killerEntity && recentChampAttackers.length > 0) {
    const fallbackKillerId = recentChampAttackers[0]!;
    killerEntity = ctx.world.entities.find((e: GameEntity) => e.id === fallbackKillerId);
  }

  const killerTeam = killerEntity?.team;
  if (killerEntity?.champion && isPlayableTeam(killerTeam)) {
    const assistIds = recentChampAttackers.filter((id) => id !== killerEntity.id);
    ctx.eventBus.emit('champion:kill', {
      gameTime: ctx.gameTimeSeconds,
      victimId: target.id,
      killerId: killerEntity.id,
      killerTeam,
      assistIds,
      isFirstBlood: false,
      victimLevel: target.progression?.level ?? 1,
      killerLevel: killerEntity.progression?.level ?? 1,
    });
  }
}

function processObjectiveDeath(
  target: GameEntity,
  killer: GameEntity | undefined,
  ctx: DeathProcessorContext
): void {
  if (!target.objectiveState) return;
  target.objectiveState.destroyed = true;
  target.objectiveState.isActive = false;
  ctx.destroyedObjectives.add(target.objectiveState.id);

  const objDef = HARVEST_VALLEY_OBJECTIVES[target.objectiveState.id];
  ctx.lobby.broadcastChat('System', `${objDef?.name ?? target.objectiveState.id} has been destroyed!`);

  ctx.eventBus.emit('objective:destroyed', {
    gameTime: ctx.gameTimeSeconds,
    objectiveId: target.objectiveState.id,
    objectiveType: target.objectiveState.type,
    team: target.objectiveState.team,
    killerId: killer?.id,
    killerTeam: isPlayableTeam(killer?.team) ? killer.team : undefined,
    position: {
      x: target.position?.x ?? 0,
      z: target.position?.z ?? 0,
    },
  });

  if (target.objectiveState.type === 'inhibitor') {
    target.objectiveState.respawnRemainingMs = INHIBITOR_RESPAWN_MS;
  } else if (target.objectiveState.type === 'nexus') {
    const destroyedNexusTeam = target.objectiveState.team;
    const winningTeam: 'blue' | 'red' = destroyedNexusTeam === 'blue' ? 'red' : 'blue';
    ctx.lobby.phase = 'POST_GAME';

    const payload: MatchEndedPacket = {
      winningTeam,
      destroyedNexusTeam,
      nexusPosition: {
        x: target.position?.x ?? 0,
        yVisual: target.position?.yVisual ?? 0,
        z: target.position?.z ?? 0,
      },
      gameTimeSeconds: ctx.gameTimeSeconds,
    };

    ctx.lobby.broadcast({ type: 'match_ended', payload });
    ctx.lobby.broadcastChat('System', `🏆 VICTORY FOR ${winningTeam.toUpperCase()} TEAM! Game Over.`);
    ctx.lobby.broadcastRoomState();
    ctx.onPostGameStarted?.();
    ctx.schedulePostGameReset(POST_GAME_RESET_DELAY_MS);
  }

  ctx.updateObjectiveActiveStates();
}
