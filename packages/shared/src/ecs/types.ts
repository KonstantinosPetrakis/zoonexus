import { World } from 'miniplex';
import { Vector2D } from '../math/vector2d';
import { DamageType, EntityStats, Lane, ObjectiveType } from '../combat/types';
import { MonsterTypeId } from '../jungle/types';
import { SummonerSpellId } from '../protocol/types';
import { ItemInventoryComponent } from '../items/types';

export interface SpellSlotState {
  rank: number;
  cooldownRemaining: number;
  maxCooldown: number;
  charges?: number;
  maxCharges?: number;
  rechargeRemaining?: number;
  maxRecharge?: number;
}

export interface ChampionSpellsComponent {
  spellPoints: number;
  passiveMilestone: number;
  slots: Record<'P' | 'Q' | 'W' | 'E' | 'R' | 'D' | 'F', SpellSlotState>;
  summonerSpells?: {
    D: SummonerSpellId;
    F: SummonerSpellId;
  };
}

export interface EntityShieldComponent {
  current: number;
  max: number;
  expiresAt: number;
  duration: number;
  remainingDuration?: number;
}

export interface EntityActiveBuff {
  id: string;
  expiresAt: number;
  duration?: number;
  remainingDuration?: number;
  value?: number;
  bonusAttackRange?: number;
  percentMaxHp?: number;
  apRatio?: number;
  decay?: boolean;
  damageReductionFactor?: number;
  reducedByChampionDamage?: boolean;
  stacks?: number;
  bonusAttackSpeedPercent?: number;
  bonusArmor?: number;
  bonusMr?: number;
}

export interface EntityActiveDebuff {
  id: string;
  expiresAt: number;
  duration: number;
  remainingDuration?: number;
  value: number; // e.g. 0.15 for 15% MR shred
  tickTimer?: number;
  sourceEntityId?: number;
  stacks?: number;
  maxStacks?: number;
  damagePerSec?: number;
  damageType?: DamageType;
  sourceChampionId?: string;
  isIgnatiusDoT?: boolean;
  attackSpeedSlowPercent?: number;
}

export interface DelayedAoEComponent {
  sourceId: number;
  position: Vector2D;
  radius: number;
  delayRemaining: number;
  totalDelay: number;
  damage: number;
  apRatio: number;
  team: 'blue' | 'red' | 'neutral';
  spellId: string;
  damageType?: 'magic' | 'physical' | 'true';
  canHitStructures?: boolean;
}

export interface ActiveCastComponent {
  slot: 'Q' | 'W' | 'E' | 'R';
  spellName: string;
  elapsed: number;
  duration: number;
  targetPos?: Vector2D;
  targetEntityId?: number;
}

export interface DashComponent {
  targetPos: Vector2D;
  speed: number;
  impactRadius: number;
  damage: number;
  apRatio: number;
  slowPercent: number;
  slowDuration: number;
  isUnstoppable: boolean;
  spellId: string;
  canHitStructures?: boolean;
}

export interface CrowdControlComponent {
  type: 'charm' | 'stun' | 'root' | 'silence' | 'slow';
  duration: number;
  remainingDuration?: number;
  expiresAt: number;
  sourceEntityId?: number;
  slowPercent?: number;
  decay?: boolean;
}

export interface ChampionCombatStats {
  kills: number;
  deaths: number;
  assists: number;
  minionKills: number;
  monsterKills: number;
}

export interface GameEntity {
  id: number;

  // Spatial & Movement
  position?: { x: number; z: number; yVisual: number };
  velocity?: { vx: number; vz: number };
  facingDir?: Vector2D;
  pathNav?: {
    waypoints: Vector2D[];
    speed: number;
  };

  // Vitals & Stats
  health?: { current: number; max: number };
  mana?: { current: number; max: number };
  shield?: EntityShieldComponent;
  stats?: EntityStats;
  effectiveStats?: EntityStats;
  isGhosted?: boolean;
  speed?: number;

