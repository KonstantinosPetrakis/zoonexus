import {
  ChampionCombatStats,
  ChampionSpellsSnapshot,
  EntityInventorySlotSnapshot,
  EntitySnapshot,
  EntityStats,
  EntityStatusEffects,
  PlayerLocationInfo,
  SpellSlotSnapshot,
  StatusBadgeSnapshot,
  SummonerSpellId,
} from '@zoonexus/shared';

import type { CastableSpellSlot } from './cast_targeting_helpers';

export type LocalCombatHudState = ChampionCombatStats;

export interface ScoreboardChampionState {
  entityId: number;
  playerId?: string;
  playerName?: string;
  championId: string;
  team: 'blue' | 'red';
  isLocalPlayer: boolean;
  level: number;
  isDead: boolean;
  respawnRemainingSec?: number;
  isVisible: boolean;
  kills: number;
  deaths: number;
  assists: number;
  minionKills: number;
  monsterKills: number;
  inventory: EntityInventorySlotSnapshot[];
  activeElixir: EntitySnapshot['activeElixir'] | null;
  summonerSpells?: {
    D: SummonerSpellId;
    F: SummonerSpellId;
  };
  spellD?: SpellSlotSnapshot;
  spellF?: SpellSlotSnapshot;
  summonerCooldownReduction?: number;
}

export interface CastHudState {
  slot: 'Q' | 'W' | 'E' | 'R';
  spellName: string;
  elapsed: number;
  duration: number;
}

export interface LocalItemHudState {
  stats: EntityStats | null;
  inventory: EntityInventorySlotSnapshot[];
  activeElixir: EntitySnapshot['activeElixir'] | null;
  canUndoShop: boolean;
  isOnFountain: boolean;
  isDead: boolean;
  respawnRemainingSec?: number;
  pendingItemSlot: number | null;
  pendingSpellSlot: CastableSpellSlot | null;
}

export interface HarvestWellHudState {
  team: 'blue' | 'red' | 'neutral';
  state: 'LOCKED_PRE_MATCH' | 'UNLOCKED' | 'CAPTURING' | 'LOCKED_POST_CAPTURE';
  lockoutSec: number;
}

export interface ObjectiveHudState {
  relicState: 'UNSPAWNED' | 'AVAILABLE' | 'ON_COOLDOWN';
  relicRespawnSec: number;
  westWell: HarvestWellHudState;
  eastWell: HarvestWellHudState;
  bramblehornStatus: 'unspawned' | 'alive' | 'cleared';
  bramblehornRespawnSec: number;
}

function quantizeCooldown(sec: number | undefined): number {
  if (sec === undefined || sec <= 0) return 0;
  return sec >= 10 ? Math.ceil(sec) * 10 : Math.round(sec * 10);
}

function spellSlotEqual(a?: SpellSlotSnapshot, b?: SpellSlotSnapshot): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.rank === b.rank &&
    quantizeCooldown(a.cooldownRemaining) === quantizeCooldown(b.cooldownRemaining) &&
    a.maxCooldown === b.maxCooldown &&
    a.manaCost === b.manaCost &&
    a.canUpgrade === b.canUpgrade &&
    a.charges === b.charges &&
    a.maxCharges === b.maxCharges &&
    quantizeCooldown(a.rechargeRemaining) === quantizeCooldown(b.rechargeRemaining)
  );
}

function spellsSnapshotEqual(a: ChampionSpellsSnapshot | null, b: ChampionSpellsSnapshot): boolean {
  if (!a) return false;
  return (
    a.spellPoints === b.spellPoints &&
    a.passiveMilestone === b.passiveMilestone &&
    a.summonerSpells?.D === b.summonerSpells?.D &&
    a.summonerSpells?.F === b.summonerSpells?.F &&
    spellSlotEqual(a.P, b.P) &&
    spellSlotEqual(a.Q, b.Q) &&
    spellSlotEqual(a.W, b.W) &&
    spellSlotEqual(a.E, b.E) &&
    spellSlotEqual(a.R, b.R) &&
    spellSlotEqual(a.D, b.D) &&
    spellSlotEqual(a.F, b.F)
  );
}

function activeBadgesEqual(
  a: readonly StatusBadgeSnapshot[] | undefined,
  b: readonly StatusBadgeSnapshot[] | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return (a?.length ?? 0) === 0 && (b?.length ?? 0) === 0;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ba = a[i]!;
    const bb = b[i]!;
    if (
      ba.id !== bb.id ||
      quantizeCooldown(ba.remainingSec) !== quantizeCooldown(bb.remainingSec) ||
      ba.stacks !== bb.stacks ||
      ba.valueText !== bb.valueText
    ) {
      return false;
    }
  }
  return true;
}

