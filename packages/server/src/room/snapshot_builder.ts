import {
  getSpellRankValue,
  ITEM_MECHANICS_BY_ID,
  PASSIVE_STATUS_REGISTRY,
  resolveChampion,
} from '@zoonexus/content';
import { getChampionKit } from '../spells/kits/registry';
import {
  ChampionSpellsSnapshot,
  checkCanUpgradeSpell,
  EntityActiveBuff,
  EntityInventorySlotSnapshot,
  EntitySnapshot,
  EntityStatusEffects,
  GameEntity,
  GameWorld,
  InventorySlot,
  isEntityDead,
  isPointOnAlliedFountain,
  ItemPassiveBehaviorId,
  MapDefinition,
  metersToMoba,
  mobaToMeters,
  resolveEffectiveMechanics,
  StatusBadgeSnapshot,
  Vector2D,
} from '@zoonexus/shared';

export interface PlayerSnapshotBinding {
  id?: string;
  lobbyData?: {
    id: string;
    name: string;
  };
  entityId?: number;
  targetMove?: Vector2D | null;
  targetEntityId?: number | null;
  lastProcessedSeq?: number;
}

export function getTeamSpawnPosition(
  team: 'blue' | 'red',
  map: MapDefinition
): { x: number; z: number; yVisual: number } {
  const mapSpawn = map.spawns.find((s) => s.team === team);
  if (mapSpawn) {
    return { x: mapSpawn.position.x, z: mapSpawn.position.z, yVisual: mapSpawn.height };
  }
  return team === 'blue' ? { x: -175.7, z: 0, yVisual: 6 } : { x: 175.7, z: 0, yVisual: 6 };
}

function buildChampionSpellsSnapshot(e: GameEntity): ChampionSpellsSnapshot | undefined {
  if (!e.championSpells) return undefined;
  const champDef = resolveChampion(e.champion?.championId);
  const lvl = e.progression?.level ?? 1;
  const pts = e.championSpells.spellPoints;

  const roundCd = (cd: number): number => Math.round(cd * 10) / 10;
  const buildActiveSlot = (slotKey: 'Q' | 'W' | 'E' | 'R') => {
    const slot = e.championSpells!.slots[slotKey];
    return {
      rank: slot.rank,
      cooldownRemaining: roundCd(slot.cooldownRemaining),
      maxCooldown: slot.maxCooldown,
      manaCost: getSpellRankValue(champDef.spells[slotKey].manaCost, slot.rank),
      canUpgrade: checkCanUpgradeSpell(slotKey, slot.rank, lvl, pts),
      ...(slot.maxCharges !== undefined
        ? {
            charges: slot.charges ?? 0,
            maxCharges: slot.maxCharges,
            rechargeRemaining:
              slot.rechargeRemaining !== undefined ? roundCd(slot.rechargeRemaining) : 0,
            maxRecharge: slot.maxRecharge,
          }
        : {}),
    };
  };

  return {
    spellPoints: pts,
    passiveMilestone: e.championSpells.passiveMilestone,
    P: {
      rank: e.championSpells.slots.P.rank,
      cooldownRemaining: roundCd(e.championSpells.slots.P.cooldownRemaining),
      maxCooldown: e.championSpells.slots.P.maxCooldown,
      manaCost: 0,
      canUpgrade: false,
    },
    Q: buildActiveSlot('Q'),
    W: buildActiveSlot('W'),
    E: buildActiveSlot('E'),
    R: buildActiveSlot('R'),
    D: e.championSpells.slots.D
      ? {
          rank: e.championSpells.slots.D.rank,
          cooldownRemaining: roundCd(e.championSpells.slots.D.cooldownRemaining),
          maxCooldown: e.championSpells.slots.D.maxCooldown,
          manaCost: 0,
          canUpgrade: false,
        }
      : undefined,
    F: e.championSpells.slots.F
      ? {
          rank: e.championSpells.slots.F.rank,
          cooldownRemaining: roundCd(e.championSpells.slots.F.cooldownRemaining),
          maxCooldown: e.championSpells.slots.F.maxCooldown,
          manaCost: 0,
          canUpgrade: false,
        }
      : undefined,
    summonerSpells: e.championSpells.summonerSpells,
  };
}

