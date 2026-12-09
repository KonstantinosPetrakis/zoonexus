import { DamageType, EntityStats } from '../combat/types';
import { EntityInventorySlotSnapshot } from '../items/types';
import { Vector2D } from '../math/vector2d';

export type SpellSlot = 'P' | 'Q' | 'W' | 'E' | 'R' | 'D' | 'F';

export type SummonerSpellId =
  | 'flash'
  | 'ignite'
  | 'smite'
  | 'heal'
  | 'barrier'
  | 'exhaust'
  | 'ghost'
  | 'cleanse';

export type EmoteType = 'joke' | 'taunt' | 'dance' | 'laugh';

export type PlayerCommand =
  | { type: 'move'; target: Vector2D }
  | { type: 'attack'; targetEntityId: number }
  | { type: 'cast'; slot: SpellSlot; targetPos?: Vector2D; targetEntityId?: number }
  | { type: 'use_item'; slotIndex: number; targetPos?: Vector2D; targetEntityId?: number }
  | { type: 'upgrade_spell'; slot: 'Q' | 'W' | 'E' | 'R' }
  | { type: 'stop' }
  | { type: 'recall' }
  | { type: 'emote'; emote: EmoteType };

export interface InputPacket {
  seq: number;
  command: PlayerCommand;
}

export interface SpellSlotSnapshot {
  rank: number;
  cooldownRemaining: number;
  maxCooldown: number;
  manaCost: number;
  canUpgrade: boolean;
  charges?: number;
  maxCharges?: number;
  rechargeRemaining?: number;
  maxRecharge?: number;
}

export interface ChampionSpellsSnapshot {
  spellPoints: number;
  passiveMilestone: number;
  P: SpellSlotSnapshot;
  Q: SpellSlotSnapshot;
  W: SpellSlotSnapshot;
  E: SpellSlotSnapshot;
  R: SpellSlotSnapshot;
  D?: SpellSlotSnapshot;
  F?: SpellSlotSnapshot;
  summonerSpells?: {
    D: SummonerSpellId;
    F: SummonerSpellId;
  };
}

export interface StatusBadgeSnapshot {
  id: string;
  remainingSec?: number;
  stacks?: number;
  valueText?: string;
}

export interface EntityStatusEffects {
  activeBadges?: StatusBadgeSnapshot[];
  slowPercent?: number;
  isInBush?: boolean;
  isRevealedInBush?: boolean;
  isImmolateBurning?: boolean;
  activePotion?: {
    itemId: string;
    remainingSec: number;
    durationSec: number;
  };
}

export function getStatusBadge(
  effects: EntityStatusEffects | null | undefined,
  id: string
): StatusBadgeSnapshot | undefined {
  return effects?.activeBadges?.find((b) => b.id === id);
}

export function hasStatusBadge(
  effects: EntityStatusEffects | null | undefined,
  id: string
): boolean {
  return getStatusBadge(effects, id) !== undefined;
}

export interface EntityShieldSnapshot {
  current: number;
  max: number;
}

export interface EntityDashSnapshot {
  targetPos: Vector2D;
  speed: number;
}

export interface EntitySnapshot {
  id: number;
  position: { x: number; z: number; yVisual: number };
  team?: 'blue' | 'red' | 'neutral';
  health?: { current: number; max: number };
  mana?: { current: number; max: number };
  shield?: EntityShieldSnapshot;
  championId?: string;
  playerId?: string;
  playerName?: string;
  isLocalPlayer?: boolean;
  isPracticeDummy?: boolean;
  targetMove?: Vector2D | null;
  dash?: EntityDashSnapshot;
  lastProcessedSeq?: number;
  entityType?: 'champion' | 'objective' | 'projectile' | 'minion' | 'altar' | 'monster' | 'relic' | 'trap' | 'pickup';
  deployableKind?: 'burrow_trap' | 'harvest_carrot';
  isArmed?: boolean;
  ownerEntityId?: number;
  radius?: number;
  direction?: Vector2D;
  minionType?: 'melee' | 'ranged' | 'siege';
  objectiveId?: string;
  isActive?: boolean;
  isDead?: boolean;
  untargetable?: boolean;
  isFogged?: boolean;
  targetEntityId?: number;
  speed?: number;
  spellId?: string;
  sourceEntityId?: number;
  sourceChampionId?: string;
  isEmpowered?: boolean;
  respawnTimerRemainingMs?: number;

