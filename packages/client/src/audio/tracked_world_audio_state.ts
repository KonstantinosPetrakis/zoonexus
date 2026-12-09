import { EntityInventorySlotSnapshot, EntitySnapshot } from '@zoonexus/shared';

export interface TrackedProjectile {
  id: number;
  x: number;
  z: number;
  spellId?: string;
  sourceEntityId?: number;
  sourceChampionId?: string;
  minionType?: 'melee' | 'ranged' | 'siege';
  monsterType?: string;
  team?: 'blue' | 'red' | 'neutral';
  sourceWasTurret: boolean;
}

export function buildTrackedProjectile(
  snap: EntitySnapshot,
  entityMap: ReadonlyMap<number, EntitySnapshot>
): TrackedProjectile {
  const src = snap.sourceEntityId !== undefined ? entityMap.get(snap.sourceEntityId) : undefined;
  return {
    id: snap.id,
    x: snap.position.x,
    z: snap.position.z,
    spellId: snap.spellId,
    sourceEntityId: snap.sourceEntityId,
    sourceChampionId: snap.sourceChampionId,
    minionType: snap.minionType,
    monsterType: snap.monsterType,
    team: snap.team,
    sourceWasTurret: src?.entityType === 'objective',
  };
}

const EMPTY_BADGES: ReadonlySet<string> = new Set();
const EMPTY_INVENTORY: ReadonlyMap<number, { itemId: string; charges?: number; stacks?: number }> = new Map();
const EMPTY_SPELL_RANKS: Readonly<Record<'Q' | 'W' | 'E' | 'R', number>> = { Q: 0, W: 0, E: 0, R: 0 };

export interface TrackedEntity {
  id: number;
  entityType: EntitySnapshot['entityType'];
  championId?: string;
  minionType?: 'melee' | 'ranged' | 'siege';
  monsterType?: string;
  objectiveId?: string;
  deployableKind?: 'burrow_trap' | 'harvest_carrot';
  ownerEntityId?: number;
  team?: 'blue' | 'red' | 'neutral';
  x: number;
  z: number;
  isDead: boolean;
  isFogged: boolean;
  healthCurrent?: number;
  healthMax?: number;
  shieldCurrent: number;
  patiencePct?: number;
  targetEntityId?: number;
  level?: number;
  spellRanks: Readonly<Record<'Q' | 'W' | 'E' | 'R', number>>;
  isArmed: boolean;
  isInBush: boolean;
  isRecalling: boolean;
  recallElapsed: number;
  recallDuration: number;
  castSlot?: 'Q' | 'W' | 'E' | 'R';
  castElapsed: number;
  castDuration: number;
  activePotionId?: string;
  activeElixirId?: string;
  isOnFountain: boolean;
  isImmolateBurning: boolean;
  badges: ReadonlySet<string>;
  altarState?: EntitySnapshot['altarState'];
  altarCapturingTeam?: EntitySnapshot['altarCapturingTeam'];
  altarProgress: number;
  controllingTeam?: EntitySnapshot['controllingTeam'];
  relicState?: EntitySnapshot['relicState'];
  inventoryBySlot: ReadonlyMap<number, { itemId: string; charges?: number; stacks?: number }>;
}

export function buildTrackedEntity(snap: EntitySnapshot): TrackedEntity {
  let badges: ReadonlySet<string> = EMPTY_BADGES;
  const activeBadges = snap.statusEffects?.activeBadges;
  if (activeBadges && activeBadges.length > 0) {
    const set = new Set<string>();
    for (let i = 0; i < activeBadges.length; i++) {
      set.add(activeBadges[i]!.id);
    }
    badges = set;
  }
  let inventoryBySlot: ReadonlyMap<number, { itemId: string; charges?: number; stacks?: number }> = EMPTY_INVENTORY;
  const inv = snap.inventory as readonly EntityInventorySlotSnapshot[] | undefined;
  if (inv && inv.length > 0) {
    const map = new Map<number, { itemId: string; charges?: number; stacks?: number }>();
    for (let i = 0; i < inv.length; i++) {
      const slot = inv[i]!;
      map.set(slot.slotIndex, {
        itemId: slot.itemId,
        charges: slot.charges,
        stacks: slot.stacks,
      });
    }
    inventoryBySlot = map;
  }

  return {
    id: snap.id,
    entityType: snap.entityType,
    championId: snap.championId,
    minionType: snap.minionType,
    monsterType: snap.monsterType,
    objectiveId: snap.objectiveId,
    deployableKind: snap.deployableKind,
    ownerEntityId: snap.ownerEntityId,
    team: snap.team,
    x: snap.position.x,
    z: snap.position.z,
    isDead: Boolean(snap.isDead),
    isFogged: Boolean(snap.isFogged),
    healthCurrent: snap.health?.current,
    healthMax: snap.health?.max,
    shieldCurrent: snap.shield?.current ?? 0,
    patiencePct: snap.patiencePct,
    targetEntityId: snap.targetEntityId,
    level: snap.level,
    spellRanks: snap.spells
      ? {
          Q: snap.spells.Q.rank,
          W: snap.spells.W.rank,
          E: snap.spells.E.rank,
          R: snap.spells.R.rank,
        }
      : EMPTY_SPELL_RANKS,
    isArmed: Boolean(snap.isArmed),
    isInBush: Boolean(snap.statusEffects?.isInBush),
    isRecalling: Boolean(snap.recall),
    recallElapsed: snap.recall?.elapsed ?? 0,
    recallDuration: snap.recall?.duration ?? 0,
    castSlot: snap.cast?.slot,
    castElapsed: snap.cast?.elapsed ?? 0,
    castDuration: snap.cast?.duration ?? 0,
    activePotionId: snap.statusEffects?.activePotion?.itemId,
    activeElixirId: snap.activeElixir?.itemId,
    isOnFountain: Boolean(snap.isOnFountain),
    isImmolateBurning: Boolean(snap.statusEffects?.isImmolateBurning),
    badges,
    altarState: snap.altarState,
    altarCapturingTeam: snap.altarCapturingTeam,
    altarProgress: snap.altarProgress ?? 0,
    controllingTeam: snap.controllingTeam,
    relicState: snap.relicState,
    inventoryBySlot,
  };
}
