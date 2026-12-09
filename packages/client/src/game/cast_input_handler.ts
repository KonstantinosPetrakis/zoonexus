import {
  AnySpellDefinition,
  ChampionDefinition,
  DashSpellDefinition,
  ITEM_MECHANICS_BY_ID,
  resolveChampion,
  SUMMONER_SPELL_REGISTRY,
} from '@zoonexus/content';
import {
  computeDashDurationSec,
  computeElevation,
  distance2D,
  getEntityHitboxRadiusByType,
  hasStatusBadge,
  metersToMoba,
  mobaToMeters,
  PlayerCommand,
  resolveEffectiveMechanics,
  resolveTeleportDestination,
  Vector2D,
} from '@zoonexus/shared';
import { CLIENT_SETTINGS } from '../config';
import { getItemCastSlotId, isSlotNormalCast } from '../settings/client_settings';
import { createDashMotionState } from './animation/dash_jump_arc';
import { getSpellCastAnimTrigger } from './animation/unit_model_registry';
import {
  CastableSpellSlot,
  PendingCastSpec,
  PendingCastTarget,
  resolveItemCastSpec,
  resolveSpellCastSpec,
} from './cast_targeting_helpers';
import { EntityRenderState, resolveEntitySubType } from './entity_types';
import type { GroundPoint, InputControllerDeps } from './input_controller';
import { TargetingPicker } from './targeting_picker';

const SERVER_ANIM_ECHO_SUPPRESS_MS = 1000;
const MIN_PREDICTED_DASH_DIST_METERS = 0.1;
const DEFAULT_DASH_SPEED_MOBA = 2800;

const PASSIVE_PREVIEW_RANGE_MOBA: Readonly<Record<string, number>> = {
  frozen_heart_aura: 700,
  runaans_bolts: 375,
  cleave_tiamat: 350,
  cleave_ravenous: 350,
  cleave_titanic: 350,
  immolate_aura: 325,
  abyssal_magic_amp: 325,
  energized_shiv: 500,
};

function isDashSpell(spellDef: AnySpellDefinition): spellDef is DashSpellDefinition {
  return 'dashSpeed' in spellDef && typeof spellDef.dashSpeed === 'number';
}

function faceTargetXZ(
  entity: EntityRenderState,
  from: { x: number; z: number },
  to: { x: number; z: number }
): void {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (dx * dx + dz * dz > 1e-6) {
    entity.mesh.rotation.y = Math.atan2(dx, dz);
  }
}

export interface CastInputContext {
  deps: InputControllerDeps;
  picker: TargetingPicker;
  sendCommand: (command: PlayerCommand) => void;
  isLocalActionBlocked: (localState: EntityRenderState | null, opts?: { allowCharmed?: boolean }) => boolean;
  syncCanvasCursor: (mode: 'default' | 'attack' | 'item-target' | 'shop') => void;
  markHoverDirty: () => void;
  stopRightClickHold: () => void;
  setAimSnapshot: (groundPos: GroundPoint | null, champPos?: { x: number; z: number }) => void;
  setHoveredSpellSlot: (slot: CastableSpellSlot | null) => void;
  getHoveredSpellSlot: () => CastableSpellSlot | null;
}

export class CastInputHandler {
  constructor(private readonly ctx: CastInputContext) {}

  public resolveActivePendingCastSpec(): PendingCastSpec | null {
    const { state, getLocalState } = this.ctx.deps;
    const pending = state.pendingCastTarget;
    if (!pending) return null;
    if (pending.kind === 'spell') {
      const localState = getLocalState();
      const summonerId =
        pending.slot === 'D' || pending.slot === 'F'
          ? state.localSpells?.summonerSpells?.[pending.slot]
          : undefined;
      return resolveSpellCastSpec(pending.slot, localState?.championId, summonerId);
    }
    const slot = state.localInventory.find((s) => s.slotIndex === pending.slotIndex);
    return slot ? resolveItemCastSpec(slot.itemId) : null;
  }