  // Progression & Economy
  level?: number;
  currentXP?: number;
  targetXP?: number;
  gold?: number;

  // Scoreboard Combat Stats (KDA & CS)
  kills?: number;
  deaths?: number;
  assists?: number;
  minionKills?: number;
  monsterKills?: number;

  // Computed Combat Stats & Item Inventory
  stats?: EntityStats;
  inventory?: EntityInventorySlotSnapshot[];
  activeElixir?: {
    itemId: string;
    remainingSec: number;
    durationSec: number;
  };
  canUndoShop?: boolean;
  isOnFountain?: boolean;
  isInCombat?: boolean;
  modelScale?: number;
  hasFullRfcRange?: boolean;

  // Abilities & Status Effects
  spells?: ChampionSpellsSnapshot;
  statusEffects?: EntityStatusEffects;

  // Altar Data
  altarId?: string;
  altarState?: 'LOCKED_PRE_MATCH' | 'UNLOCKED' | 'CAPTURING' | 'LOCKED_POST_CAPTURE';
  altarProgress?: number;
  altarLockoutSec?: number;
  altarCapturingTeam?: 'blue' | 'red' | null;
  altarRadius?: number;
  controllingTeam?: 'blue' | 'red' | 'neutral';

  // Relic Data
  relicId?: string;
  relicState?: 'UNSPAWNED' | 'AVAILABLE' | 'ON_COOLDOWN';
  relicRespawnSec?: number;
  relicRadius?: number;

  // Jungle Data
  monsterType?: string;
  monsterLevel?: number;
  patiencePct?: number;

  // Recall State
  recall?: {
    elapsed: number;
    duration: number;
  };

  // Active Spell Cast Windup State
  cast?: {
    slot: 'Q' | 'W' | 'E' | 'R';
    spellName: string;
    elapsed: number;
    duration: number;
  };
}

export interface MeleeHitEffect {
  attackerId: number;
  targetId: number;
  attackerPos: { x: number; yVisual: number; z: number };
  targetPos: { x: number; yVisual: number; z: number };
  team?: 'blue' | 'red' | 'neutral';
  range?: number;
}