interface HeldAltarsFlags {
  west: boolean;
  east: boolean;
}

const SERVER_EFFECT_BADGE_ALIASES: Readonly<Record<string, string>> = {
  ignite: 'ignited',
  exhaust: 'exhausted',
  item_awakened_dragon: 'awakened_dragon',
  liandrys_burn: 'burning',
  corrupting_burn: 'burning',
  challenging_smite_burn: 'burning',
};

function roundTenth(value: number): number {
  return Math.round(Math.max(0, value) * 10) / 10;
}

function resolveEffectRemainingSec(
  effect: { remainingDuration?: number; expiresAt?: number },
  nowMs: number
): number | undefined {
  if (effect.remainingDuration !== undefined) return effect.remainingDuration;
  if (effect.expiresAt !== undefined) return (effect.expiresAt - nowMs) / 1000;
  return undefined;
}

function buildStatusEffectsSnapshot(
  e: GameEntity,
  gameTimeSeconds: number,
  nowMs: number,
  heldAltars?: HeldAltarsFlags
): EntityStatusEffects | undefined {
  if (isEntityDead(e)) return undefined;

  const activeBadges: StatusBadgeSnapshot[] = [];
  const seenBadgeIds = new Set<string>();
  const pushBadge = (badge: StatusBadgeSnapshot): void => {
    if (seenBadgeIds.has(badge.id)) return;
    seenBadgeIds.add(badge.id);
    activeBadges.push(badge);
  };

  if (e.champion && heldAltars?.west) pushBadge({ id: 'west_altar' });
  if (e.champion && heldAltars?.east) pushBadge({ id: 'east_altar' });
  if (e.champion && heldAltars?.west && heldAltars?.east) pushBadge({ id: 'altar_ascendancy' });
  if (e.minion?.isPrimalHarvest) {
    pushBadge({ id: `primal_harvest_minion_${e.minion.type}` });
  }

  if (e.crowdControl?.type === 'charm') {
    pushBadge({ id: 'charmed' });
  } else if (e.crowdControl?.type === 'root') {
    pushBadge({
      id: 'rooted',
      remainingSec: roundTenth(e.crowdControl.remainingDuration ?? 0),
    });
  } else if (e.crowdControl?.type === 'stun') {
    pushBadge({
      id: 'stunned',
      remainingSec: roundTenth(e.crowdControl.remainingDuration ?? 0),
    });
  } else if (e.crowdControl?.type === 'slow') {
    const pct = e.crowdControl.slowPercent;
    pushBadge({
      id: 'slowed',
      valueText: pct ? `-${Math.round(pct * 100)}%` : undefined,
    });
  }

  if (e.stasisUntilSimSec !== undefined && gameTimeSeconds < e.stasisUntilSimSec) {
    pushBadge({ id: 'stasis', remainingSec: roundTenth(e.stasisUntilSimSec - gameTimeSeconds) });
  }
  if (e.spellShield && gameTimeSeconds < e.spellShield.expiresAtSimSec) {
    pushBadge({ id: 'spell_shield' });
  }
  if (
    e.itemInventory?.spellbladeReadyUntilSimSec &&
    gameTimeSeconds <= e.itemInventory.spellbladeReadyUntilSimSec
  ) {
    pushBadge({ id: 'spellblade' });
  }

  const hasImmolateAura = Boolean(
    e.itemInventory?.slots.some((s) => {
      if (!s) return false;
      const spec = resolveEffectiveMechanics(s.itemId, ITEM_MECHANICS_BY_ID);
      return Boolean(spec?.passiveBehaviors?.includes('immolate_aura'));
    })
  );
  if (hasImmolateAura) pushBadge({ id: 'immolate' });
  const isImmolateBurning =
    hasImmolateAura &&
    e.itemInventory?.immolateBurningUntilSimSec !== undefined &&
    gameTimeSeconds < e.itemInventory.immolateBurningUntilSimSec;
  if (e.isGhosted) pushBadge({ id: 'ghosted' });
  if (
    e.bleedDamagePool &&
    e.bleedDamagePool.remainingDamage > 0 &&
    gameTimeSeconds < e.bleedDamagePool.expiresAtSimSec
  ) {
    pushBadge({ id: 'burning' });
  }

  const tenacity = e.buffs?.find((b) => b.id === 'cleanse_tenacity')?.value ?? e.stats?.tenacity;
  if (tenacity && tenacity > 0) {
    pushBadge({ id: 'tenacity', valueText: `+${Math.round(tenacity * 100)}%` });
  }

  for (const buff of e.buffs ?? []) {
    const rem = resolveEffectRemainingSec(buff, nowMs);
    if (rem !== undefined && rem <= 0) continue;
    const badgeId = SERVER_EFFECT_BADGE_ALIASES[buff.id] ?? buff.id;
    if (!(badgeId in PASSIVE_STATUS_REGISTRY)) continue;
    pushBadge({
      id: badgeId,
      remainingSec: rem !== undefined ? roundTenth(rem) : undefined,
      stacks: buff.stacks !== undefined && buff.stacks > 0 ? buff.stacks : undefined,
    });
  }

  for (const debuff of e.activeDebuffs ?? []) {
    const rem = resolveEffectRemainingSec(debuff, nowMs);
    if (rem !== undefined && rem <= 0) continue;
    const badgeId = SERVER_EFFECT_BADGE_ALIASES[debuff.id] ?? debuff.id;
    if (!(badgeId in PASSIVE_STATUS_REGISTRY)) continue;
    if (badgeId === 'bramblehorn_shred') {
      const stacks = Math.round(debuff.value);
      if (stacks > 0) pushBadge({ id: badgeId, stacks });
      continue;
    }
    pushBadge({
      id: badgeId,
      remainingSec: rem !== undefined ? roundTenth(rem) : undefined,
      stacks: debuff.stacks !== undefined && debuff.stacks > 1 ? debuff.stacks : undefined,
    });
  }

  const potionBuff = e.buffs?.find(
    (b) =>
      (b.id === 'item_pot_health' || b.id === 'item_pot_refillable' || b.id === 'item_pot_corrupting') &&
      (b.remainingDuration === undefined || b.remainingDuration > 0)
  );
  const activePotion = potionBuff
    ? {
        itemId:
          potionBuff.id === 'item_pot_corrupting'
            ? '2033'
            : potionBuff.id === 'item_pot_refillable'
              ? '2031'
              : '2003',
        remainingSec: roundTenth(potionBuff.remainingDuration ?? (potionBuff.expiresAt - nowMs) / 1000),
        durationSec: potionBuff.duration ?? (potionBuff.id === 'item_pot_health' ? 15 : 12),
      }
    : undefined;

  const slowPercent = e.crowdControl?.type === 'slow' ? e.crowdControl.slowPercent : undefined;
  if (activeBadges.length === 0 && !activePotion && slowPercent === undefined) {
    return undefined;
  }

  return {
    activeBadges: activeBadges.length > 0 ? activeBadges : undefined,
    slowPercent,
    isImmolateBurning: isImmolateBurning ? true : undefined,
    activePotion,
  };
}