  public beginPendingCast(
    target: PendingCastTarget,
    spec: PendingCastSpec,
    localState: EntityRenderState
  ): void {
    const {
      state,
      mapData,
      heroYOffset,
      attackRangeIndicator,
      spellRangeIndicator,
      emitItemHudUpdate,
    } = this.ctx.deps;

    if (
      state.pendingCastTarget?.kind === target.kind &&
      ((target.kind === 'spell' &&
        state.pendingCastTarget.kind === 'spell' &&
        state.pendingCastTarget.slot === target.slot) ||
        (target.kind === 'item' &&
          state.pendingCastTarget.kind === 'item' &&
          state.pendingCastTarget.slotIndex === target.slotIndex))
    ) {
      return;
    }

    if (state.isAttackMoveMode) {
      state.isAttackMoveMode = false;
      if (!state.isRfcRangeActive) attackRangeIndicator.hide();
    }

    this.ctx.setHoveredSpellSlot(null);
    state.pendingCastTarget = target;
    this.ctx.syncCanvasCursor('item-target');
    this.ctx.markHoverDirty();

    const champPos = {
      x: localState.mesh.position.x,
      y: localState.mesh.position.y - heroYOffset,
      z: localState.mesh.position.z,
    };
    const initialCursorPos = this.ctx.picker.pickGroundPosition();
    this.ctx.setAimSnapshot(initialCursorPos, { x: champPos.x, z: champPos.z });

    if (spec.rangeMeters > 0) {
      spellRangeIndicator.show(spec.rangeMeters, champPos, spec.aoeRadiusMeters, {
        restrictAoEToNorth: false,
        initialCursorPos,
        resolveGroundY: (x, z) => computeElevation(x, z, mapData),
        shape: spec.shape,
        widthMeters: spec.widthMeters,
        angleDeg: spec.angleDeg,
      });
    } else {
      spellRangeIndicator.hide();
    }
    emitItemHudUpdate();
  }

  public cancelPendingCastTarget = (): void => {
    const { state, spellRangeIndicator, emitItemHudUpdate } = this.ctx.deps;
    if (state.pendingCastTarget === null) return;
    state.pendingCastTarget = null;
    this.ctx.setAimSnapshot(null);
    this.ctx.syncCanvasCursor(state.isAttackMoveMode ? 'attack' : 'default');
    this.ctx.markHoverDirty();
    spellRangeIndicator.hide();
    emitItemHudUpdate();
  };

  public castSpell = (slot: CastableSpellSlot): void => {
    const { state, getLocalState, audio } = this.ctx.deps;
    const localState = getLocalState();
    if (!localState || this.ctx.isLocalActionBlocked(localState, { allowCharmed: true })) {
      audio?.onCastBlocked?.();
      return;
    }

    if (slot === 'D' || slot === 'F') {
      if (!state.localSpells) return;
      const summonerId = state.localSpells.summonerSpells?.[slot];
      if (!summonerId) return;
      const slotState = state.localSpells[slot];
      if (!slotState || slotState.cooldownRemaining > 0) {
        audio?.onCastBlocked?.();
        return;
      }
      if (summonerId !== 'cleanse' && this.ctx.isLocalActionBlocked(localState)) {
        audio?.onCastBlocked?.();
        return;
      }

      const castSpec = resolveSpellCastSpec(slot, localState.championId, summonerId);
      if (isSlotNormalCast(slot) && castSpec) {
        this.beginPendingCast({ kind: 'spell', slot }, castSpec, localState);
        return;
      }

      const groundPos = castSpec?.targetMode === 'ground' ? this.ctx.picker.pickGroundPosition() : null;
      const combatTarget =
        castSpec && castSpec.targetMode !== 'ground'
          ? this.ctx.picker.pickCastUnitTarget(castSpec)
          : null;
      if (castSpec && castSpec.targetMode !== 'ground' && !combatTarget) {
        audio?.onCastBlocked?.();
        return;
      }
      this.executeSpellCast(slot, localState, groundPos, combatTarget);
      return;
    }

    if (this.ctx.isLocalActionBlocked(localState)) {
      audio?.onCastBlocked?.();
      return;
    }

    if (state.localSpells) {
      const slotState = state.localSpells[slot];
      const hasCharge = slotState.maxCharges === undefined || (slotState.charges ?? 0) > 0;
      if (slotState.rank <= 0 || slotState.cooldownRemaining > 0 || !hasCharge) {
        audio?.onCastBlocked?.();
        return;
      }
      if (state.localMana && state.localMana.current < slotState.manaCost) {
        audio?.onCastBlocked?.();
        return;
      }
    }

    const castSpec = resolveSpellCastSpec(slot, localState.championId);
    if (isSlotNormalCast(slot) && castSpec) {
      this.beginPendingCast({ kind: 'spell', slot }, castSpec, localState);
      return;
    }

    const groundPos = this.ctx.picker.pickGroundPosition();
    const combatTarget =
      castSpec && castSpec.targetMode !== 'ground'
        ? this.ctx.picker.pickCastUnitTarget(castSpec)
        : null;
    if (castSpec && castSpec.targetMode !== 'ground' && !combatTarget) {
      audio?.onCastBlocked?.();
      return;
    }
    this.executeSpellCast(slot, localState, groundPos, combatTarget);
  };