export type SpellVisualEvent =
  | {
      type: 'ground_aoe_start';
      id: number;
      position: { x: number; yVisual: number; z: number };
      radius: number;
      delaySeconds: number;
      team?: 'blue' | 'red' | 'neutral';
      spellId?: string;
    }
  | {
      type: 'ground_aoe_detonate';
      position: { x: number; yVisual: number; z: number };
      radius: number;
      team?: 'blue' | 'red' | 'neutral';
      spellId?: string;
    }
  | {
      type: 'dash_impact';
      position: { x: number; yVisual: number; z: number };
      radius: number;
      team?: 'blue' | 'red' | 'neutral';
      spellId?: string;
    }
  | {
      type: 'charm_applied';
      targetId: number;
      duration: number;
    }
  | {
      type: 'curseclaw_activated';
      entityId: number;
      duration: number;
    }
  | {
      type: 'flash_blink';
      origin: { x: number; yVisual: number; z: number };
      destination: { x: number; yVisual: number; z: number };
    }
  | {
      type: 'ignite_applied';
      targetId: number;
      duration: number;
    }
  | {
      type: 'smite_impact';
      targetId: number;
      position: { x: number; yVisual: number; z: number };
    }
  | {
      type: 'heal_cast';
      casterId: number;
      targetId?: number;
      casterPos: { x: number; yVisual: number; z: number };
      targetPos?: { x: number; yVisual: number; z: number };
    }
  | {
      type: 'barrier_activated';
      entityId: number;
      duration: number;
    }
  | {
      type: 'exhaust_applied';
      targetId: number;
      duration: number;
    }
  | {
      type: 'ghost_activated';
      entityId: number;
      duration: number;
    }
  | {
      type: 'cleanse_activated';
      entityId: number;
      position?: { x: number; yVisual: number; z: number };
    }
  | {
      type: 'item_active_vfx';
      casterId: number;
      behaviorId: string;
      isActive?: boolean;
      position: { x: number; yVisual: number; z: number };
      targetPosition?: { x: number; yVisual: number; z: number };
      radius?: number;
      duration?: number;
      team?: 'blue' | 'red' | 'neutral';
    }
  | {
      type: 'fountain_laser';
      sourceId: number;
      targetId: number;
      sourcePos: { x: number; yVisual: number; z: number };
      targetPos: { x: number; yVisual: number; z: number };
      team?: 'blue' | 'red' | 'neutral';
    }
  | {
      type: 'item_chain_lightning';
      points: { x: number; yVisual: number; z: number }[];
      color?: 'blue' | 'purple' | 'gold';
    }
  | {
      type: 'item_projectile_volley';
      origin: { x: number; yVisual: number; z: number };
      targets: { x: number; yVisual: number; z: number }[];
      style: 'ice_bolt' | 'fire_bolt';
    }
  | {
      type: 'mana_restore_popup';
      entityId: number;
      amount: number;
      position: { x: number; yVisual: number; z: number };
    }
  | {
      type: 'cone_blast';
      id?: number;
      casterId: number;
      origin: { x: number; yVisual: number; z: number };
      direction: Vector2D;
      range: number;
      angleDeg: number;
      duration?: number;
      followCaster?: boolean;
      spellId: string;
      team?: 'blue' | 'red' | 'neutral';
    }
  | {
      type: 'zone_start';
      id: number;
      casterId: number;
      position: { x: number; yVisual: number; z: number };
      radius: number;
      duration: number;
      followCaster?: boolean;
      spellId: string;
      team?: 'blue' | 'red' | 'neutral';
    }
  | {
      type: 'zone_end';
      id: number;
      spellId: string;
    }
  | {
      type: 'tether_update';
      id: number;
      casterId: number;
      targetPos: { x: number; yVisual: number; z: number };
      targetEntityId?: number;
      phase: 'reach' | 'latch' | 'pull' | 'end';
      spellId: string;
      team?: 'blue' | 'red' | 'neutral';
    }
  | {
      type: 'trap_triggered';
      position: { x: number; yVisual: number; z: number };
      targetId: number;
      radius: number;
      spellId: string;
      team?: 'blue' | 'red' | 'neutral';
    }
  | {
      type: 'pickup_collected';
      position: { x: number; yVisual: number; z: number };
      collectorId: number;
      spellId: string;
    }
  | {
      type: 'projectile_explode';
      position: { x: number; yVisual: number; z: number };
      radius: number;
      spellId: string;
      team?: 'blue' | 'red' | 'neutral';
      powerScale?: number;
    }
  | {
      type: 'self_buff_burst';
      entityId: number;
      position: { x: number; yVisual: number; z: number };
      spellId: string;
      team?: 'blue' | 'red' | 'neutral';
    }
  | {
      type: 'projectile_flight';
      id: number;
      startPos: { x: number; yVisual: number; z: number };
      endPos: { x: number; yVisual: number; z: number };
      speed: number;
      spellId?: string;
      sourceEntityId?: number;
      sourceChampionId?: string;
      minionType?: 'melee' | 'ranged' | 'siege';
      monsterType?: string;
      isEmpowered?: boolean;
      team?: 'blue' | 'red' | 'neutral';
    };

export interface VisionRevealZoneSnapshot {
  x: number;
  z: number;
  radius: number;
}

export type EntityAnimationTrigger =
  | 'spawn'
  | 'attack'
  | 'cast_q'
  | 'cast_w'
  | 'cast_e'
  | 'cast_r'
  | 'emote_joke'
  | 'emote_taunt'
  | 'emote_dance'
  | 'emote_laugh'
  | 'aggro'
  | 'turn_in_place'
  | 'attack_shockwave';

export interface EntityAnimationEvent {
  entityId: number;
  trigger: EntityAnimationTrigger;
  targetPos?: Vector2D;
  windupSec?: number;
  durationSec?: number;
}

export interface ChampionScoreboardKda {
  entityId: number;
  playerId?: string;
  championId: string;
  team: 'blue' | 'red';
  kills: number;
  deaths: number;
  assists: number;
}

