import { Box2D, EntitySnapshot, Vector2D } from '@zoonexus/shared';

export interface MinimapProjection {
  canvasWidth: number;
  canvasHeight: number;
  padding: number;
  worldBounds: Box2D;
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface MinimapFogMaskData {
  cols: number;
  rows: number;
  boundsMinX: number;
  boundsMinZ: number;
  gridWidthMeters: number;
  gridDepthMeters: number;
  data: Uint8Array;
  version: number;
}

export interface MinimapEntityMarker {
  id: number;
  entityType: NonNullable<EntitySnapshot['entityType']>;
  team: 'blue' | 'red' | 'neutral';
  x: number;
  z: number;
  isDead: boolean;
  isFogged: boolean;
  isLocal: boolean;
  championId?: string;
  isHiddenInBush?: boolean;
  objectiveId?: string;
  altarState?: EntitySnapshot['altarState'];
  altarProgress?: number;
  altarCapturingTeam?: 'blue' | 'red' | null;
  controllingTeam?: EntitySnapshot['controllingTeam'];
  relicState?: EntitySnapshot['relicState'];
  relicRespawnSec?: number;
  monsterType?: string;
}

export interface MinimapCampMarkerState {
  campId: string;
  x: number;
  z: number;
  isBoss: boolean;
  status: 'unspawned' | 'alive' | 'cleared';
  hasVisibleMonsters: boolean;
  respawnRemainingSec?: number;
}

export interface MinimapFrameData {
  gameTimeSeconds: number;
  localTeam: 'blue' | 'red';
  entities: readonly MinimapEntityMarker[];
  cameraFootprint: readonly Vector2D[];
  fogMask: MinimapFogMaskData | null;
  plannedPath?: readonly Vector2D[];
}