  public executeSpellCast(
    slot: CastableSpellSlot,
    localState: EntityRenderState,
    groundPos: GroundPoint | null,
    combatTarget: EntityRenderState | null
  ): void {
    const { state, mapData, navGrid, heroYOffset, defaultMoveSpeed, predictionReconciler } = this.ctx.deps;

    if (slot === 'D' || slot === 'F') {
      const summonerId = state.localSpells?.summonerSpells?.[slot];
      if (!summonerId) return;

      if (summonerId === 'flash') {
        const origin = { x: localState.mesh.position.x, z: localState.mesh.position.z };
        const maxRangeMeters = mobaToMeters(SUMMONER_SPELL_REGISTRY.flash.rangeMobaUnits ?? 400);
        const clampedFlashPos = groundPos
          ? resolveTeleportDestination(origin, groundPos, maxRangeMeters, mapData, navGrid)
          : groundPos;
        if (!clampedFlashPos) return;
        if (!state.localCast) {
          state.localTargetMove = null;
          state.localPath = null;
          this.ctx.stopRightClickHold();
          predictionReconciler.reset();
          if (CLIENT_SETTINGS.enableClientPrediction) {
            localState.mesh.position.x = clampedFlashPos.x;
            localState.mesh.position.z = clampedFlashPos.z;
            localState.mesh.position.y =
              computeElevation(clampedFlashPos.x, clampedFlashPos.z, mapData) + heroYOffset;
          }
        }
        this.ctx.sendCommand({
          type: 'cast',
          slot,
          targetPos: { x: clampedFlashPos.x, z: clampedFlashPos.z },
          targetEntityId: combatTarget?.id ?? undefined,
        });
        return;
      }

      if (summonerId === 'ghost') {
        state.localSpeed = defaultMoveSpeed * 1.27;
      } else if (summonerId === 'heal') {
        state.localSpeed = defaultMoveSpeed * 1.3;
      }

      this.ctx.sendCommand({
        type: 'cast',
        slot,
        targetPos: groundPos ? { x: groundPos.x, z: groundPos.z } : undefined,
        targetEntityId: combatTarget?.id ?? undefined,
      });
      return;
    }

    const champDef: ChampionDefinition = resolveChampion(localState.championId);
    const spellDef = champDef.spells[slot];
    const isTargetUnit = spellDef.castType === 'target_unit';
    if (isTargetUnit && !combatTarget) return;

    if (!state.localCast) {
      if (isDashSpell(spellDef) && groundPos) {
        this.tryPredictSpellDash(localState, slot, spellDef, groundPos);
      } else if ((spellDef.castTimeSeconds ?? 0) > 0) {
        this.tryStartLocalSpellCastWindup(localState, slot, spellDef, isTargetUnit, combatTarget, groundPos);
      }
    }

    this.ctx.sendCommand({
      type: 'cast',
      slot,
      targetPos: groundPos ? { x: groundPos.x, z: groundPos.z } : undefined,
      targetEntityId: combatTarget?.id ?? undefined,
    });
  }