  // Passives
  passives?: string[];

  // Progression & Economy
  progression?: {
    level: number;
    currentXP: number;
    targetXP: number;
    totalXP: number;
  };
  wallet?: {
    currentGold: number;
    totalGoldEarned: number;
    passiveGoldDebt: number;
  };
  combatStats?: ChampionCombatStats;

  // Identity & Tagging
  team?: 'blue' | 'red' | 'neutral';
  champion?: {
    championId: string;
    isLocalPlayer?: boolean;
    archetypeId?: string;
    isPracticeDummy?: boolean;
  };
  practiceDummy?: {
    spawnTeam: 'blue' | 'red';
    lastDamagedSimSec: number;
    dirtyCombat?: boolean;
  };
  minion?: {
    type: 'melee' | 'ranged' | 'siege';
    lane: Lane;
    pathIndex: number;
    isLeashing?: boolean;
    isPrimalHarvest?: boolean;
  };
  monster?: {
    campId: string;
    monsterType: MonsterTypeId;
    monsterLevel: number;
    baseGoldPayout: number;
    baseXpPayout: number;
    isEpicBoss: boolean;
    spawnPosition: { x: number; z: number };
    leashRadius: number;
    patience: number;
    maxPatience: number;
    isResetting: boolean;
    provokedByEntityId?: number;
    lastInCombatTime?: number;
    hasTriggeredAggro?: boolean;
    shockwaveCooldownRemaining?: number;
    shockwaveWindupRemaining?: number;
  };
  altarState?: {
    id: string;
    state: 'LOCKED_PRE_MATCH' | 'UNLOCKED' | 'CAPTURING' | 'LOCKED_POST_CAPTURE';
    controllingTeam: 'blue' | 'red' | 'neutral';
    capturingTeam: 'blue' | 'red' | null;
    captureProgress: number;
    lockoutRemainingSec: number;
    radius: number;
  };
  relicState?: {
    id: string;
    state: 'UNSPAWNED' | 'AVAILABLE' | 'ON_COOLDOWN';
    respawnRemainingSec: number;
    pickupRadius: number;
  };

  // Spell-spawned entities & projectiles
  projectile?: {
    sourceId?: number;
    targetId?: number;
    targetPos?: Vector2D;
    speed: number;
    damage: number;
    damageType?: 'magic' | 'physical' | 'true';
    spellId?: string;
    acceleration?: number;
    maxSpeed?: number;
    isAutoAttack?: boolean;
    isCritical?: boolean;
    isSingleTarget?: boolean;
    spellKey?: string;
    startX?: number;
    startZ?: number;
    isLinear?: boolean;
    direction?: Vector2D;
    maxDistance?: number;
    distanceTraveled?: number;
    hitRadius?: number;
    championsOnly?: boolean;
    stopOnFirstTarget?: boolean;
    phase?: 'reach' | 'latch' | 'retract';
    latchRemainingSec?: number;
    hitEntityIds?: number[];
    isGlobal?: boolean;
    hasBeenSnapshotted?: boolean;
    sourceSlot?: 'Q' | 'W' | 'E' | 'R';
    metadata?: {
      minDamage?: number;
      maxDistanceScale?: number;
      maxScaleDistanceMeters?: number;
      bonusAdRatio?: number;
      explosionRadiusMeters?: number;
      innerRadiusMeters?: number;
      outerSplashMultiplier?: number;
      missingHpPercent?: number;
      slowPercent?: number;
      slowDurationSec?: number;
      pullStopDistanceMeters?: number;
      pullSpeedMps?: number;
    };
    energizedProc?: {
      magicDamage: number;
      isShiv: boolean;
      isStormrazor: boolean;
      isRfc: boolean;
    };
  };

  groundAoE?: {
    radius: number;
    durationMs: number;
    createdAt: number;
    spellId: string;
  };

