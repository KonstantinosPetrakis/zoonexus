import { isSlotInstantSelfCast, ITEM_MECHANICS_BY_ID, resolveChampion } from '@zoonexus/content';
import {
  AStarPathfinder,
  ClientMessage,
  distance2D,
  EntityAnimationEvent,
  GameEntity,
  GameWorld,
  getEntityHitboxRadius,
  hasItemPassive,
  isEntityDead,
  MapDefinition,
  PlayerCommand,
  RECALL_CHANNEL_DURATION_SECONDS,
  SpellSlot,
  SpellVisualEvent,
  Vector2D,
} from '@zoonexus/shared';
import { clearPlayerMovementAndCombatState } from '../combat/combat_helpers';
import { ItemActiveEngine } from '../items/active_engine';
import { ItemPassiveEngine, ItemPassiveCallbacks } from '../items/passive_engine';
import { ShopManager } from '../items/shop_manager';
import { SpellController } from '../spells/spell_controller';
import { ConnectedPlayer, LobbyCoordinator } from './lobby_coordinator';

export interface CommandRouterContext {
  world: GameWorld;
  map: MapDefinition | null;
  pathfinder: AStarPathfinder | null;
  lobby: LobbyCoordinator;
  shopManager: ShopManager;
  itemActiveEngine: ItemActiveEngine;
  itemPassiveEngine: ItemPassiveEngine;
  spellController: SpellController;
  gameTimeSeconds: number;
  pendingAnimationEvents: EntityAnimationEvent[];
  pendingSpellEvents: SpellVisualEvent[];
  nextEntityId: () => number;
  getItemCallbacks: () => ItemPassiveCallbacks;
  canTeamSeeTarget: (team: 'blue' | 'red', target: GameEntity) => boolean;
  executeSpellCast: (
    entity: GameEntity,
    slot: SpellSlot,
    targetPos?: Vector2D,
    targetEntityId?: number
  ) => void;
}

export function routeShopMessage(
  player: ConnectedPlayer,
  message: Extract<ClientMessage, { type: 'shop_buy' | 'shop_sell' | 'shop_undo' | 'shop_swap_slots' }>,
  ctx: CommandRouterContext
): void {
  if (ctx.lobby.phase !== 'IN_GAME') return;
  const entity = player.entityId
    ? ctx.world.entities.find((e: GameEntity) => e.id === player.entityId)
    : undefined;
  if (!entity) return;

  if (message.type === 'shop_swap_slots') {
    ctx.shopManager.swapSlots(entity, message.fromSlot, message.toSlot);
    return;
  }

  if (!ctx.map) return;
  const res =
    message.type === 'shop_buy'
      ? ctx.shopManager.buyItem(entity, message.itemId, ctx.world, ctx.map, ctx.gameTimeSeconds)
      : message.type === 'shop_sell'
        ? ctx.shopManager.sellItem(entity, message.slotIndex, ctx.world, ctx.map, ctx.gameTimeSeconds)
        : ctx.shopManager.undoLastTransaction(entity, ctx.world, ctx.map, ctx.gameTimeSeconds);

  if (!res.ok) {
    ctx.lobby.send(player.socket, { type: 'shop_error', reason: res.reason });
  }
}