  private tryPredictSpellDash(
    localState: EntityRenderState,
    slot: 'Q' | 'W' | 'E' | 'R',
    dashDef: DashSpellDefinition,
    groundPos: GroundPoint
  ): void {
    const { state, mapData, navGrid, predictionReconciler, animationController } = this.ctx.deps;
    const maxRangeMeters = mobaToMeters(dashDef.range);
    const origin = { x: localState.mesh.position.x, z: localState.mesh.position.z };
    const clampedPos = resolveTeleportDestination(origin, groundPos, maxRangeMeters, mapData, navGrid);
    const dashSpeed = mobaToMeters(dashDef.dashSpeed ?? DEFAULT_DASH_SPEED_MOBA);
    const dashDist = distance2D(origin, clampedPos);
    if (dashDist <= MIN_PREDICTED_DASH_DIST_METERS) return;

    const dashDurationSec = computeDashDurationSec(dashDist, dashSpeed);
    const animTrigger = getSpellCastAnimTrigger(slot);
    state.localDash = createDashMotionState(origin, clampedPos, dashSpeed, mapData, animTrigger);
    state.recentLocalDash = null;
    state.localTargetMove = null;
    state.localPath = null;
    this.ctx.stopRightClickHold();
    predictionReconciler.reset();
    faceTargetXZ(localState, origin, clampedPos);
    localState.actionAnchorPos = { x: origin.x, z: origin.z };
    localState.suppressedServerAnim = {
      trigger: animTrigger,
      untilMs: performance.now() + SERVER_ANIM_ECHO_SUPPRESS_MS,
    };
    animationController?.trigger(localState.id, animTrigger, { durationSec: dashDurationSec });
  }

  private tryStartLocalSpellCastWindup(
    localState: EntityRenderState,
    slot: 'Q' | 'W' | 'E' | 'R',
    spellDef: AnySpellDefinition,
    isTargetUnit: boolean,
    combatTarget: EntityRenderState | null,
    groundPos: GroundPoint | null
  ): void {
    const { state } = this.ctx.deps;
    const castTimeSec = spellDef.castTimeSeconds ?? 0;
    if (castTimeSec <= 0) return;

    const origin = { x: localState.mesh.position.x, z: localState.mesh.position.z };
    const rangeMeters =
      'range' in spellDef && typeof spellDef.range === 'number' ? mobaToMeters(spellDef.range) : Infinity;

    let inRange = false;
    let facePos: Vector2D | null = null;
    if (spellDef.castType === 'direction' || spellDef.castType === 'self') {
      inRange = true;
      facePos = groundPos ? { x: groundPos.x, z: groundPos.z } : null;
    } else if (isTargetUnit && combatTarget) {
      const targetRadius = getEntityHitboxRadiusByType(
        combatTarget.entityType ?? 'champion',
        resolveEntitySubType(combatTarget)
      );
      const targetPos2d = { x: combatTarget.mesh.position.x, z: combatTarget.mesh.position.z };
      inRange = Math.max(0, distance2D(origin, targetPos2d) - targetRadius) <= rangeMeters;
      facePos = targetPos2d;
    } else if (groundPos) {
      inRange = distance2D(origin, groundPos) <= rangeMeters;
      facePos = { x: groundPos.x, z: groundPos.z };
    }
    if (!inRange) return;

    state.localTargetMove = null;
    state.localPath = null;
    this.ctx.stopRightClickHold();
    if (facePos) {
      faceTargetXZ(localState, origin, facePos);
    }
    state.localCast = {
      slot,
      spellName: spellDef.name,
      elapsed: 0,
      duration: castTimeSec,
    };
  }