function statusEffectsEqual(a: EntityStatusEffects | null, b: EntityStatusEffects | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.slowPercent === b.slowPercent &&
    a.isInBush === b.isInBush &&
    a.isRevealedInBush === b.isRevealedInBush &&
    a.activePotion?.itemId === b.activePotion?.itemId &&
    quantizeCooldown(a.activePotion?.remainingSec) === quantizeCooldown(b.activePotion?.remainingSec) &&
    activeBadgesEqual(a.activeBadges, b.activeBadges)
  );
}

function inventoryEqual(
  a: readonly EntityInventorySlotSnapshot[],
  b: readonly EntityInventorySlotSnapshot[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const sa = a[i]!;
    const sb = b[i]!;
    if (
      sa.slotIndex !== sb.slotIndex ||
      sa.itemId !== sb.itemId ||
      sa.quantity !== sb.quantity ||
      sa.charges !== sb.charges ||
      sa.stacks !== sb.stacks ||
      sa.countText !== sb.countText ||
      sa.isBuffReady !== sb.isBuffReady ||
      quantizeCooldown(sa.cooldownRemaining) !== quantizeCooldown(sb.cooldownRemaining) ||
      sa.maxCooldown !== sb.maxCooldown ||
      quantizeCooldown(sa.passiveCooldownRemaining) !== quantizeCooldown(sb.passiveCooldownRemaining) ||
      sa.passiveMaxCooldown !== sb.passiveMaxCooldown ||
      sa.questProgress !== sb.questProgress ||
      sa.questCompleted !== sb.questCompleted
    ) {
      return false;
    }
  }
  return true;
}

function statsEqual(a: EntityStats | null, b: EntityStats | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.attackDamage === b.attackDamage &&
    a.abilityPower === b.abilityPower &&
    a.armor === b.armor &&
    a.magicResist === b.magicResist &&
    a.moveSpeed === b.moveSpeed &&
    a.attackSpeed === b.attackSpeed &&
    a.attackRange === b.attackRange &&
    a.cooldownReduction === b.cooldownReduction &&
    a.critChance === b.critChance &&
    a.healthRegenPer5s === b.healthRegenPer5s &&
    a.manaRegenPer5s === b.manaRegenPer5s &&
    a.tenacity === b.tenacity &&
    a.armorPenFlat === b.armorPenFlat &&
    a.armorPenPercent === b.armorPenPercent &&
    a.magicPenFlat === b.magicPenFlat &&
    a.magicPenPercent === b.magicPenPercent &&
    a.lifeSteal === b.lifeSteal &&
    a.omnivamp === b.omnivamp &&
    a.healAndShieldPower === b.healAndShieldPower
  );
}

function scoreboardChampionEqual(a: ScoreboardChampionState, b: ScoreboardChampionState): boolean {
  if (
    a.entityId !== b.entityId ||
    a.playerId !== b.playerId ||
    a.playerName !== b.playerName ||
    a.championId !== b.championId ||
    a.team !== b.team ||
    a.isLocalPlayer !== b.isLocalPlayer ||
    a.level !== b.level ||
    a.isDead !== b.isDead ||
    (a.respawnRemainingSec ?? 0) !== (b.respawnRemainingSec ?? 0) ||
    a.isVisible !== b.isVisible ||
    a.kills !== b.kills ||
    a.deaths !== b.deaths ||
    a.assists !== b.assists ||
    a.minionKills !== b.minionKills ||
    a.monsterKills !== b.monsterKills ||
    a.summonerSpells?.D !== b.summonerSpells?.D ||
    a.summonerSpells?.F !== b.summonerSpells?.F ||
    (a.spellD ? Math.ceil(a.spellD.cooldownRemaining) : -1) !==
      (b.spellD ? Math.ceil(b.spellD.cooldownRemaining) : -1) ||
    (a.spellF ? Math.ceil(a.spellF.cooldownRemaining) : -1) !==
      (b.spellF ? Math.ceil(b.spellF.cooldownRemaining) : -1) ||
    a.activeElixir?.itemId !== b.activeElixir?.itemId ||
    (a.activeElixir ? Math.ceil(a.activeElixir.remainingSec) : -1) !==
      (b.activeElixir ? Math.ceil(b.activeElixir.remainingSec) : -1)
  ) {
    return false;
  }
  return inventoryEqual(a.inventory, b.inventory);
}