function isProjectileSourceEmpowered(source: GameEntity | undefined, gameTimeSeconds: number): boolean {
  if (!source) return false;
  const hasCurseclaw = Boolean(
    source.buffs?.some(
      (b: EntityActiveBuff) =>
        b.id === 'curseclaw' && (b.remainingDuration === undefined || b.remainingDuration > 0)
    )
  );
  if (hasCurseclaw) return true;
  if (getChampionKit(source.champion?.championId)?.isAutoAttackEmpowered?.(source)) {
    return true;
  }
  const inv = source.itemInventory;
  return Boolean(inv?.spellbladeReadyUntilSimSec && gameTimeSeconds <= inv.spellbladeReadyUntilSimSec);
}

export function buildEntitySnapshots(
  world: GameWorld,
  players: Iterable<PlayerSnapshotBinding>,
  map: MapDefinition | null,
  gameTimeSeconds: number,
  nowMs: number
): EntitySnapshot[] {
  const entityToPlayer = new Map<number, PlayerSnapshotBinding>();
  for (const p of players) {
    if (p.entityId !== undefined) {
      entityToPlayer.set(p.entityId, p);
    }
  }

  const entityById = new Map<number, GameEntity>();
  const heldAltarsByTeam: Record<'blue' | 'red', HeldAltarsFlags> = {
    blue: { west: false, east: false },
    red: { west: false, east: false },
  };
  for (const entity of world.entities) {
    entityById.set(entity.id, entity);
    if (entity.altarState) {
      const teamFlags =
        entity.altarState.controllingTeam === 'blue'
          ? heldAltarsByTeam.blue
          : entity.altarState.controllingTeam === 'red'
            ? heldAltarsByTeam.red
            : undefined;
      if (teamFlags) {
        if (entity.altarState.id === 'altar_west') teamFlags.west = true;
        else if (entity.altarState.id === 'altar_east') teamFlags.east = true;
      }
    }
  }

  const snapshots: EntitySnapshot[] = [];

  for (const e of world.entities) {
    if (!e.position || e.delayedAoEState) continue;
    const player = entityToPlayer.get(e.id);

    let entityType: EntitySnapshot['entityType'];
    if (e.objectiveState) entityType = 'objective';
    else if (e.projectile) entityType = 'projectile';
    else if (e.minion) entityType = 'minion';
    else if (e.altarState) entityType = 'altar';
    else if (e.relicState) entityType = 'relic';
    else if (e.monster) entityType = 'monster';
    else if (e.deployableState) entityType = e.deployableState.kind === 'burrow_trap' ? 'trap' : 'pickup';
    else if (e.champion) entityType = 'champion';
    else continue;

    const spellsSnapshot = buildChampionSpellsSnapshot(e);
    const heldAltars =
      e.team === 'blue' ? heldAltarsByTeam.blue : e.team === 'red' ? heldAltarsByTeam.red : undefined;
    const statusEffects = buildStatusEffectsSnapshot(e, gameTimeSeconds, nowMs, heldAltars);

    const totalShieldCurrent =
      (e.shield?.current ?? 0) +
      (e.itemShield?.generic?.current ?? 0) +
      (e.itemShield?.magic?.current ?? 0) +
      (e.itemInventory?.overhealShield ?? 0);
    const totalShieldMax = Math.max(
      totalShieldCurrent,
      (e.shield?.max ?? 0) +
        (e.itemShield?.generic?.max ?? 0) +
        (e.itemShield?.magic?.max ?? 0) +
        (e.itemInventory?.overhealShield ?? 0)
    );

    const inv = e.itemInventory;
    let inventorySnapshot: EntityInventorySlotSnapshot[] | undefined;
    if (inv) {
      inventorySnapshot = [];
      for (let slotIndex = 0; slotIndex < inv.slots.length; slotIndex++) {
        const slot = inv.slots[slotIndex];
        if (!slot) continue;
        const spec = resolveEffectiveMechanics(slot.itemId, ITEM_MECHANICS_BY_ID);
        const behaviors: readonly ItemPassiveBehaviorId[] = spec?.passiveBehaviors ?? [];
        const maxCd = slot.maxCooldown || spec?.active?.cooldownSeconds || 0;

        let passiveCdRem = 0;
        let passiveMaxCd = 0;
        let isBuffReady = false;

        if (behaviors.includes('warmogs_heart')) {
          passiveMaxCd = 6;
          if (inv.lastDamagedTimeSimSec >= 0 && gameTimeSeconds - inv.lastDamagedTimeSimSec < 6) {
            passiveCdRem = Math.max(0, 6 - (gameTimeSeconds - inv.lastDamagedTimeSimSec));
          }
        } else if (behaviors.some((b: ItemPassiveBehaviorId) => b.startsWith('spellblade_'))) {
          passiveMaxCd = 1.5;
          if (inv.spellbladeCooldownUntilSimSec && inv.spellbladeCooldownUntilSimSec > gameTimeSeconds) {
            passiveCdRem = inv.spellbladeCooldownUntilSimSec - gameTimeSeconds;
          }
          isBuffReady = Boolean(
            inv.spellbladeReadyUntilSimSec && gameTimeSeconds <= inv.spellbladeReadyUntilSimSec
          );
        } else if (behaviors.includes('hextech_revolver_bolt')) {
          passiveMaxCd = 40;
          passiveCdRem = inv.passiveCooldowns?.['hextech_revolver'] ?? 0;
        } else if (behaviors.includes('banshees_spell_shield')) {
          passiveMaxCd = 40;
          passiveCdRem = inv.passiveCooldowns?.['banshees_spell_shield'] ?? 0;
          isBuffReady = Boolean(
            e.spellShield?.sourceItemId === '3102' && gameTimeSeconds < e.spellShield.expiresAtSimSec
          );
        } else if (behaviors.includes('shojin_awakened_dragon')) {
          passiveMaxCd = 30;
          passiveCdRem = inv.passiveCooldowns?.['shojin_awakened_dragon'] ?? 0;
          isBuffReady = Boolean(
            e.buffs?.some(
              (b: EntityActiveBuff) =>
                (b.id === 'item_awakened_dragon' || b.id === 'item_shojin_primed') &&
                (b.remainingDuration === undefined || b.remainingDuration > 0)
            )
          );
        } else if (behaviors.some((b: ItemPassiveBehaviorId) => b.startsWith('lifeline_'))) {
          passiveMaxCd = 90;
          passiveCdRem = inv.passiveCooldowns?.['lifeline'] ?? 0;
        } else if (behaviors.includes('tear_mana_charge')) {
          if ((inv.tearCharges ?? 3) < 3 && (slot.stacks ?? 0) < 750) {
            passiveMaxCd = 4;
            passiveCdRem = Math.max(0, 4 - (inv.tearRechargeTimer ?? 0));
          }
        } else if (behaviors.includes('support_relic_spoils')) {
          const cap = slot.itemId === '3307' ? 2 : slot.itemId === '3308' ? 3 : 4;
          if ((inv.spoilsCharges ?? cap) < cap) {
            passiveMaxCd = 40;
            passiveCdRem = Math.max(0, 40 - (inv.spoilsRechargeTimer ?? 0));
          }
        } else if (behaviors.includes('support_spellthief_tribute')) {
          if ((inv.tributeCharges ?? 3) < 3) {
            passiveMaxCd = 10;
            passiveCdRem = Math.max(0, 10 - (inv.tributeRechargeTimer ?? 0));
          }
        }
        if (spec?.active?.behaviorId === 'active_edge_of_night') {
          isBuffReady = Boolean(
            e.spellShield?.sourceItemId === '3814' && gameTimeSeconds < e.spellShield.expiresAtSimSec
          );
        }

        const roundedStacks = slot.stacks !== undefined ? Math.floor(slot.stacks) : undefined;
        let countText: string | undefined;
        if (behaviors.includes('haunting_madness')) {
          const madnessPct = Math.min(10, (inv.hauntingMadnessStacks ?? 0) * 2);
          if (madnessPct > 0) countText = `${madnessPct}%`;
        } else if (slot.charges !== undefined) {
          countText = String(Math.floor(slot.charges));
        } else if ((spec?.maxStackCount !== undefined && spec.maxStackCount > 1) || spec?.category === 'consumable') {
          countText = String(slot.quantity);
        } else if (behaviors.includes('guinsoos_rageblade')) {
          if ((inv.guinsooStacks ?? 0) > 0) countText = String(inv.guinsooStacks);
        } else if (behaviors.includes('support_relic_spoils')) {
          countText = String(inv.spoilsCharges ?? 0);
        } else if (behaviors.includes('support_spellthief_tribute')) {
          countText = String(inv.tributeCharges ?? 0);
        } else if (behaviors.includes('cull_minion_bounty')) {
          if (!slot.questCompleted) countText = String(slot.questProgress ?? 0);
        } else if (roundedStacks !== undefined) {
          countText = String(roundedStacks);
        }

        inventorySnapshot.push({
          slotIndex,
          itemId: slot.itemId,
          quantity: slot.quantity,
          charges: slot.charges,
          stacks: roundedStacks,
          countText,
          isBuffReady: isBuffReady || undefined,
          cooldownRemaining: Math.round(slot.cooldownRemaining * 10) / 10,
          maxCooldown: maxCd,
          passiveCooldownRemaining:
            passiveCdRem > 0 ? Math.round(passiveCdRem * 10) / 10 : undefined,
          passiveMaxCooldown: passiveMaxCd > 0 ? passiveMaxCd : undefined,
          questProgress: slot.questProgress,
          questCompleted: slot.questCompleted,
        });
      }
    }

    const activeElixirSnapshot = inv?.activeElixir
      ? {
          itemId: inv.activeElixir.itemId,
          remainingSec: Math.max(
            0,
            Math.round((inv.activeElixir.expiresAtSimSec - gameTimeSeconds) * 10) / 10
          ),
          durationSec: inv.activeElixir.durationSec,
        }
      : undefined;

    const hasGargoyleActive = Boolean(
      e.buffs?.some(
        (b: EntityActiveBuff) =>
          b.id === 'item_gargoyle_metallicize' &&
          (b.remainingDuration === undefined || b.remainingDuration > 0)
      )
    );
    const hasIronElixir = Boolean(
      inv?.activeElixir?.itemId === '2138' && inv.activeElixir.expiresAtSimSec > gameTimeSeconds
    );
    const modelScale = hasGargoyleActive ? 1.25 : hasIronElixir ? 1.15 : undefined;
    const hasFullRfcRange = Boolean(
      inv?.slots.some((s: InventorySlot | null) => {
        if (!s || (s.stacks ?? 0) < 100) return false;
        const spec = resolveEffectiveMechanics(s.itemId, ITEM_MECHANICS_BY_ID);
        return Boolean(spec?.passiveBehaviors?.includes('energized_rfc'));
      })
    );

    const champTeam: 'blue' | 'red' = e.team === 'red' ? 'red' : 'blue';
    const isOnFountain =
      e.champion && map
        ? isPointOnAlliedFountain({ x: e.position.x, z: e.position.z }, champTeam, map)
        : undefined;

    const isProjectile = entityType === 'projectile' && Boolean(e.projectile);
    if (isProjectile && e.projectile) {
      e.projectile.hasBeenSnapshotted = true;
    }
    const projSource =
      isProjectile && e.projectile?.sourceId !== undefined
        ? entityById.get(e.projectile.sourceId)
        : undefined;
    const isProjEmpowered = isProjectile && e.projectile
      ? Boolean(
          e.projectile.isCritical ||
            (!e.projectile.spellId &&
              (isProjectileSourceEmpowered(projSource, gameTimeSeconds) ||
                Boolean(projSource?.minion?.isPrimalHarvest)))
        )
      : false;

    const dead = isEntityDead(e);

    snapshots.push({
      id: e.id,
      position: {
        x: e.position.x,
        z: e.position.z,
        yVisual: e.position.yVisual ?? 0,
      },
      team: e.team,
      health: e.health,
      mana: e.mana,
      shield:
        totalShieldCurrent > 0
          ? {
              current: Math.round(totalShieldCurrent),
              max: Math.round(totalShieldMax),
            }
          : undefined,
      championId: e.champion?.championId,
      playerId: player?.lobbyData?.id ?? player?.id,
      playerName: player?.lobbyData?.name,
      isPracticeDummy: e.champion?.isPracticeDummy || undefined,
      targetMove: dead ? null : (e.dashState ? e.dashState.targetPos : (player?.targetMove ?? null)),
      dash: !dead && e.dashState
        ? {
            targetPos: e.dashState.targetPos,
            speed: e.dashState.speed,
          }
        : undefined,
      lastProcessedSeq: player?.lastProcessedSeq,
      entityType,
      minionType: e.minion?.type ?? projSource?.minion?.type,
      objectiveId: e.objectiveState?.id,
      isActive: e.objectiveState ? e.objectiveState.isActive : true,
      isDead: dead,
      untargetable: e.objectiveState?.untargetable || Boolean(e.deployableState) || undefined,
      targetEntityId: dead
        ? undefined
        : (e.projectile?.targetId ??
          player?.targetEntityId ??
          e.combatTarget?.targetEntityId ??
          undefined),
      speed:
        e.projectile?.speed ??
        e.speed ??
        (e.stats?.moveSpeed ? mobaToMeters(e.stats.moveSpeed) : undefined),
      spellId: e.projectile?.spellId,
      sourceEntityId: e.projectile?.sourceId,
      sourceChampionId: projSource?.champion?.championId,
      direction: e.projectile?.direction,
      deployableKind: e.deployableState?.kind,
      isArmed: e.deployableState?.isArmed,
      ownerEntityId: e.deployableState?.ownerId,
      radius: e.deployableState?.radius,
      isEmpowered: isProjectile
        ? isProjEmpowered || undefined
        : Boolean(e.minion?.isPrimalHarvest) || undefined,
      respawnTimerRemainingMs:
        e.objectiveState?.respawnRemainingMs ??
        (dead && e.deathState
          ? e.deathState.respawnRemainingSec !== undefined
            ? Math.max(0, Math.round(e.deathState.respawnRemainingSec * 1000))
            : e.deathState.respawnAt > nowMs
              ? Math.max(0, e.deathState.respawnAt - nowMs)
              : undefined
          : undefined),

      // Progression & Economy
      level: e.progression?.level ?? e.monster?.monsterLevel,
      currentXP: e.progression?.currentXP,
      targetXP: e.progression?.targetXP,
      gold: e.wallet?.currentGold,
      kills: e.champion && !e.champion.isPracticeDummy ? (e.combatStats?.kills ?? 0) : undefined,
      deaths: e.champion && !e.champion.isPracticeDummy ? (e.combatStats?.deaths ?? 0) : undefined,
      assists: e.champion && !e.champion.isPracticeDummy ? (e.combatStats?.assists ?? 0) : undefined,
      minionKills: e.champion && !e.champion.isPracticeDummy ? (e.combatStats?.minionKills ?? 0) : undefined,
      monsterKills: e.champion && !e.champion.isPracticeDummy ? (e.combatStats?.monsterKills ?? 0) : undefined,

      // Computed Combat Stats & Item Inventory
      stats: e.stats
        ? e.champion
          ? e.stats
          : {
              ...e.stats,
              attackSpeed: e.stats.attackSpeed ?? e.autoAttack?.attackSpeed,
              attackRange:
                e.stats.attackRange ??
                (e.autoAttack ? Math.round(metersToMoba(e.autoAttack.attackRange)) : undefined),
            }
        : undefined,
      inventory: inventorySnapshot,
      activeElixir: activeElixirSnapshot,
      canUndoShop: inv ? inv.undoStack.length > 0 : undefined,
      isOnFountain,
      isInCombat: inv ? gameTimeSeconds - inv.lastCombatTimeSimSec < 5 : undefined,
      modelScale,
      hasFullRfcRange: hasFullRfcRange || undefined,

      // Spells & Status
      spells: spellsSnapshot,
      statusEffects,

      // Altar Data
      altarId: e.altarState?.id,
      altarState: e.altarState?.state,
      altarProgress: e.altarState?.captureProgress,
      altarLockoutSec: e.altarState?.lockoutRemainingSec,
      altarCapturingTeam: e.altarState?.capturingTeam,
      altarRadius: e.altarState?.radius,
      controllingTeam: e.altarState?.controllingTeam,

      // Relic Data
      relicId: e.relicState?.id,
      relicState: e.relicState?.state,
      relicRespawnSec: e.relicState?.respawnRemainingSec,
      relicRadius: e.relicState?.pickupRadius,

      // Jungle Data
      monsterType: e.monster?.monsterType ?? projSource?.monster?.monsterType,
      monsterLevel: e.monster?.monsterLevel,
      patiencePct: e.monster ? e.monster.patience / e.monster.maxPatience : undefined,

      // Recall Data
      recall: e.recallState
        ? {
            elapsed: e.recallState.elapsed,
            duration: e.recallState.duration,
          }
        : undefined,

      // Active Cast Windup / Channel Data
      cast: e.activeCastState
        ? {
            slot: e.activeCastState.slot,
            spellName: e.activeCastState.spellName,
            elapsed: e.activeCastState.elapsed,
            duration: e.activeCastState.duration,
          }
        : e.channelState
          ? {
              slot: e.channelState.slot,
              spellName: e.channelState.spellName,
              elapsed: e.channelState.elapsed,
              duration: e.channelState.duration,
            }
          : undefined,
    });
  }

  return snapshots;
}
