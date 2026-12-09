import { Scene } from '@babylonjs/core';
import { Vector2D } from '@zoonexus/shared';
import { MobaCameraController } from './camera';
import { EntityRenderState } from './entity_types';
import { FogOfWarRenderer } from './fog_of_war_renderer';
import { MinimapEntityMarker, MinimapFrameData } from './minimap_types';

export interface MinimapFrameScratch {
  markerPool: MinimapEntityMarker[];
  markers: MinimapEntityMarker[];
  plannedPath: Vector2D[];
  heroPos: Vector2D;
  frame: MinimapFrameData;
}

export function createMinimapFrameScratch(localTeam: 'blue' | 'red'): MinimapFrameScratch {
  const markers: MinimapEntityMarker[] = [];
  return {
    markerPool: [],
    markers,
    plannedPath: [],
    heroPos: { x: 0, z: 0 },
    frame: {
      gameTimeSeconds: 0,
      localTeam,
      entities: markers,
      cameraFootprint: [],
      fogMask: null,
      plannedPath: undefined,
    },
  };
}

export function buildMinimapFrame(params: {
  entities: ReadonlyMap<number, EntityRenderState>;
  localEntityId: number | null;
  localTeam: 'blue' | 'red';
  gameTimeSeconds: number;
  localDash: { targetPos: Vector2D; speed: number } | null;
  localPath: Vector2D[] | null;
  localTargetMove: Vector2D | null;
  cameraController: MobaCameraController;
  scene: Scene;
  fowRenderer: FogOfWarRenderer | null;
  scratch?: MinimapFrameScratch;
}): MinimapFrameData {
  const {
    entities,
    localEntityId,
    localTeam,
    gameTimeSeconds,
    localDash,
    localPath,
    localTargetMove,
    cameraController,
    scene,
    fowRenderer,
    scratch,
  } = params;

  const markers: MinimapEntityMarker[] = scratch ? scratch.markers : [];
  markers.length = 0;
  let markerCount = 0;

  for (const state of entities.values()) {
    const entityType = state.entityType ?? 'champion';
    if (entityType === 'projectile' || entityType === 'trap' || entityType === 'pickup') continue;
    const pos = entityType === 'objective' ? state.targetPos : state.mesh.position;
    const isHiddenInBush =
      entityType === 'champion' &&
      !state.isDead &&
      Boolean(state.statusEffects?.isInBush && !state.statusEffects?.isRevealedInBush);
    const isLocal = state.isLocal || (localEntityId !== null && state.id === localEntityId);

    let marker = scratch ? scratch.markerPool[markerCount] : undefined;
    if (!marker) {
      marker = {
        id: state.id,
        entityType,
        team: state.team,
        x: pos.x,
        z: pos.z,
        isDead: Boolean(state.isDead),
        isFogged: Boolean(state.isFogged),
        isLocal,
        championId: state.championId,
        isHiddenInBush,
        objectiveId: state.objectiveId,
        altarState: state.altarState,
        altarProgress: state.altarProgress,
        altarCapturingTeam: state.altarCapturingTeam,
        controllingTeam: state.controllingTeam,
        relicState: state.relicState,
        relicRespawnSec: state.relicRespawnSec,
        monsterType: state.monsterType,
      };
      if (scratch) scratch.markerPool.push(marker);
    } else {
      marker.id = state.id;
      marker.entityType = entityType;
      marker.team = state.team;
      marker.x = pos.x;
      marker.z = pos.z;
      marker.isDead = Boolean(state.isDead);
      marker.isFogged = Boolean(state.isFogged);
      marker.isLocal = isLocal;
      marker.championId = state.championId;
      marker.isHiddenInBush = isHiddenInBush;
      marker.objectiveId = state.objectiveId;
      marker.altarState = state.altarState;
      marker.altarProgress = state.altarProgress;
      marker.altarCapturingTeam = state.altarCapturingTeam;
      marker.controllingTeam = state.controllingTeam;
      marker.relicState = state.relicState;
      marker.relicRespawnSec = state.relicRespawnSec;
      marker.monsterType = state.monsterType;
    }
    markers.push(marker);
    markerCount++;
  }

  let plannedPath: Vector2D[] | undefined;
  const localHero = localEntityId !== null ? entities.get(localEntityId) : undefined;
  if (localHero && !localHero.isDead && !localDash) {
    if (scratch) {
      scratch.heroPos.x = localHero.mesh.position.x;
      scratch.heroPos.z = localHero.mesh.position.z;
      if (localPath && localPath.length > 0) {
        scratch.plannedPath.length = 0;
        scratch.plannedPath.push(scratch.heroPos);
        for (let i = 0; i < localPath.length; i++) scratch.plannedPath.push(localPath[i]!);
        plannedPath = scratch.plannedPath;
      } else if (localTargetMove) {
        scratch.plannedPath.length = 0;
        scratch.plannedPath.push(scratch.heroPos, localTargetMove);
        plannedPath = scratch.plannedPath;
      }
    } else {
      const heroPos = { x: localHero.mesh.position.x, z: localHero.mesh.position.z };
      if (localPath && localPath.length > 0) {
        plannedPath = [heroPos, ...localPath];
      } else if (localTargetMove) {
        plannedPath = [heroPos, localTargetMove];
      }
    }
  }

  const cameraFootprint = cameraController.getGroundFootprintXZ(scene);
  const fogMask = fowRenderer ? fowRenderer.getMaskSnapshot() : null;

  if (scratch) {
    scratch.frame.gameTimeSeconds = gameTimeSeconds;
    scratch.frame.localTeam = localTeam;
    scratch.frame.entities = markers;
    scratch.frame.cameraFootprint = cameraFootprint;
    scratch.frame.fogMask = fogMask;
    scratch.frame.plannedPath = plannedPath;
    return scratch.frame;
  }

  return {
    gameTimeSeconds,
    localTeam,
    entities: markers,
    cameraFootprint,
    fogMask,
    plannedPath,
  };
}