  pullState?: {
    sourceEntityId: number;
    targetPos: Vector2D;
    speed: number;
    spellId: string;
    slowPercent?: number;
    slowDuration?: number;
  };

  channelState?: {
    slot: 'Q' | 'W' | 'E' | 'R';
    spellId: string;
    spellName: string;
    elapsed: number;
    duration: number;
    interruptibleOnMove: boolean;
    zoneEntityId?: number;
  };

  persistentZoneState?: {
    sourceId: number;
    team: 'blue' | 'red' | 'neutral';
    spellId: string;
    radius: number;
    remainingDuration: number;
    totalDuration: number;
    followSource: boolean;
    tickInterval: number;
    tickTimer: number;
    shieldedAllyIds: number[];
    shieldAmount?: number;
    shieldDuration?: number;
    bonusArmor?: number;
    bonusMr?: number;
    damagePerSec?: number;
    pullSpeedMps?: number;
    slowPercent?: number;
    attackSpeedSlowPercent?: number;
    appliesPassiveDoT?: boolean;
    shape?: 'circle' | 'cone';
    direction?: Vector2D;
    coneAngleDeg?: number;
    stackIntervalSec?: number;
    stackTimersByTargetId?: Record<number, number>;
    burnDurationSec?: number;
    burnMaxStacks?: number;
    burnDpsPerStack?: number;
  };

  deployableState?: {
    kind: 'burrow_trap' | 'harvest_carrot';
    ownerId: number;
    team: 'blue' | 'red' | 'neutral';
    spellId: string;
    radius: number;
    remainingLifetime: number;
    armRemaining: number;
    isArmed: boolean;
    createdAtSimSec: number;
    rank: number;
    payloadDamage?: number;
    rootDuration?: number;
    revealDuration?: number;
  };

  delayedAoEState?: DelayedAoEComponent;
  activeCastState?: ActiveCastComponent;
  dashState?: DashComponent;
  championSpells?: ChampionSpellsComponent;

  // Combat & Auto-Attacks
  combatTarget?: {
    targetEntityId: number;
  };

  autoAttack?: {
    attackRange: number;
    attackDamage: number;
    cooldownRemaining: number;
    attackSpeed: number;
    projectileSpeed: number;
    projectileAcceleration?: number;
    windupDuration?: number;
    windupRemaining?: number;
  };

  // Objectives & Structure State
  objectiveState?: {
    id: string;
    type: ObjectiveType;
    team: 'blue' | 'red';
    lane?: Lane;
    isActive: boolean;
    destroyed: boolean;
    untargetable?: boolean;
    respawnRemainingMs?: number;
  };

  // Death & Respawn
  deathState?: {
    isDead: boolean;
    respawnAt: number;
    respawnRemainingSec?: number;
    corpseDespawnRemainingSec?: number;
  };

  // Status Effects
  buffs?: EntityActiveBuff[];
  activeDebuffs?: EntityActiveDebuff[];
  crowdControl?: CrowdControlComponent;

  // Recall Channel
  recallState?: {
    elapsed: number;
    duration: number;
  };

  // Temporary Fog/Brush Reveal Timers (simulation seconds)
  revealState?: {
    blueUntilSimSec: number;
    redUntilSimSec: number;
  };

  // Item Inventory & Item-Granted Protective States
  itemInventory?: ItemInventoryComponent;
  itemShield?: {
    magic?: EntityShieldComponent;
    generic?: EntityShieldComponent;
  };
  stasisUntilSimSec?: number;
  spellShield?: {
    sourceItemId: string;
    expiresAtSimSec: number;
  };
  bleedDamagePool?: {
    remainingDamage: number;
    expiresAtSimSec: number;
  };
  lastAttackerEntityId?: number;
}

export type GameWorld = World<GameEntity>;

export function createGameWorld(): GameWorld {
  return new World<GameEntity>();
}