  public upgradeSpell = (slot: 'Q' | 'W' | 'E' | 'R'): void => {
    const localState = this.ctx.deps.getLocalState();
    if (localState?.isDead) return;
    this.ctx.sendCommand({ type: 'upgrade_spell', slot });
  };

  public previewSpellRange = (slot: CastableSpellSlot): void => {
    const { state, getLocalState, heroYOffset, spellRangeIndicator } = this.ctx.deps;
    if (state.pendingCastTarget !== null) return;
    this.ctx.setHoveredSpellSlot(slot);
    this.ctx.setAimSnapshot(null, { x: -1, z: -1 });
    const localState = getLocalState();
    if (!localState || localState.isDead) return;

    const champPos = {
      x: localState.mesh.position.x,
      y: localState.mesh.position.y - heroYOffset,
      z: localState.mesh.position.z,
    };

    let rangeMeters = 0;
    let aoeRadiusMeters: number | undefined;
    let shape: 'circle' | 'line' | 'cone' | 'self_ring' | undefined;
    let widthMeters: number | undefined;
    let angleDeg: number | undefined;

    if (slot === 'D' || slot === 'F') {
      const summonerId = state.localSpells?.summonerSpells?.[slot];
      if (summonerId) {
        const def = SUMMONER_SPELL_REGISTRY[summonerId];
        if (def?.rangeMobaUnits) rangeMeters = mobaToMeters(def.rangeMobaUnits);
      }
    } else {
      const champDef = resolveChampion(localState.championId);
      const spellDef = champDef.spells[slot];
      if (!spellDef) return;

      shape = spellDef.indicatorShape;
      if (spellDef.indicatorWidth) widthMeters = mobaToMeters(spellDef.indicatorWidth);
      if (spellDef.indicatorAngleDeg) angleDeg = spellDef.indicatorAngleDeg;

      if ('range' in spellDef && typeof spellDef.range === 'number') {
        rangeMeters = mobaToMeters(spellDef.range);
      } else if ('radius' in spellDef && typeof spellDef.radius === 'number') {
        rangeMeters = mobaToMeters(spellDef.radius);
      } else if ('bonusAttackRange' in spellDef && Array.isArray(spellDef.bonusAttackRange)) {
        const rank = Math.max(1, state.localSpells?.[slot]?.rank ?? 1);
        const bonusRange = spellDef.bonusAttackRange[Math.min(rank - 1, spellDef.bonusAttackRange.length - 1)] ?? 0;
        rangeMeters = state.heroAttackRange + mobaToMeters(bonusRange);
      }

      if ('radius' in spellDef && typeof spellDef.radius === 'number' && 'range' in spellDef) {
        aoeRadiusMeters = mobaToMeters(spellDef.radius);
      } else if ('impactRadius' in spellDef && typeof spellDef.impactRadius === 'number') {
        aoeRadiusMeters = mobaToMeters(spellDef.impactRadius);
      } else if ('triggerRadius' in spellDef && typeof spellDef.triggerRadius === 'number') {
        aoeRadiusMeters = mobaToMeters(spellDef.triggerRadius);
      }
    }

    if (rangeMeters > 0) {
      spellRangeIndicator.show(rangeMeters, champPos, aoeRadiusMeters, {
        restrictAoEToNorth: true,
        shape,
        widthMeters,
        angleDeg,
      });
    }
  };

  public clearSpellRange = (): void => {
    this.ctx.setHoveredSpellSlot(null);
    this.ctx.setAimSnapshot(null);
    if (this.ctx.deps.state.pendingCastTarget !== null) return;
    this.ctx.deps.spellRangeIndicator.hide();
  };