/**
 * Diff-guards and throttles HUD state updates so 30Hz snapshots and 144Hz render frames
 * do not trigger redundant React re-renders when displayed values are unchanged.
 */
export class HudSyncEmitter {
  private lastGameTime = -1;
  private hasVitals = false;
  private lastHpCur = 0;
  private lastHpMax = 0;
  private lastManaCur = 0;
  private lastManaMax = 0;
  private lastHasShield = false;
  private lastShieldCur = 0;
  private lastShieldMax = 0;
  private lastVitalsEmitAtMs = 0;

  private hasProg = false;
  private lastLevel = 0;
  private lastCurrentXP = 0;
  private lastTargetXP = 0;
  private lastGold = 0;

  private hasCombatStats = false;
  private lastKills = 0;
  private lastDeaths = 0;
  private lastAssists = 0;
  private lastMinionKills = 0;
  private lastMonsterKills = 0;

  private hasRecall = false;
  private lastRecallActive = false;
  private lastRecallElapsedTenths = 0;
  private lastRecallDuration = 0;

  private hasCast = false;
  private lastCastSlot: CastHudState['slot'] | null = null;
  private lastCastElapsedHundredths = 0;
  private lastCastDuration = 0;

  private hasLocation = false;
  private lastAreaName = '';
  private lastFloor = 0;
  private lastIsOnRamp = false;
  private lastElevTenths = 0;
  private lastLocXTenths = 0;
  private lastLocZTenths = 0;
  private lastLocationEmitAtMs = 0;

  private lastSpells: ChampionSpellsSnapshot | null = null;
  private lastStatus: EntityStatusEffects | null | undefined = undefined;
  private lastItemHud: LocalItemHudState | null = null;
  private lastInspectedUnit: EntitySnapshot | null = null;
  private lastScoreboard: ScoreboardChampionState[] | null = null;
  private lastObjectives: ObjectiveHudState | null = null;

  public emitGameTime(sec: number, cb?: (s: number) => void): void {
    if (!cb) return;
    const whole = Math.floor(sec);
    if (whole === this.lastGameTime) return;
    this.lastGameTime = whole;
    cb(whole);
  }

  public emitVitals(
    health: { current: number; max: number },
    mana: { current: number; max: number },
    shield: { current: number; max: number } | undefined,
    cb: (
      h: { current: number; max: number },
      m: { current: number; max: number },
      sh?: { current: number; max: number }
    ) => void
  ): void {
    const hpCur = Math.round(health.current);
    const hpMax = Math.round(health.max);
    const manaCur = Math.round(mana.current);
    const manaMax = Math.round(mana.max);
    const hasSh = Boolean(shield);
    const shCur = shield ? Math.round(shield.current) : 0;
    const shMax = shield ? Math.round(shield.max) : 0;
    if (
      this.hasVitals &&
      hpCur === this.lastHpCur &&
      hpMax === this.lastHpMax &&
      manaCur === this.lastManaCur &&
      manaMax === this.lastManaMax &&
      hasSh === this.lastHasShield &&
      shCur === this.lastShieldCur &&
      shMax === this.lastShieldMax
    ) {
      return;
    }
    const nowMs = performance.now();
    const isSmallGradualTick =
      this.hasVitals &&
      hpMax === this.lastHpMax &&
      manaMax === this.lastManaMax &&
      hasSh === this.lastHasShield &&
      shMax === this.lastShieldMax &&
      hpCur > 0 &&
      manaCur > 0 &&
      Math.abs(hpCur - this.lastHpCur) < 25 &&
      Math.abs(manaCur - this.lastManaCur) < 25 &&
      Math.abs(shCur - this.lastShieldCur) < 25;
    if (isSmallGradualTick && nowMs - this.lastVitalsEmitAtMs < 65) {
      return;
    }
    this.hasVitals = true;
    this.lastVitalsEmitAtMs = nowMs;
    this.lastHpCur = hpCur;
    this.lastHpMax = hpMax;
    this.lastManaCur = manaCur;
    this.lastManaMax = manaMax;
    this.lastHasShield = hasSh;
    this.lastShieldCur = shCur;
    this.lastShieldMax = shMax;
    cb(health, mana, shield);
  }

