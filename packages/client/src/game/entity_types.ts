import { Material, Mesh, TransformNode, Vector3 } from '@babylonjs/core';
import {
  EntityAnimationTrigger,
  EntitySnapshot,
  EntityStats,
  EntityStatusEffects,
  HARVEST_VALLEY_OBJECTIVES,
} from '@zoonexus/shared';
import { DashMotionState } from './animation/dash_jump_arc';
import { InstantiatedWheelNode } from './animation/unit_model_loader';

/** Squared distance beyond which unit animations and shadows are culled. */
export const ENTITY_ANIM_CULL_DIST_SQ = 44 * 44;

/** Resolves the subtype key used by `getEntityWorldMetrics` for any entity or snapshot. */
export function resolveEntitySubType(entity: {
  entityType?: string;
  objectiveId?: string;
  minionType?: string;
  monsterType?: string;
}): string | undefined {
  if ((entity.entityType ?? 'champion') === 'objective' && entity.objectiveId) {
    return HARVEST_VALLEY_OBJECTIVES[entity.objectiveId]?.type ?? entity.objectiveId;
  }
  return entity.minionType ?? entity.monsterType;
}

export interface PickupVisualHandles {
  carrotPivot: TransformNode;
  ownerArrowRoot?: TransformNode;
  setOwnerHighlight: (isOwner: boolean) => void;
}

export interface EntityRenderState {
  id: number;
  mesh: Mesh;
  meshes?: Mesh[];
  baseScaling?: Vector3;
  pickupVisuals?: PickupVisualHandles;
  isPickupOwner?: boolean;
  baseMaterial?: Material | null;
  meshBaseMaterials?: Map<Mesh, Material | null>;
  isGoldStasis?: boolean;
  team: 'blue' | 'red' | 'neutral';
  targetPos: { x: number; y: number; z: number };
  isLocal: boolean;
  entityType?:
    | 'champion'
    | 'objective'
    | 'projectile'
    | 'minion'
    | 'altar'
    | 'monster'
    | 'relic'
    | 'trap'
    | 'pickup';
  championId?: string;
  minionType?: 'melee' | 'ranged' | 'siege';
  monsterType?: string;
  idleYawRad?: number;
  objectiveId?: string;
  altarId?: string;
  altarState?: EntitySnapshot['altarState'];
  altarProgress?: number;
  altarCapturingTeam?: 'blue' | 'red' | null;
  controllingTeam?: EntitySnapshot['controllingTeam'];
  relicState?: EntitySnapshot['relicState'];
  relicRespawnSec?: number;
  isActive?: boolean;
  isDead?: boolean;
  isPracticeDummy?: boolean;
  untargetable?: boolean;
  isFogged?: boolean;
  lastKnownHealth?: { current: number; max: number };
  lastKnownShield?: { current: number; max: number };
  lastKnownStats?: EntityStats;
  isEmpowered?: boolean;
  targetEntityId?: number;
  muzzleNode?: TransformNode;
  socketNodes?: Record<string, TransformNode>;
  wheelNodes?: InstantiatedWheelNode[];
  deployableKind?: EntitySnapshot['deployableKind'];
  isArmed?: boolean;
  ownerEntityId?: number;
  radius?: number;
  statusEffects?: EntityStatusEffects;
  isCurseclawActive?: boolean;
  dash?: DashMotionState;
  disposeVisual?: () => void;
  lastVisualPos?: { x: number; z: number };
  actionAnchorPos?: { x: number; z: number };
  serverHasTargetMove?: boolean;
  isCasting?: boolean;
  suppressedServerAnim?: { trigger: EntityAnimationTrigger; untilMs: number };
  stopMoveGraceSec?: number;
  wasDead?: boolean;
  meshesCulled?: boolean;
  hadActiveStatusVfx?: boolean;
  hadDashTrail?: boolean;
  lastMetaKey?: number;
}
