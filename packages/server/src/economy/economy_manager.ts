import { DEFAULT_CHAMPION_ID, getChampionArchetype, ITEM_CATALOG_BY_ID, ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import {
  ALTAR_CAPTURE_GLOBAL_GOLD,
  ALTAR_PASSIVE_KILL_BONUS_GOLD,
  AltarCapturedEvent,
  applyComputedChampionStats,
  BRAMBLEHORN_BUFF_ID,
  calculateLevelFromXP,
  calculateMonsterKillXP,
  calculatePassiveGold,
  calculatePvPBounties,
  calculatePvPKillXP,
  calculateSharedXP,
  calculateStructureBounty,
  ChampionCombatStats,
  ChampionKillEvent,
  distance2D,
  EntityActiveBuff,
  GameEntity,
  GameEventBus,
  GameWorld,
  isPlayableTeam,
  MINION_DEFINITIONS,
  MINION_XP_SHARE_RADIUS_METERS,
  MinionKillEvent,
  mobaToMeters,
  MONSTER_DEFINITIONS,
  MonsterKillEvent,
  ObjectiveDestroyedEvent,
  PRIMAL_HARVEST_DURATION_SECONDS,
} from '@zoonexus/shared';

const OBJECTIVE_ASSIST_RADIUS_MOBA = 1600;
const EPIC_XP_LEVEL_SCALING = 0.06;
const PRIMAL_HARVEST_BUFF_VALUE = 0.3;

function ensureCombatStats(entity: GameEntity): ChampionCombatStats {
  if (!entity.combatStats) {
    entity.combatStats = { kills: 0, deaths: 0, assists: 0, minionKills: 0, monsterKills: 0 };
  }
  return entity.combatStats;
}

export interface EconomyItemHooks {
  onLevelUp?: (entity: GameEntity, levelsGained: number) => void;
  onUnitKilled?: (killer: GameEntity, victim: GameEntity, assistIds: number[]) => void;
  onPrimalHarvestAwarded?: (team: 'blue' | 'red', livingAllies: GameEntity[]) => void;
}

type RewardPopupCallback = (
  entityId: number,
  gold: number | undefined,
  xp: number | undefined,
  position: { x: number; z: number }
) => void;

interface EconomyInitContext {
  world: GameWorld;
  hasAltarBuff: (team: 'blue' | 'red') => boolean;
  broadcastChat: (sender: string, text: string) => void;
  onRewardPopup?: RewardPopupCallback;
}

export class EconomyManager {
  private hasFirstBloodOccurred = false;
  private itemHooks: EconomyItemHooks = {};

  public setItemHooks(hooks: EconomyItemHooks): void {
    this.itemHooks = hooks;
  }

  public initialize(
    world: GameWorld,
    eventBus: GameEventBus,
    hasAltarBuff: (team: 'blue' | 'red') => boolean,
    broadcastChat: (sender: string, text: string) => void,
    onRewardPopup?: RewardPopupCallback
  ): void {
    this.hasFirstBloodOccurred = false;
    const ctx: EconomyInitContext = { world, hasAltarBuff, broadcastChat, onRewardPopup };

    eventBus.on('champion:kill', (evt) => this.handleChampionKill(evt, ctx));
    eventBus.on('minion:kill', (evt) => this.handleMinionKill(evt, ctx));
    eventBus.on('monster:kill', (evt) => this.handleMonsterKill(evt, ctx));
    eventBus.on('objective:destroyed', (evt) => this.handleObjectiveDestroyed(evt, ctx));
    eventBus.on('altar:captured', (evt) => this.handleAltarCaptured(evt, ctx));
  }

  private handleChampionKill(evt: ChampionKillEvent, ctx: EconomyInitContext): void {
    const killer = ctx.world.entities.find((e: GameEntity) => e.id === evt.killerId);
    const victim = ctx.world.entities.find((e: GameEntity) => e.id === evt.victimId);
    if (!killer || !victim) return;

    const isFirstBlood = !this.hasFirstBloodOccurred;
    this.hasFirstBloodOccurred = true;

    const bounties = calculatePvPBounties(isFirstBlood, evt.assistIds.length);
    const altarBonus =
      isPlayableTeam(killer.team) && ctx.hasAltarBuff(killer.team) ? ALTAR_PASSIVE_KILL_BONUS_GOLD : 0;
    const killerGold = bounties.killerGold + altarBonus;
    this.grantGold(killer, killerGold);
    if (killer.champion && !killer.champion.isPracticeDummy) {
      ensureCombatStats(killer).kills += 1;
    }

    const pos = victim.position ? { x: victim.position.x, z: victim.position.z } : { x: 0, z: 0 };
    for (const assistId of evt.assistIds) {
      const assistChamp = ctx.world.entities.find((e: GameEntity) => e.id === assistId);
      if (!assistChamp) continue;
      this.grantGold(assistChamp, bounties.assistGoldPerPlayer);
      if (assistChamp.champion && !assistChamp.champion.isPracticeDummy) {
        ensureCombatStats(assistChamp).assists += 1;
      }
      ctx.onRewardPopup?.(assistChamp.id, bounties.assistGoldPerPlayer, undefined, pos);
    }

    const xp = calculatePvPKillXP(killer.progression?.level ?? 1, victim.progression?.level ?? 1);
    this.grantXP(killer, xp, ctx.broadcastChat);
    ctx.onRewardPopup?.(killer.id, killerGold, xp, pos);
    this.itemHooks.onUnitKilled?.(killer, victim, evt.assistIds);
  }

  private handleMinionKill(evt: MinionKillEvent, ctx: EconomyInitContext): void {
    const killer = evt.killerId
      ? ctx.world.entities.find((e: GameEntity) => e.id === evt.killerId)
      : undefined;
    const minionDef = evt.minionType ? MINION_DEFINITIONS[evt.minionType] : MINION_DEFINITIONS.melee;

    if (killer?.champion && !killer.champion.isPracticeDummy) {
      const altarBonus =
        isPlayableTeam(killer.team) && ctx.hasAltarBuff(killer.team) ? ALTAR_PASSIVE_KILL_BONUS_GOLD : 0;
      const totalGold = minionDef.baseBounty + altarBonus;
      this.grantGold(killer, totalGold);
      ensureCombatStats(killer).minionKills += 1;
      ctx.onRewardPopup?.(killer.id, totalGold, undefined, evt.position);
    }

    this.itemHooks.onUnitKilled?.(
      killer ?? { id: evt.killerId ?? 0 },
      {
        id: evt.victimId,
        position: { x: evt.position.x, yVisual: 0, z: evt.position.z },
        minion: { type: evt.minionType, lane: 'top', pathIndex: 0 },
      },
      []
    );

    if (!evt.killerTeam) return;
    const nearbyAllies = ctx.world.entities.filter(
      (e: GameEntity) =>
        Boolean(e.champion) &&
        e.team === evt.killerTeam &&
        !e.deathState?.isDead &&
        Boolean(e.position) &&
        distance2D({ x: e.position!.x, z: e.position!.z }, evt.position) <= MINION_XP_SHARE_RADIUS_METERS
    );
    if (nearbyAllies.length === 0) return;

    const sharedXP = calculateSharedXP(minionDef.baseXP, nearbyAllies.length);
    for (const ally of nearbyAllies) {
      this.grantXP(ally, sharedXP, ctx.broadcastChat);
      ctx.onRewardPopup?.(ally.id, undefined, sharedXP, evt.position);
    }
  }

  private handleMonsterKill(evt: MonsterKillEvent, ctx: EconomyInitContext): void {
    const killer = ctx.world.entities.find((e: GameEntity) => e.id === evt.killerId);
    if (!killer || !killer.champion) return;

    if (!killer.champion.isPracticeDummy) {
      ensureCombatStats(killer).monsterKills += 1;
    }

    const altarBonus =
      isPlayableTeam(killer.team) && ctx.hasAltarBuff(killer.team) ? ALTAR_PASSIVE_KILL_BONUS_GOLD : 0;
    const monsterDef = evt.monsterType ? MONSTER_DEFINITIONS[evt.monsterType] : undefined;

    if (evt.isEpicBoss) {
      const totalGold = (monsterDef?.goldPayout ?? 190) + altarBonus;
      this.grantGold(killer, totalGold);
      ctx.onRewardPopup?.(killer.id, totalGold, undefined, evt.position);

      const scaledTeamXP = Math.round(
        (monsterDef?.baseXpPayout ?? 285) * (1 + EPIC_XP_LEVEL_SCALING * Math.max(0, evt.monsterLevel - 1))
      );
      const allies = ctx.world.entities.filter((e: GameEntity) => e.champion && e.team === killer.team);
      const livingAllies: GameEntity[] = [];

      for (const ally of allies) {
        this.grantXP(ally, scaledTeamXP, ctx.broadcastChat);
        ctx.onRewardPopup?.(ally.id, undefined, scaledTeamXP, evt.position);

        if (!ally.deathState?.isDead) {
          ally.buffs = (ally.buffs ?? []).filter((b: EntityActiveBuff) => b.id !== BRAMBLEHORN_BUFF_ID);
          ally.buffs.push({
            id: BRAMBLEHORN_BUFF_ID,
            duration: PRIMAL_HARVEST_DURATION_SECONDS,
            remainingDuration: PRIMAL_HARVEST_DURATION_SECONDS,
            expiresAt: 0,
            value: PRIMAL_HARVEST_BUFF_VALUE,
          });
          livingAllies.push(ally);
        }
      }
      if (isPlayableTeam(killer.team)) {
        this.itemHooks.onPrimalHarvestAwarded?.(killer.team, livingAllies);
      }
    } else {
      const totalGold = (monsterDef?.goldPayout ?? 45) + altarBonus;
      this.grantGold(killer, totalGold);
      const champLevel = killer.progression?.level ?? 1;
      const xp = calculateMonsterKillXP(monsterDef?.baseXpPayout ?? 90, evt.monsterLevel, champLevel);
      this.grantXP(killer, xp, ctx.broadcastChat);
      ctx.onRewardPopup?.(killer.id, totalGold, xp, evt.position);
    }

    this.itemHooks.onUnitKilled?.(killer, { id: 0 }, []);
  }

  private handleObjectiveDestroyed(evt: ObjectiveDestroyedEvent, ctx: EconomyInitContext): void {
    const killerTeam = evt.killerTeam;
    if (!killerTeam) return;

    const assistRadius = mobaToMeters(OBJECTIVE_ASSIST_RADIUS_MOBA);
    const nearbyAllies = ctx.world.entities.filter(
      (e: GameEntity) =>
        Boolean(e.champion) &&
        e.team === killerTeam &&
        !e.deathState?.isDead &&
        Boolean(e.position) &&
        distance2D({ x: e.position!.x, z: e.position!.z }, evt.position) <= assistRadius
    );

    const bounty = calculateStructureBounty(evt.objectiveType, nearbyAllies.length);
    if (bounty.isGlobal) {
      for (const ally of ctx.world.entities) {
        if (ally.champion && ally.team === killerTeam) {
          this.grantGold(ally, bounty.killerOrLocalGoldPerPlayer);
        }
      }
      return;
    }

    if (evt.objectiveType === 'inhibitor') {
      const killer = evt.killerId
        ? ctx.world.entities.find((e: GameEntity) => e.id === evt.killerId)
        : undefined;
      if (killer?.champion) {
        this.grantGold(killer, bounty.killerOrLocalGoldPerPlayer);
      }
      return;
    }

    for (const ally of nearbyAllies) {
      this.grantGold(ally, bounty.killerOrLocalGoldPerPlayer);
    }
  }

  private handleAltarCaptured(evt: AltarCapturedEvent, ctx: EconomyInitContext): void {
    for (const ally of ctx.world.entities) {
      if (!ally.champion || ally.team !== evt.capturedByTeam) continue;
      this.grantGold(ally, ALTAR_CAPTURE_GLOBAL_GOLD);
      if (ally.position) {
        ctx.onRewardPopup?.(ally.id, ALTAR_CAPTURE_GLOBAL_GOLD, undefined, {
          x: ally.position.x,
          z: ally.position.z,
        });
      }
    }
  }

  public stepPassiveGold(world: GameWorld, dt: number): void {
    for (const entity of world.entities) {
      if (!entity.champion || !entity.wallet) continue;

      const result = calculatePassiveGold(dt, entity.wallet.passiveGoldDebt);
      entity.wallet.passiveGoldDebt = result.newAccumulator;
      if (result.goldToGrant > 0) {
        this.grantGold(entity, result.goldToGrant);
      }
    }
  }

  public grantGold(entity: GameEntity, amount: number): void {
    if (!entity.wallet || amount <= 0) return;
    entity.wallet.currentGold += amount;
    entity.wallet.totalGoldEarned += amount;
  }

  public grantXP(
    entity: GameEntity,
    xpAmount: number,
    broadcastChat?: (sender: string, text: string) => void
  ): void {
    if (!entity.progression || xpAmount <= 0) return;

    const oldLevel = entity.progression.level;
    const progress = calculateLevelFromXP(entity.progression.totalXP + xpAmount);

    entity.progression.level = progress.level;
    entity.progression.currentXP = progress.currentLevelXP;
    entity.progression.targetXP = progress.xpToNextLevel;
    entity.progression.totalXP = progress.totalXP;

    if (progress.level > oldLevel) {
      const levelsGained = progress.level - oldLevel;
      if (entity.championSpells) {
        entity.championSpells.spellPoints += levelsGained;
      }

      if (this.itemHooks.onLevelUp && entity.itemInventory) {
        this.itemHooks.onLevelUp(entity, levelsGained);
      } else {
        applyComputedChampionStats({
          entity,
          archetype: getChampionArchetype(entity.champion?.championId ?? DEFAULT_CHAMPION_ID),
          catalog: ITEM_CATALOG_BY_ID,
          mechanicsById: ITEM_MECHANICS_BY_ID,
        });
      }

      broadcastChat?.('System', `⭐ Champion leveled up to Level ${progress.level}!`);
    }
  }

  public reset(): void {
    this.hasFirstBloodOccurred = false;
  }
}
