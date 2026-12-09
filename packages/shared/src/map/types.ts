import { Vector2D } from '../math/vector2d';
import { Box2D } from '../math/collision2d';

export type Polygon2D = Vector2D[];

export interface RampDefinition {
  id: string;
  polygon: Polygon2D;     // 2D footprint of the ramp
  floorStart: number;     // e.g. 1
  floorEnd: number;       // e.g. 2 or 3
  entryPointA: Vector2D;  // Low end
  entryPointB: Vector2D;  // High end
  heightStart: number;    // e.g. 0
  heightEnd: number;      // e.g. 3 or 6
}

export interface SpawnPoint {
  id: string;
  team: 'blue' | 'red' | 'neutral';
  position: Vector2D;
  floor: number;
  height: number;
}

export interface MapPlatform {
  id: string;
  floor: number;
  polygon: Polygon2D;
  height: number;
}

export type LandmarkType =
  | 'fountain'
  | 'nexus'
  | 'inhibitor'
  | 'turret'
  | 'altar'
  | 'relic'
  | 'vilemaw'
  | 'monster_camp'
  | 'bush';

export interface LandmarkDefinition {
  id: string;
  name: string;
  type: LandmarkType;
  team: 'blue' | 'red' | 'neutral';
  position: Vector2D;
  polygon?: Polygon2D;
  height: number;
  radius: number;
  collisionRadius?: number;
  destroyed?: boolean;
  colorHex: string;
}

export const BLOCKING_OBJECTIVE_TYPES: ReadonlySet<LandmarkType> = new Set([
  'turret',
  'inhibitor',
  'nexus',
]);

export function isBlockingObjective(landmark: LandmarkDefinition): boolean {
  if (landmark.destroyed) return false;
  return BLOCKING_OBJECTIVE_TYPES.has(landmark.type);
}

export function getLandmarkCollisionRadius(landmark: LandmarkDefinition): number {
  return landmark.collisionRadius ?? landmark.radius;
}

export interface MapDefinition {
  id: string;
  name: string;
  bounds: Box2D;
  platforms: MapPlatform[];
  ramps: RampDefinition[];
  staticObstacles: Polygon2D[];
  spawns: SpawnPoint[];
  landmarks: LandmarkDefinition[];
}

export interface IMapProvider {
  loadMap(mapId: string): Promise<MapDefinition>;
}