export function routePlayerCommand(
  player: ConnectedPlayer,
  command: PlayerCommand,
  ctx: CommandRouterContext
): void {
  const entity = player.entityId
    ? ctx.world.entities.find((e: GameEntity) => e.id === player.entityId)
    : null;

  if (entity?.activeCastState && !entity.deathState?.isDead && command.type !== 'upgrade_spell') {
    player.bufferedCommand = command;
    return;
  }

  if (command.type === 'use_item') {
    handleUseItemCommand(player, entity ?? null, command, ctx);
    return;
  }

  if (entity && isEntityDead(entity)) {
    clearPlayerMovementAndCombatState(player, { clearPendingCast: false });
    player.bufferedCommand = null;
    return;
  }

  if (entity?.stasisUntilSimSec !== undefined && ctx.gameTimeSeconds < entity.stasisUntilSimSec) {
    clearPlayerMovementAndCombatState(player);
    return;
  }

  if (command.type === 'upgrade_spell') {
    if (entity) ctx.spellController.upgradeSpell(entity, command.slot);
    return;
  }

  const isHardCCd =
    entity?.crowdControl?.type === 'charm' ||
    entity?.crowdControl?.type === 'stun' ||
    Boolean(entity?.pullState);
  if (isHardCCd) {
    const isCleanse =
      command.type === 'cast' &&
      (command.slot === 'D' || command.slot === 'F') &&
      entity?.championSpells?.summonerSpells?.[command.slot] === 'cleanse';
    if (!isCleanse) {
      clearPlayerMovementAndCombatState(player);
      if (entity?.autoAttack) entity.autoAttack.windupRemaining = undefined;
      if (entity?.recallState) entity.recallState = undefined;
      return;
    }
  }

  if (entity?.dashState) return;

  if (
    entity?.channelState?.interruptibleOnMove &&
    (command.type === 'move' ||
      command.type === 'attack' ||
      command.type === 'recall' ||
      command.type === 'stop' ||
      (command.type === 'cast' && ctx.spellController.canCastSpell(entity, command.slot)))
  ) {
    ctx.spellController.cancelChannel(entity, ctx.world, (evt) => ctx.pendingSpellEvents.push(evt));
  }

  if (command.type !== 'cast') {
    player.pendingCast = null;
  }

  if (command.type === 'recall') {
    if (!entity) return;
    clearPlayerMovementAndCombatState(player, { clearPendingCast: false });
    if (entity.autoAttack) entity.autoAttack.windupRemaining = undefined;
    entity.recallState = { elapsed: 0, duration: RECALL_CHANNEL_DURATION_SECONDS };
    return;
  }

  if (entity?.recallState) {
    entity.recallState = undefined;
  }

  if (command.type === 'emote') {
    if (!entity) return;
    clearPlayerMovementAndCombatState(player, { clearPendingCast: false });
    if (entity.autoAttack) entity.autoAttack.windupRemaining = undefined;
    ctx.pendingAnimationEvents.push({ entityId: entity.id, trigger: `emote_${command.emote}` });
    return;
  }

  if (command.type === 'cast') {
    handleCastCommand(player, entity ?? null, command, ctx);
    return;
  }

  if (command.type === 'move') {
    player.targetEntityId = null;
    player.targetMove = command.target;
    if (ctx.pathfinder && entity?.position) {
      const computed = ctx.pathfinder.findPath(
        { x: entity.position.x, z: entity.position.z },
        command.target
      );
      player.path = computed.length > 0 ? computed : undefined;
    }
    return;
  }

  if (command.type === 'attack') {
    const target = ctx.world.entities.find((e: GameEntity) => e.id === command.targetEntityId);
    const viewerTeam: 'blue' | 'red' = player.lobbyData.team === 'red' ? 'red' : 'blue';
    if (
      !target ||
      !target.position ||
      target.altarState ||
      target.relicState ||
      target.deathState?.isDead ||
      (!target.objectiveState && !ctx.canTeamSeeTarget(viewerTeam, target))
    ) {
      return;
    }
    player.targetMove = null;
    player.path = undefined;
    player.targetEntityId = command.targetEntityId;
    return;
  }

  if (command.type === 'stop') {
    clearPlayerMovementAndCombatState(player, { clearPendingCast: false });
  }
}

function handleUseItemCommand(
  player: ConnectedPlayer,
  entity: GameEntity | null,
  command: Extract<PlayerCommand, { type: 'use_item' }>,
  ctx: CommandRouterContext
): void {
  if (!entity || !ctx.map) return;
  const posBefore = entity.position ? { x: entity.position.x, z: entity.position.z } : null;
  const executed = ctx.itemActiveEngine.useItemSlot({
    entity,
    slotIndex: command.slotIndex,
    world: ctx.world,
    map: ctx.map,
    currentSimSec: ctx.gameTimeSeconds,
    shopManager: ctx.shopManager,
    callbacks: ctx.getItemCallbacks(),
    passiveEngine: ctx.itemPassiveEngine,
    targetPos: command.targetPos,
    targetEntityId: command.targetEntityId,
    nextEntityId: ctx.nextEntityId,
  });
  if (!executed) return;

  ctx.shopManager.clearUndoHistory(entity);
  const movedByItem =
    posBefore !== null && entity.position !== undefined && distance2D(posBefore, entity.position) > 0.2;
  if (
    movedByItem ||
    (entity.stasisUntilSimSec !== undefined && ctx.gameTimeSeconds < entity.stasisUntilSimSec)
  ) {
    clearPlayerMovementAndCombatState(player);
  }
}