  public emitProgression(
    prog: { level: number; currentXP: number; targetXP: number; gold: number },
    cb?: (p: { level: number; currentXP: number; targetXP: number; gold: number }) => void
  ): void {
    if (!cb) return;
    const gold = Math.floor(prog.gold);
    if (
      this.hasProg &&
      prog.level === this.lastLevel &&
      prog.currentXP === this.lastCurrentXP &&
      prog.targetXP === this.lastTargetXP &&
      gold === this.lastGold
    ) {
      return;
    }
    this.hasProg = true;
    this.lastLevel = prog.level;
    this.lastCurrentXP = prog.currentXP;
    this.lastTargetXP = prog.targetXP;
    this.lastGold = gold;
    cb(prog);
  }

  public emitCombatStats(
    stats: LocalCombatHudState,
    cb?: (s: LocalCombatHudState) => void
  ): void {
    if (!cb) return;
    if (
      this.hasCombatStats &&
      stats.kills === this.lastKills &&
      stats.deaths === this.lastDeaths &&
      stats.assists === this.lastAssists &&
      stats.minionKills === this.lastMinionKills &&
      stats.monsterKills === this.lastMonsterKills
    ) {
      return;
    }
    this.hasCombatStats = true;
    this.lastKills = stats.kills;
    this.lastDeaths = stats.deaths;
    this.lastAssists = stats.assists;
    this.lastMinionKills = stats.minionKills;
    this.lastMonsterKills = stats.monsterKills;
    cb(stats);
  }

  public emitRecall(
    recall: { isRecalling: boolean; elapsed: number; duration: number } | null,
    cb?: (r: { isRecalling: boolean; elapsed: number; duration: number } | null) => void
  ): void {
    if (!cb) return;
    const active = recall !== null;
    const elapsedTenths = recall ? Math.round(recall.elapsed * 10) : 0;
    const duration = recall ? recall.duration : 0;
    if (
      this.hasRecall &&
      active === this.lastRecallActive &&
      elapsedTenths === this.lastRecallElapsedTenths &&
      duration === this.lastRecallDuration
    ) {
      return;
    }
    this.hasRecall = true;
    this.lastRecallActive = active;
    this.lastRecallElapsedTenths = elapsedTenths;
    this.lastRecallDuration = duration;
    cb(recall);
  }

  public emitCast(cast: CastHudState | null, cb?: (c: CastHudState | null) => void): void {
    if (!cb) return;
    const slot = cast ? cast.slot : null;
    const elapsedSteps = cast ? Math.round(cast.elapsed * 20) : 0;
    const duration = cast ? cast.duration : 0;
    if (
      this.hasCast &&
      slot === this.lastCastSlot &&
      elapsedSteps === this.lastCastElapsedHundredths &&
      duration === this.lastCastDuration
    ) {
      return;
    }
    this.hasCast = true;
    this.lastCastSlot = slot;
    this.lastCastElapsedHundredths = elapsedSteps;
    this.lastCastDuration = duration;
    cb(cast ? { ...cast } : null);
  }

  public emitLocation(
    info: PlayerLocationInfo,
    x: number,
    z: number,
    nowMs: number,
    cb?: (loc: PlayerLocationInfo & { x: number; z: number }) => void
  ): void {
    if (!cb || nowMs - this.lastLocationEmitAtMs < 100) return;
    const qx = Math.round(x * 10);
    const qz = Math.round(z * 10);
    const qElev = Math.round(info.elevation * 10);
    if (
      this.hasLocation &&
      info.areaName === this.lastAreaName &&
      info.floor === this.lastFloor &&
      info.isOnRamp === this.lastIsOnRamp &&
      qElev === this.lastElevTenths &&
      qx === this.lastLocXTenths &&
      qz === this.lastLocZTenths
    ) {
      return;
    }
    this.hasLocation = true;
    this.lastAreaName = info.areaName;
    this.lastFloor = info.floor;
    this.lastIsOnRamp = info.isOnRamp;
    this.lastElevTenths = qElev;
    this.lastLocXTenths = qx;
    this.lastLocZTenths = qz;
    this.lastLocationEmitAtMs = nowMs;
    cb({ ...info, x, z });
  }

  public emitSpells(spells: ChampionSpellsSnapshot, cb?: (s: ChampionSpellsSnapshot) => void): void {
    if (!cb || spellsSnapshotEqual(this.lastSpells, spells)) return;
    this.lastSpells = spells;
    cb(spells);
  }

  public emitStatusEffects(
    status: EntityStatusEffects | null,
    cb?: (s: EntityStatusEffects | null) => void
  ): void {
    if (!cb) return;
    if (this.lastStatus !== undefined && statusEffectsEqual(this.lastStatus, status)) return;
    this.lastStatus = status;
    cb(status);
  }

