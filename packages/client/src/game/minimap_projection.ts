import { Box2D, Vector2D } from '@zoonexus/shared';
import { MinimapProjection } from './minimap_types';

export function computeMinimapProjection(
  worldBounds: Box2D,
  canvasWidth: number,
  canvasHeight: number,
  padding = 6
): MinimapProjection {
  const worldWidth = Math.max(1, worldBounds.max.x - worldBounds.min.x);
  const worldDepth = Math.max(1, worldBounds.max.z - worldBounds.min.z);
  const innerW = Math.max(1, canvasWidth - padding * 2);
  const innerH = Math.max(1, canvasHeight - padding * 2);

  const scale = Math.min(innerW / worldWidth, innerH / worldDepth);
  const drawnW = worldWidth * scale;
  const drawnH = worldDepth * scale;

  return {
    canvasWidth,
    canvasHeight,
    padding,
    worldBounds,
    scale,
    offsetX: padding + (innerW - drawnW) * 0.5,
    offsetY: padding + (innerH - drawnH) * 0.5,
  };
}

export function worldToMinimap(
  worldX: number,
  worldZ: number,
  projection: MinimapProjection
): { px: number; py: number } {
  return {
    px: projection.offsetX + (worldX - projection.worldBounds.min.x) * projection.scale,
    py: projection.offsetY + (projection.worldBounds.max.z - worldZ) * projection.scale,
  };
}

export function minimapToWorld(
  px: number,
  py: number,
  projection: MinimapProjection
): Vector2D {
  const rawX = projection.worldBounds.min.x + (px - projection.offsetX) / projection.scale;
  const rawZ = projection.worldBounds.max.z - (py - projection.offsetY) / projection.scale;

  return {
    x: Math.max(projection.worldBounds.min.x, Math.min(projection.worldBounds.max.x, rawX)),
    z: Math.max(projection.worldBounds.min.z, Math.min(projection.worldBounds.max.z, rawZ)),
  };
}

/**
 * Converts top-down ImageData row index to South-to-North world grid row index.
 */
export function fogMaskRowToWorldRow(imageRow: number, rows: number): number {
  return Math.max(0, Math.min(rows - 1, rows - 1 - imageRow));
}