function handleCastCommand(
  player: ConnectedPlayer,
  entity: GameEntity | null,
  castCmd: Extract<PlayerCommand, { type: 'cast' }>,
  ctx: CommandRouterContext
): void {
  if (!entity || !entity.position || !ctx.map) return;

  const slot = castCmd.slot;
  const isInstantSelf = isSlotInstantSelfCast(entity, slot);
  if (!isInstantSelf) {
    clearPlayerMovementAndCombatState(player, { clearPendingCast: false });
  }

  const summonerId =
    slot === 'D' || slot === 'F' ? entity.championSpells?.summonerSpells?.[slot] : undefined;
  const casterTeam: 'blue' | 'red' =
    entity.team === 'red' || (entity.team !== 'blue' && player.lobbyData.team === 'red')
      ? 'red'
      : 'blue';

  if (isInstantSelf) {
    player.pendingCast = null;
    ctx.executeSpellCast(entity, slot);
    return;
  }

  if ((slot === 'D' || slot === 'F') && summonerId === 'flash') {
    player.pendingCast = null;
    ctx.executeSpellCast(entity, slot, castCmd.targetPos);
    return;
  }

  if (slot !== 'Q' && slot !== 'W' && slot !== 'E' && slot !== 'R' && slot !== 'D' && slot !== 'F') return;

  if ((slot === 'D' || slot === 'F') && (summonerId === 'ignite' || summonerId === 'exhaust')) {
    if (castCmd.targetEntityId === undefined) return;
    const target = ctx.world.entities.find((e: GameEntity) => e.id === castCmd.targetEntityId);
    if (
      !target ||
      !target.position ||
      target.deathState?.isDead ||
      target.team === entity.team ||
      !target.champion ||
      !ctx.canTeamSeeTarget(casterTeam, target)
    ) {
      return;
    }
  } else if ((slot === 'D' || slot === 'F') && summonerId === 'smite') {
    if (castCmd.targetEntityId === undefined) return;
    const target = ctx.world.entities.find((e: GameEntity) => e.id === castCmd.targetEntityId);
    const canSmiteChampions =
      hasItemPassive(entity.itemInventory?.slots ?? [], 'chilling_smite', ITEM_MECHANICS_BY_ID) ||
      hasItemPassive(entity.itemInventory?.slots ?? [], 'challenging_smite', ITEM_MECHANICS_BY_ID);
    if (
      !target ||
      !target.position ||
      target.deathState?.isDead ||
      target.objectiveState ||
      (target.champion && (!canSmiteChampions || target.team === entity.team))
    ) {
      return;
    }
    if (target.minion && target.team === entity.team) return;
    if (!target.minion && !target.monster && !target.champion) return;
    if (!ctx.canTeamSeeTarget(casterTeam, target)) return;
  }

  const champDef = resolveChampion(entity.champion?.championId);
  const spellDef =
    slot === 'Q' || slot === 'W' || slot === 'E' || slot === 'R' ? champDef.spells[slot] : undefined;

  if (spellDef && (spellDef.castType === 'direction' || spellDef.castType === 'self')) {
    player.pendingCast = null;
    ctx.executeSpellCast(entity, slot, castCmd.targetPos, castCmd.targetEntityId);
    return;
  }

  if (spellDef && spellDef.castType === 'target_unit') {
    if (castCmd.targetEntityId === undefined) return;
    const target = ctx.world.entities.find((e: GameEntity) => e.id === castCmd.targetEntityId);
    if (!target || !target.position || target.deathState?.isDead || target.team === entity.team) {
      return;
    }
    if (target.objectiveState && !spellDef.canHitStructures) return;
    if (!ctx.canTeamSeeTarget(casterTeam, target)) return;
  }

  const rangeMeters = ctx.spellController.getSpellRangeMeters(entity, slot);
  let inRange = false;

  if (castCmd.targetEntityId !== undefined) {
    const target = ctx.world.entities.find((e: GameEntity) => e.id === castCmd.targetEntityId);
    if (target?.position) {
      const targetRadius = getEntityHitboxRadius(target);
      const dist = Math.max(
        0,
        distance2D(
          { x: entity.position.x, z: entity.position.z },
          { x: target.position.x, z: target.position.z }
        ) - targetRadius
      );
      inRange = dist <= rangeMeters;
    }
  } else if (castCmd.targetPos) {
    const dist = distance2D({ x: entity.position.x, z: entity.position.z }, castCmd.targetPos);
    inRange = dist <= rangeMeters;
  }

  if (inRange) {
    player.pendingCast = null;
    ctx.executeSpellCast(entity, slot, castCmd.targetPos, castCmd.targetEntityId);
    return;
  }

  const targetEntity =
    castCmd.targetEntityId !== undefined
      ? ctx.world.entities.find((e: GameEntity) => e.id === castCmd.targetEntityId)
      : undefined;
  const destPos =
    castCmd.targetEntityId !== undefined
      ? targetEntity?.position
        ? { x: targetEntity.position.x, z: targetEntity.position.z }
        : undefined
      : castCmd.targetPos;

  if (destPos) {
    player.targetMove = destPos;
    if (ctx.pathfinder && entity.position) {
      const computed = ctx.pathfinder.findPath(
        { x: entity.position.x, z: entity.position.z },
        destPos
      );
      player.path = computed.length > 0 ? computed : undefined;
    }
  }

  player.pendingCast = {
    slot,
    targetPos: castCmd.targetPos,
    targetEntityId: castCmd.targetEntityId,
    rangeMeters,
  };
}