  public emitItemHud(hud: LocalItemHudState, cb?: (h: LocalItemHudState) => void): void {
    if (!cb) return;
    const prev = this.lastItemHud;
    if (
      prev &&
      prev.canUndoShop === hud.canUndoShop &&
      prev.isOnFountain === hud.isOnFountain &&
      prev.isDead === hud.isDead &&
      prev.respawnRemainingSec === hud.respawnRemainingSec &&
      prev.pendingItemSlot === hud.pendingItemSlot &&
      prev.pendingSpellSlot === hud.pendingSpellSlot &&
      prev.activeElixir?.itemId === hud.activeElixir?.itemId &&
      quantizeCooldown(prev.activeElixir?.remainingSec) === quantizeCooldown(hud.activeElixir?.remainingSec) &&
      inventoryEqual(prev.inventory, hud.inventory) &&
      statsEqual(prev.stats, hud.stats)
    ) {
      return;
    }
    this.lastItemHud = hud;
    cb(hud);
  }

  public emitInspectedUnit(
    unit: EntitySnapshot | null,
    cb?: (u: EntitySnapshot | null) => void
  ): void {
    if (!cb) return;
    if (!unit) {
      if (this.lastInspectedUnit === null) return;
      this.lastInspectedUnit = null;
      cb(null);
      return;
    }
    const prev = this.lastInspectedUnit;
    if (
      prev &&
      prev.id === unit.id &&
      Boolean(prev.isDead) === Boolean(unit.isDead) &&
      (prev.level ?? 0) === (unit.level ?? 0) &&
      Math.round(prev.health?.current ?? 0) === Math.round(unit.health?.current ?? 0) &&
      Math.round(prev.health?.max ?? 0) === Math.round(unit.health?.max ?? 0) &&
      Math.round(prev.mana?.current ?? 0) === Math.round(unit.mana?.current ?? 0) &&
      Math.round(prev.mana?.max ?? 0) === Math.round(unit.mana?.max ?? 0) &&
      Math.round(prev.shield?.current ?? 0) === Math.round(unit.shield?.current ?? 0) &&
      prev.activeElixir?.itemId === unit.activeElixir?.itemId &&
      quantizeCooldown(prev.activeElixir?.remainingSec) === quantizeCooldown(unit.activeElixir?.remainingSec) &&
      statsEqual(prev.stats ?? null, unit.stats ?? null) &&
      statusEffectsEqual(prev.statusEffects ?? null, unit.statusEffects ?? null) &&
      inventoryEqual(prev.inventory ?? [], unit.inventory ?? [])
    ) {
      return;
    }
    this.lastInspectedUnit = unit;
    cb(unit);
  }

  public emitScoreboard(
    champions: ScoreboardChampionState[],
    cb?: (champions: ScoreboardChampionState[]) => void
  ): void {
    if (!cb) return;
    const prev = this.lastScoreboard;
    if (prev && prev.length === champions.length) {
      let same = true;
      for (let i = 0; i < champions.length; i++) {
        if (!scoreboardChampionEqual(prev[i]!, champions[i]!)) {
          same = false;
          break;
        }
      }
      if (same) return;
    }
    this.lastScoreboard = champions;
    cb(champions);
  }

  public emitObjectives(
    objectives: ObjectiveHudState,
    cb?: (objectives: ObjectiveHudState) => void
  ): void {
    if (!cb) return;
    const prev = this.lastObjectives;
    if (
      prev &&
      prev.relicState === objectives.relicState &&
      Math.ceil(prev.relicRespawnSec) === Math.ceil(objectives.relicRespawnSec) &&
      prev.westWell.team === objectives.westWell.team &&
      prev.westWell.state === objectives.westWell.state &&
      Math.ceil(prev.westWell.lockoutSec) === Math.ceil(objectives.westWell.lockoutSec) &&
      prev.eastWell.team === objectives.eastWell.team &&
      prev.eastWell.state === objectives.eastWell.state &&
      Math.ceil(prev.eastWell.lockoutSec) === Math.ceil(objectives.eastWell.lockoutSec) &&
      prev.bramblehornStatus === objectives.bramblehornStatus &&
      Math.ceil(prev.bramblehornRespawnSec) === Math.ceil(objectives.bramblehornRespawnSec)
    ) {
      return;
    }
    this.lastObjectives = objectives;
    cb(objectives);
  }
}