  public previewItemRange = (itemId: string): void => {
    const { state, getLocalState, heroYOffset, spellRangeIndicator } = this.ctx.deps;
    if (state.pendingCastTarget !== null) return;
    const localState = getLocalState();
    if (!localState || localState.isDead) return;
    const spec = resolveEffectiveMechanics(itemId, ITEM_MECHANICS_BY_ID);
    if (!spec) return;

    let rangeMoba = spec.active?.rangeMobaUnits ?? spec.active?.radiusMobaUnits ?? 0;
    const aoeMoba = spec.active?.rangeMobaUnits ? spec.active?.radiusMobaUnits : undefined;
    if (rangeMoba <= 0 && spec.passiveBehaviors) {
      if (spec.passiveBehaviors.includes('energized_rfc')) {
        rangeMoba = Math.round(metersToMoba(state.heroAttackRange));
      } else {
        const matched = spec.passiveBehaviors.find((b) => b in PASSIVE_PREVIEW_RANGE_MOBA);
        if (matched) rangeMoba = PASSIVE_PREVIEW_RANGE_MOBA[matched]!;
      }
    }

    if (rangeMoba <= 0) return;
    this.ctx.setHoveredSpellSlot(null);
    this.ctx.setAimSnapshot(null);
    spellRangeIndicator.show(
      mobaToMeters(rangeMoba),
      {
        x: localState.mesh.position.x,
        y: localState.mesh.position.y - heroYOffset,
        z: localState.mesh.position.z,
      },
      aoeMoba ? mobaToMeters(aoeMoba) : undefined,
      { restrictAoEToNorth: true }
    );
  };

  public clearItemRange = (): void => {
    if (this.ctx.deps.state.pendingCastTarget !== null || this.ctx.getHoveredSpellSlot() !== null) return;
    this.ctx.deps.spellRangeIndicator.hide();
  };

  public executeItemCast(slotIndex: number, targetPos?: Vector2D, targetEntityId?: number): void {
    this.ctx.sendCommand({ type: 'use_item', slotIndex, targetPos, targetEntityId });
  }

  public useItem = (slotIndex: number, fromHudClick = false): void => {
    const { state, getLocalState, audio } = this.ctx.deps;
    const slot = state.localInventory.find((s) => s.slotIndex === slotIndex);
    if (!slot) return;
    const spec = resolveEffectiveMechanics(slot.itemId, ITEM_MECHANICS_BY_ID);
    const active = spec?.active;
    if (!active) return;
    if (slot.cooldownRemaining > 0) {
      audio?.onCastBlocked?.();
      return;
    }

    const localState = getLocalState();
    if (!localState) return;
    if ((localState.isDead && !active.usableWhileDead) || hasStatusBadge(localState.statusEffects, 'stasis')) {
      audio?.onCastBlocked?.();
      return;
    }

    if (active.targetMode === 'self') {
      this.cancelPendingCastTarget();
      this.executeItemCast(slotIndex);
      return;
    }

    const castSpec = resolveItemCastSpec(slot.itemId);
    if (!castSpec) return;

    if (fromHudClick || isSlotNormalCast(getItemCastSlotId(slotIndex))) {
      this.beginPendingCast({ kind: 'item', slotIndex }, castSpec, localState);
      return;
    }

    if (castSpec.targetMode === 'ground') {
      const groundPos = this.ctx.picker.pickGroundPosition();
      if (!groundPos) {
        audio?.onCastBlocked?.();
        return;
      }
      this.executeItemCast(slotIndex, { x: groundPos.x, z: groundPos.z });
      return;
    }

    if (castSpec.targetMode === 'ally_or_self') {
      const allyOrSelf = this.ctx.picker.pickCastUnitTarget(castSpec) ?? localState;
      this.executeItemCast(slotIndex, undefined, allyOrSelf.id);
      return;
    }

    const target = this.ctx.picker.pickCastUnitTarget(castSpec);
    if (!target) {
      audio?.onCastBlocked?.();
      return;
    }
    this.executeItemCast(slotIndex, undefined, target.id);
  };
}
