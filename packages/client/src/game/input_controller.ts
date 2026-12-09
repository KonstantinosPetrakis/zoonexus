import { Camera, Color3, Mesh, Scene } from '@babylonjs/core';
import {
  AStarPathfinder,
  ChampionSpellsSnapshot,
  computeElevation,
  distance2D,
  EmoteType,
  EntityInventorySlotSnapshot,
  EntitySnapshot,
  getEntityHitboxRadiusByType,
  hasStatusBadge,
  MapDefinition,
  NavGrid,
  PlayerCommand,
  resolveEffectiveMechanics,
  Vector2D,
} from '@zoonexus/shared';
import { ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import { CLIENT_SETTINGS } from '../config';
import { getClientSettings, RebindableAction } from '../settings/client_settings';
import { gameClient } from '../network/game_client';
import { EntityAnimationController } from './animation/entity_animation_controller';
import { DashMotionState } from './animation/dash_jump_arc';
import { AttackRangeIndicator } from './attack_range_indicator';
import { CastInputHandler } from './cast_input_handler';
import { CastableSpellSlot, PendingCastTarget } from './cast_targeting_helpers';
import { isSnapshotInspectable } from './entity_sync_manager';
import { EntityRenderState, resolveEntitySubType } from './entity_types';
import { HoverHighlightSystem } from './hover_highlight';
import { CastHudState, HudSyncEmitter } from './hud_sync';
import { MoveReticleSystem } from './move_reticle';
import { PredictionReconciler } from './prediction_reconciler';
import { SpellRangeIndicator } from './spell_range_indicator';
import { TargetingPicker } from './targeting_picker';

const SHOP_HOVER_HIGHLIGHT_COLOR = new Color3(1.0, 0.82, 0.25);

export interface GroundPoint extends Vector2D {
  y: number;
}

export interface MutableEngineRuntimeState {
  localEntityId: number | null;
  localTargetMove: Vector2D | null;
  localPath: Vector2D[] | null;
  localDash: DashMotionState | null;
  recentLocalDash: { targetPos: Vector2D; completedAtMs: number } | null;
  localCast: CastHudState | null;
  localSpells: ChampionSpellsSnapshot | null;
  localMana: { current: number; max: number } | null;
  localSpeed: number;
  heroAttackRange: number;
  localInventory: EntityInventorySlotSnapshot[];
  pendingCastTarget: PendingCastTarget | null;
  isAttackMoveMode: boolean;
  isRfcRangeActive: boolean;
  localCurseclawActive: boolean;
  inspectedEntityId: number | null;
  inputSeq: number;
  lastSentSeq: number;
  gameSpeedMultiplier: number;
  latestGameTimeSeconds: number;
  lastHudSyncSnap: EntitySnapshot | null;
}

export interface InputControllerDeps {
  canvas: HTMLCanvasElement;
  scene: Scene;
  camera: Camera;
  localTeam: 'blue' | 'red';
  heroYOffset: number;
  defaultMoveSpeed: number;
  entities: Map<number, EntityRenderState>;
  latestSnapshots: Map<number, EntitySnapshot>;
  shopMeshes: Map<'blue' | 'red', Mesh[]>;
  mapData: MapDefinition;
  navGrid: NavGrid;
  pathfinder: AStarPathfinder;
  state: MutableEngineRuntimeState;
  getLocalState: () => EntityRenderState | null;
  moveReticleSystem: MoveReticleSystem;
  hoverHighlightSystem: HoverHighlightSystem;
  attackRangeIndicator: AttackRangeIndicator;
  spellRangeIndicator: SpellRangeIndicator;
  predictionReconciler: PredictionReconciler;
  hudSync: HudSyncEmitter;
  emitItemHudUpdate: () => void;
  animationController?: EntityAnimationController;
  resolveHoverMeshes?: (target: EntityRenderState | null) => Mesh | Mesh[] | null;
  onShopToggleRequest?: () => void;
  onInspectedUnitUpdate?: (unit: EntitySnapshot | null) => void;
  audio?: {
    onMoveClick?: () => void;
    onAttackClick?: () => void;
    onInspect?: () => void;
    onCastBlocked?: () => void;
  };
}

const NETWORK_INPUT_INTERVAL_MS = 66;
const MIN_MOVE_DELTA_METERS = 0.5;

const SPELL_BINDING_ENTRIES: ReadonlyArray<{ action: RebindableAction; slot: CastableSpellSlot }> = [
  { action: 'spellQ', slot: 'Q' },
  { action: 'spellW', slot: 'W' },
  { action: 'spellE', slot: 'E' },
  { action: 'spellR', slot: 'R' },
  { action: 'spellD', slot: 'D' },
  { action: 'spellF', slot: 'F' },
];

const ITEM_BINDING_ACTIONS: readonly RebindableAction[] = [
  'item1',
  'item2',
  'item3',
  'item4',
  'item5',
  'item6',
];

const EMOTE_KEY_MAP: Readonly<Record<string, EmoteType>> = {
  Digit1: 'joke',
  Digit2: 'taunt',
  Digit3: 'dance',
  Digit4: 'laugh',
};

export class ClientInputController {
  private isRightClickHeld = false;
  private inputBlocked = false;
  private lastNetworkInputTime = 0;
  private lastSentTarget: Vector2D | null = null;
  private pointerHoverDirty = false;
  private hoveredSpellSlot: CastableSpellSlot | null = null;
  private lastAimPointerX = -1;
  private lastAimPointerY = -1;
  private lastAimChampX = Number.NaN;
  private lastAimChampZ = Number.NaN;
  private lastAimGroundPos: GroundPoint | null = null;
  private groundClickHandler: ((point: { x: number; y: number; z: number }) => boolean) | null = null;
  private readonly picker: TargetingPicker;
  private readonly castHandler: CastInputHandler;

  public readonly upgradeSpell: (slot: 'Q' | 'W' | 'E' | 'R') => void;
  public readonly previewSpellRange: (slot: CastableSpellSlot) => void;
  public readonly clearSpellRange: () => void;
  public readonly previewItemRange: (itemId: string) => void;
  public readonly clearItemRange: () => void;
  public readonly cancelPendingCastTarget: () => void;
  public readonly castSpell: (slot: CastableSpellSlot) => void;
  public readonly useItem: (slotIndex: number, fromHudClick?: boolean) => void;

  constructor(private readonly deps: InputControllerDeps) {
    this.picker = new TargetingPicker(deps);
    this.castHandler = new CastInputHandler({
      deps,
      picker: this.picker,
      sendCommand: this.sendCommand,
      isLocalActionBlocked: this.isLocalActionBlocked,
      syncCanvasCursor: (mode) => this.syncCanvasCursor(mode),
      markHoverDirty: () => {
        this.pointerHoverDirty = true;
      },
      stopRightClickHold: () => {
        this.isRightClickHeld = false;
      },
      setAimSnapshot: (groundPos, champPos) => {
        this.lastAimGroundPos = groundPos;
        if (champPos && champPos.x === -1 && champPos.z === -1) {
          this.lastAimPointerX = -1;
          this.lastAimPointerY = -1;
        } else if (champPos) {
          this.lastAimPointerX = deps.scene.pointerX;
          this.lastAimPointerY = deps.scene.pointerY;
          this.lastAimChampX = champPos.x;
          this.lastAimChampZ = champPos.z;
        }
      },
      setHoveredSpellSlot: (slot) => {
        this.hoveredSpellSlot = slot;
      },
      getHoveredSpellSlot: () => this.hoveredSpellSlot,
    });

    this.upgradeSpell = this.castHandler.upgradeSpell;
    this.previewSpellRange = this.castHandler.previewSpellRange;
    this.clearSpellRange = this.castHandler.clearSpellRange;
    this.previewItemRange = this.castHandler.previewItemRange;
    this.clearItemRange = this.castHandler.clearItemRange;
    this.cancelPendingCastTarget = this.castHandler.cancelPendingCastTarget;
    this.castSpell = this.castHandler.castSpell;
    this.useItem = this.castHandler.useItem;

    if (typeof Image !== 'undefined') {
      const defaultCursorImg = new Image();
      defaultCursorImg.src = '/hud/cursor_default.png';
      const attackCursorImg = new Image();
      attackCursorImg.src = '/hud/cursor_attack.png';
    }
    this.syncCanvasCursor('default');
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    window.addEventListener('keydown', this.onKeyDown, true);
    deps.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
  }

  private readonly sendCommand = (command: PlayerCommand): void => {
    const { state } = this.deps;
    state.lastSentSeq = state.inputSeq;
    gameClient.sendInput({ seq: state.inputSeq++, command });
  };

  private readonly isLocalActionBlocked = (
    localState: EntityRenderState | null,
    opts?: { allowCharmed?: boolean }
  ): boolean => {
    return Boolean(
      localState?.isDead ||
      (!opts?.allowCharmed && hasStatusBadge(localState?.statusEffects, 'charmed')) ||
      hasStatusBadge(localState?.statusEffects, 'stunned') ||
      hasStatusBadge(localState?.statusEffects, 'stasis') ||
      this.deps.state.localDash
    );
  };

  private readonly isLocalMovementBlocked = (localState: EntityRenderState | null): boolean => {
    return (
      this.isLocalActionBlocked(localState) ||
      hasStatusBadge(localState?.statusEffects, 'rooted')
    );
  };

  private syncCanvasCursor(mode: 'default' | 'attack' | 'item-target' | 'shop'): void {
    const { canvas } = this.deps;
    if (canvas.dataset.cursor !== mode) {
      canvas.dataset.cursor = mode;
    }
    if (canvas.style.cursor) {
      canvas.style.cursor = '';
    }
  }

  public setGroundClickHandler(
    handler: ((point: { x: number; y: number; z: number }) => boolean) | null
  ): void {
    this.groundClickHandler = handler;
  }

  public getIsRightClickHeld(): boolean {
    return this.isRightClickHeld;
  }

  public setIsRightClickHeld(held: boolean): void {
    this.isRightClickHeld = held;
  }

  public setInputBlocked(blocked: boolean): void {
    this.inputBlocked = blocked;
    if (blocked) {
      this.isRightClickHeld = false;
    }
  }

  public cancelTargetingOrAttackMove = (): boolean => {
    const { state, attackRangeIndicator } = this.deps;
    const hadTargeting = state.pendingCastTarget !== null || state.isAttackMoveMode;
    if (!hadTargeting) return false;

    this.cancelPendingCastTarget();
    if (state.isAttackMoveMode) {
      state.isAttackMoveMode = false;
      this.pointerHoverDirty = true;
      if (!state.isRfcRangeActive) {
        attackRangeIndicator.hide();
      }
      this.syncCanvasCursor('default');
    }
    return true;
  };

  public stepFrame(): void {
    const { scene, state, getLocalState, heroYOffset, spellRangeIndicator } = this.deps;

    if (this.pointerHoverDirty) {
      this.processPointerHover();
    }

    if (this.isRightClickHeld && !this.inputBlocked) {
      this.updateDestination(false);
    }

    if (state.pendingCastTarget !== null || this.hoveredSpellSlot !== null) {
      const localState = getLocalState();
      if (localState && !localState.isDead) {
        const champPos = {
          x: localState.mesh.position.x,
          y: localState.mesh.position.y - heroYOffset,
          z: localState.mesh.position.z,
        };
        if (
          this.lastAimPointerX !== scene.pointerX ||
          this.lastAimPointerY !== scene.pointerY ||
          this.lastAimChampX !== champPos.x ||
          this.lastAimChampZ !== champPos.z
        ) {
          this.lastAimPointerX = scene.pointerX;
          this.lastAimPointerY = scene.pointerY;
          this.lastAimChampX = champPos.x;
          this.lastAimChampZ = champPos.z;
          this.lastAimGroundPos = this.picker.pickGroundPosition();
        }
        spellRangeIndicator.update(champPos, this.lastAimGroundPos);
      } else if (state.pendingCastTarget) {
        this.cancelPendingCastTarget();
      } else {
        spellRangeIndicator.hide();
      }
    }
  }

  public pickGroundPosition(): GroundPoint | null {
    return this.picker.pickGroundPosition();
  }

  public dispatchMoveToPoint(target: GroundPoint, forceNetwork: boolean, showVisual: boolean): void {
    const { state, getLocalState, moveReticleSystem, scene, predictionReconciler, pathfinder } = this.deps;
    const localState = getLocalState();
    if (this.isLocalActionBlocked(localState)) return;
    if (this.isLocalMovementBlocked(localState)) {
      state.localTargetMove = null;
      state.localPath = null;
      return;
    }

    if (showVisual) {
      moveReticleSystem.spawn(target, scene, false);
      this.deps.audio?.onMoveClick?.();
    }

    const now = performance.now();
    const timeElapsed = now - this.lastNetworkInputTime >= NETWORK_INPUT_INTERVAL_MS;
    const distanceMoved = this.lastSentTarget ? distance2D(target, this.lastSentTarget) : Infinity;
    const shouldSend = forceNetwork || (timeElapsed && distanceMoved >= MIN_MOVE_DELTA_METERS);

    if (state.localCast) {
      if (shouldSend) {
        this.lastNetworkInputTime = now;
        this.lastSentTarget = target;
        this.sendCommand({ type: 'move', target });
      }
      return;
    }

    if (localState) {
      const distToSelf = distance2D(
        { x: localState.mesh.position.x, z: localState.mesh.position.z },
        target
      );
      if (distToSelf < 0.5) return;
    }

    if (shouldSend) {
      this.lastNetworkInputTime = now;
      this.lastSentTarget = target;
      if (CLIENT_SETTINGS.enableClientPrediction) {
        predictionReconciler.clearCompletedTarget();
        state.localTargetMove = target;
        if (localState) {
          const currentPos = { x: localState.mesh.position.x, z: localState.mesh.position.z };
          const computed = pathfinder.findPath(currentPos, target);
          state.localPath = computed.length > 0 ? computed : null;
        }
      }
      this.sendCommand({ type: 'move', target });
    }
  }

  public updateDestination(forceNetwork = false, showVisual = false): void {
    const target = this.picker.pickGroundPosition();
    if (!target) return;
    this.dispatchMoveToPoint(target, forceNetwork, showVisual);
  }

  private exitAttackMoveMode(markHoverDirty = false): void {
    const { state, attackRangeIndicator } = this.deps;
    if (!state.isAttackMoveMode) return;
    state.isAttackMoveMode = false;
    if (!state.isRfcRangeActive) {
      attackRangeIndicator.hide();
    }
    if (markHoverDirty) {
      this.pointerHoverDirty = true;
    }
  }

  public issueMinimapMove = (worldX: number, worldZ: number): void => {
    const { mapData } = this.deps;
    this.exitAttackMoveMode();
    const groundY = computeElevation(worldX, worldZ, mapData);
    this.dispatchMoveToPoint({ x: worldX, y: groundY, z: worldZ }, true, true);
  };

  public triggerRecall = (): void => {
    const { state, getLocalState } = this.deps;
    if (this.isLocalActionBlocked(getLocalState())) return;

    state.localTargetMove = null;
    state.localPath = null;
    this.isRightClickHeld = false;
    this.exitAttackMoveMode();
    this.sendCommand({ type: 'recall' });
  };

  private readonly onContextMenu = (e: MouseEvent): void => e.preventDefault();

  private readonly onBeforeUnload = (e: BeforeUnloadEvent): void => {
    e.preventDefault();
    e.returnValue = '';
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.inputBlocked || !e.code) return;
    const targetTag = e.target instanceof HTMLElement ? e.target.tagName : undefined;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') return;

    const { state, getLocalState, attackRangeIndicator, onShopToggleRequest } = this.deps;
    const bindings = getClientSettings().keybinds.bindings;

    if (bindings.shop && e.code === bindings.shop && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      onShopToggleRequest?.();
      return;
    }

    const localState = getLocalState();
    if (e.ctrlKey && !e.altKey && e.code in EMOTE_KEY_MAP) {
      e.preventDefault();
      if (localState && !this.isLocalActionBlocked(localState)) {
        state.localTargetMove = null;
        state.localPath = null;
        this.isRightClickHeld = false;
        this.sendCommand({ type: 'emote', emote: EMOTE_KEY_MAP[e.code]! });
      }
      return;
    }

    if (!e.ctrlKey && !e.altKey) {
      const itemIdx = ITEM_BINDING_ACTIONS.findIndex((action) => bindings[action] === e.code);
      if (itemIdx !== -1) {
        e.preventDefault();
        this.useItem(itemIdx, false);
        return;
      }
    }

    const matchedSpell = SPELL_BINDING_ENTRIES.find((entry) => bindings[entry.action] === e.code);
    if (matchedSpell) {
      if (localState?.isDead) return;
      if (e.ctrlKey || e.altKey) {
        if (matchedSpell.slot !== 'D' && matchedSpell.slot !== 'F') {
          e.preventDefault();
          this.upgradeSpell(matchedSpell.slot);
        }
      } else {
        this.castSpell(matchedSpell.slot);
      }
      return;
    }

    if (bindings.recall && e.code === bindings.recall && !e.ctrlKey && !e.altKey) {
      if (localState?.isDead || hasStatusBadge(localState?.statusEffects, 'charmed')) return;
      this.triggerRecall();
      return;
    }

    if (bindings.stop && e.code === bindings.stop && !e.ctrlKey && !e.altKey) {
      if (this.isLocalActionBlocked(localState)) return;
      state.localTargetMove = null;
      state.localPath = null;
      this.isRightClickHeld = false;
      this.exitAttackMoveMode();
      this.sendCommand({ type: 'stop' });
      return;
    }

    if (bindings.attackMove && e.code === bindings.attackMove && !e.ctrlKey && !e.altKey) {
      if (localState?.isDead) return;
      this.cancelPendingCastTarget();
      state.isAttackMoveMode = !state.isAttackMoveMode;
      this.syncCanvasCursor(state.isAttackMoveMode ? 'attack' : 'default');
      this.pointerHoverDirty = true;
      if (state.isAttackMoveMode) {
        if (localState) {
          attackRangeIndicator.show(state.heroAttackRange, {
            x: localState.mesh.position.x,
            y: localState.mesh.position.y - this.deps.heroYOffset,
            z: localState.mesh.position.z,
          });
        } else {
          attackRangeIndicator.show(state.heroAttackRange);
        }
      } else if (!state.isRfcRangeActive) {
        attackRangeIndicator.hide();
      }
    }
  };

  private handlePendingCastClick(localState: EntityRenderState | null): void {
    const { state } = this.deps;
    const pending = state.pendingCastTarget!;
    const castSpec = this.castHandler.resolveActivePendingCastSpec();
    if (!localState || !castSpec) {
      this.cancelPendingCastTarget();
      return;
    }

    if (pending.kind === 'spell') {
      if (this.isLocalActionBlocked(localState)) {
        this.cancelPendingCastTarget();
        return;
      }
      if (castSpec.targetMode === 'ground') {
        const groundPos = this.picker.pickGroundPosition();
        if (!groundPos) return;
        this.cancelPendingCastTarget();
        this.castHandler.executeSpellCast(pending.slot, localState, groundPos, null);
        return;
      }
      const target = this.picker.pickCastUnitTarget(castSpec);
      if (!target) return;
      this.cancelPendingCastTarget();
      this.castHandler.executeSpellCast(pending.slot, localState, null, target);
      return;
    }

    const slot = state.localInventory.find((s) => s.slotIndex === pending.slotIndex);
    const active = slot ? resolveEffectiveMechanics(slot.itemId, ITEM_MECHANICS_BY_ID)?.active : undefined;
    if (!active || (localState.isDead && !active.usableWhileDead) || hasStatusBadge(localState.statusEffects, 'stasis')) {
      this.cancelPendingCastTarget();
      return;
    }

    if (castSpec.targetMode === 'ground') {
      const groundPos = this.picker.pickGroundPosition();
      if (!groundPos) return;
      this.cancelPendingCastTarget();
      this.castHandler.executeItemCast(pending.slotIndex, { x: groundPos.x, z: groundPos.z });
    } else if (castSpec.targetMode === 'ally_or_self') {
      const ally = this.picker.pickCastUnitTarget(castSpec) ?? localState;
      this.cancelPendingCastTarget();
      this.castHandler.executeItemCast(pending.slotIndex, undefined, ally.id);
    } else {
      const target = this.picker.pickCastUnitTarget(castSpec);
      if (!target) return;
      this.cancelPendingCastTarget();
      this.castHandler.executeItemCast(pending.slotIndex, undefined, target.id);
    }
  }

  private handleInspectClick(): void {
    const { scene, entities, latestSnapshots, state, hudSync, onInspectedUnitUpdate } = this.deps;
    const pickResult = scene.pick(
      scene.pointerX,
      scene.pointerY,
      (mesh) => mesh.isPickable && typeof mesh.metadata?.entityId === 'number'
    );
    const rawEntityId = pickResult.hit ? pickResult.pickedMesh?.metadata?.entityId : undefined;
    let pickedId = typeof rawEntityId === 'number' ? rawEntityId : undefined;

    if (pickedId === undefined) {
      const groundPt = this.picker.pickGroundPosition();
      if (groundPt) {
        let bestDist = Infinity;
        for (const candidate of entities.values()) {
          const snap = latestSnapshots.get(candidate.id);
          if (!isSnapshotInspectable(snap)) continue;
          const hitRadius = Math.max(
            getEntityHitboxRadiusByType(candidate.entityType ?? 'champion', resolveEntitySubType(candidate)),
            candidate.entityType === 'objective' ? 2.2 : 1.3
          );
          const pos = candidate.entityType === 'objective' ? candidate.targetPos : candidate.mesh.position;
          const d = distance2D(groundPt, { x: pos.x, z: pos.z });
          if (d <= hitRadius && d < bestDist) {
            bestDist = d;
            pickedId = candidate.id;
          }
        }
      }
    }

    if (pickedId !== undefined) {
      const snap = latestSnapshots.get(pickedId) ?? null;
      if (isSnapshotInspectable(snap)) {
        state.inspectedEntityId = pickedId;
        this.deps.audio?.onInspect?.();
        hudSync.emitInspectedUnit(snap, onInspectedUnitUpdate);
        return;
      }
    }
    if (state.inspectedEntityId !== null) {
      state.inspectedEntityId = null;
      hudSync.emitInspectedUnit(null, onInspectedUnitUpdate);
    }
  }

  private handleAttackMoveClick(localState: EntityRenderState | null): void {
    const { scene, entities, state, moveReticleSystem, pathfinder } = this.deps;
    this.exitAttackMoveMode(true);
    const clickPos = this.picker.pickGroundPosition();
    if (!clickPos || !localState) return;

    const heroPos = { x: localState.mesh.position.x, z: localState.mesh.position.z };
    let bestTarget: EntityRenderState | null = null;
    let bestDistToClick = Infinity;

    for (const enemy of entities.values()) {
      if (!this.picker.isEnemyAttackTarget(enemy)) {
        continue;
      }

      const enemyPos = { x: enemy.mesh.position.x, z: enemy.mesh.position.z };
      const distToHero = distance2D(heroPos, enemyPos);
      const targetHitbox = getEntityHitboxRadiusByType(
        enemy.entityType ?? 'champion',
        resolveEntitySubType(enemy)
      );

      if (distToHero <= state.heroAttackRange + targetHitbox) {
        const distToClick = distance2D(clickPos, enemyPos);
        if (distToClick < bestDistToClick) {
          bestDistToClick = distToClick;
          bestTarget = enemy;
        }
      }
    }

    if (bestTarget) {
      if (!state.localCast) {
        state.localTargetMove = null;
        state.localPath = null;
      }
      moveReticleSystem.spawn(this.picker.getAttackReticleGroundPosition(bestTarget), scene, true);
      this.deps.audio?.onAttackClick?.();
      this.sendCommand({ type: 'attack', targetEntityId: bestTarget.id });
    } else {
      moveReticleSystem.spawn(clickPos, scene, false);
      this.deps.audio?.onMoveClick?.();
      this.lastNetworkInputTime = performance.now();
      this.lastSentTarget = clickPos;
      if (this.isLocalMovementBlocked(localState)) {
        state.localTargetMove = null;
        state.localPath = null;
      } else if (CLIENT_SETTINGS.enableClientPrediction && !state.localCast) {
        state.localTargetMove = clickPos;
        const computed = pathfinder.findPath(heroPos, clickPos);
        state.localPath = computed.length > 0 ? computed : null;
      }
      this.sendCommand({ type: 'move', target: clickPos });
    }
  }

  private readonly onPointerDown = (evt: PointerEvent): void => {
    if (this.inputBlocked) return;
    const { scene, state, getLocalState, moveReticleSystem, onShopToggleRequest } = this.deps;

    if (evt.button === 0 && this.groundClickHandler) {
      const clickPos = this.picker.pickGroundPosition();
      if (clickPos && this.groundClickHandler(clickPos)) {
        evt.preventDefault();
        return;
      }
    }

    const localState = getLocalState();

    if (evt.button === 0 && state.pendingCastTarget !== null) {
      evt.preventDefault();
      this.handlePendingCastClick(localState);
      return;
    }

    if (evt.button === 0 && !state.isAttackMoveMode && this.picker.isPointerOnAlliedShop()) {
      evt.preventDefault();
      onShopToggleRequest?.();
      return;
    }

    if (evt.button === 0 && !state.isAttackMoveMode) {
      this.handleInspectClick();
      return;
    }

    if (evt.button === 2 && state.pendingCastTarget !== null) {
      this.cancelPendingCastTarget();
      return;
    }

    if (this.isLocalActionBlocked(localState)) {
      this.isRightClickHeld = false;
      return;
    }

    if (evt.button === 0 && state.isAttackMoveMode) {
      evt.preventDefault();
      this.handleAttackMoveClick(localState);
      return;
    }

    if (evt.button === 2) {
      this.exitAttackMoveMode(true);

      const combatTarget = this.picker.pickCombatTarget();
      if (combatTarget) {
        this.isRightClickHeld = false;
        if (!state.localCast) {
          state.localTargetMove = null;
          state.localPath = null;
        }
        moveReticleSystem.spawn(this.picker.getAttackReticleGroundPosition(combatTarget), scene, true);
        this.deps.audio?.onAttackClick?.();
        this.sendCommand({ type: 'attack', targetEntityId: combatTarget.id });
        return;
      }

      this.isRightClickHeld = true;
      this.updateDestination(true, true);
    }
  };

  private processPointerHover(): void {
    this.pointerHoverDirty = false;
    const {
      shopMeshes,
      localTeam,
      state,
      getLocalState,
      hoverHighlightSystem,
      resolveHoverMeshes,
    } = this.deps;
    const localState = getLocalState();

    if (localState?.isDead) {
      this.isRightClickHeld = false;
      resolveHoverMeshes?.(null);
      hoverHighlightSystem.setHoveredMesh(null);
      this.syncCanvasCursor(state.pendingCastTarget !== null ? 'item-target' : 'default');
      return;
    }

    const isHoveringShop = this.picker.isPointerOnAlliedShop();

    const hasPendingTarget = state.pendingCastTarget !== null;
    const pendingSpec = hasPendingTarget ? this.castHandler.resolveActivePendingCastSpec() : null;
    let cursorMode: 'default' | 'attack' | 'item-target' | 'shop' =
      hasPendingTarget
        ? 'item-target'
        : state.isAttackMoveMode
          ? 'attack'
          : 'default';

    if (isHoveringShop) {
      resolveHoverMeshes?.(null);
      const meshes = shopMeshes.get(localTeam);
      hoverHighlightSystem.setHoveredMesh(
        meshes && meshes.length > 0 ? meshes : null,
        SHOP_HOVER_HIGHLIGHT_COLOR
      );
      if (!hasPendingTarget && !state.isAttackMoveMode) {
        cursorMode = 'shop';
      }
    } else {
      const hoveredTarget = pendingSpec
        ? this.picker.pickCastUnitTarget(pendingSpec)
        : this.picker.pickCombatTarget();
      const highlightMeshes = resolveHoverMeshes
        ? resolveHoverMeshes(hoveredTarget)
        : hoveredTarget
          ? (hoveredTarget.meshes && hoveredTarget.meshes.length > 0 ? hoveredTarget.meshes : hoveredTarget.mesh)
          : null;
      hoverHighlightSystem.setHoveredMesh(highlightMeshes);
      if (hoveredTarget && !hasPendingTarget) {
        cursorMode = 'attack';
      }
    }

    this.syncCanvasCursor(cursorMode);
  }

  private readonly onPointerMove = (): void => {
    this.pointerHoverDirty = true;
  };

  private readonly onPointerUp = (evt: PointerEvent): void => {
    if (evt.button === 2) {
      this.isRightClickHeld = false;
    }
  };

  public dispose(): void {
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    window.removeEventListener('keydown', this.onKeyDown, true);
    this.deps.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
  }
}