export interface SnapshotPacket {
  tick: number;
  serverTime: number;
  serverTickMs?: number;
  gameTimeSeconds?: number;
  speedMultiplier?: number;
  entities: EntitySnapshot[];
  scoreboardKda?: ChampionScoreboardKda[];
  meleeHits?: MeleeHitEffect[];
  spellEvents?: SpellVisualEvent[];
  animationEvents?: EntityAnimationEvent[];
  revealZones?: VisionRevealZoneSnapshot[];
}

// -------------------------------------------------------------
// LOBBY & ROOM MANAGEMENT PROTOCOLS
// -------------------------------------------------------------

export type RoomPhase = 'LOBBY' | 'CHAMPION_SELECT' | 'IN_GAME' | 'POST_GAME';

export interface RoomSummary {
  id: string;
  name: string;
  phase: RoomPhase;
  playerCount: number;
  maxPlayers: number;
  canRejoin?: boolean;
  emptyShutdownSeconds?: number;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  team: 'blue' | 'red';
  ready: boolean;
  connected?: boolean;
  hoveredChampionId?: string;
  championId?: string;
  summonerSpells?: {
    D: SummonerSpellId;
    F: SummonerSpellId;
  };
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  team?: 'blue' | 'red';
  text: string;
  timestamp: number;
}

export interface RoomStatePacket {
  roomId?: string;
  roomName?: string;
  phase: RoomPhase;
  players: LobbyPlayer[];
  countdownSeconds?: number;
}

export type ClientMessage =
  | { type: 'hello'; name: string; sessionToken?: string }
  | { type: 'list_rooms' }
  | { type: 'join_room'; roomId: string; name?: string; sessionToken?: string }
  | { type: 'leave_room' }
  | { type: 'return_to_lobby' }
  | { type: 'join'; name: string; roomId?: string; sessionToken?: string }
  | { type: 'switch_team'; team: 'blue' | 'red' }
  | { type: 'toggle_ready'; ready: boolean }
  | { type: 'hover_champion'; championId: string }
  | { type: 'select_champion'; championId: string }
  | { type: 'select_summoner_spells'; slotD: SummonerSpellId; slotF: SummonerSpellId }
  | { type: 'chat'; text: string }
  | { type: 'input'; input: InputPacket }
  | { type: 'shop_buy'; itemId: string }
  | { type: 'shop_sell'; slotIndex: number }
  | { type: 'shop_undo' }
  | { type: 'shop_swap_slots'; fromSlot: number; toSlot: number }
  | { type: 'ping'; clientTime: number };

export interface RewardPopupPacket {
  entityId: number;
  gold?: number;
  xp?: number;
  position: { x: number; yVisual?: number; z: number };
}

export interface DamagePopupPacket {
  targetId: number;
  sourceId?: number;
  amount: number;
  damageType: DamageType;
  isCritical?: boolean;
  position: { x: number; yVisual?: number; z: number };
}

export interface MatchEndedPacket {
  winningTeam: 'blue' | 'red';
  destroyedNexusTeam: 'blue' | 'red';
  nexusPosition: { x: number; yVisual: number; z: number };
  gameTimeSeconds: number;
}

export type ServerMessage =
  | { type: 'session_welcome'; sessionToken: string; playerName: string; rooms: RoomSummary[] }
  | { type: 'room_list'; rooms: RoomSummary[] }
  | { type: 'room_joined'; roomId: string; playerId: string }
  | { type: 'room_left' }
  | { type: 'room_error'; reason: string }
  | { type: 'room_state'; state: RoomStatePacket }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'game_init'; localPlayerId: string; team: 'blue' | 'red'; championId: string; entityId?: number }
  | { type: 'snapshot'; snapshot: SnapshotPacket }
  | { type: 'reward_popup'; popup: RewardPopupPacket }
  | { type: 'damage_popup'; popup: DamagePopupPacket }
  | { type: 'match_ended'; payload: MatchEndedPacket }
  | { type: 'shop_error'; reason: string }
  | { type: 'pong'; clientTime: number; serverTickMs: number; tickRateHz: number };
