import { Vector2D } from '../math/vector2d';
import { Box2D, isPointInPolygon2D } from '../math/collision2d';
import { LandmarkDefinition, MapDefinition, Polygon2D, isBlockingObjective, getLandmarkCollisionRadius } from '../map/types';

export interface NavGridOptions {
  cellSize?: number;
  agentRadius?: number;
}

export class NavGrid {
  public readonly bounds: Box2D;
  public readonly cellSize: number;
  public readonly agentRadius: number;
  public readonly width: number;
  public readonly height: number;

  private staticMask: Uint8Array;
  private dynamicGrid: Uint8Array;

  constructor(map: MapDefinition, options: NavGridOptions = {}) {
    this.bounds = map.bounds;
    this.cellSize = options.cellSize ?? 0.5;
    this.agentRadius = options.agentRadius ?? 0.95;

    const spanX = Math.max(1, this.bounds.max.x - this.bounds.min.x);
    const spanZ = Math.max(1, this.bounds.max.z - this.bounds.min.z);

    this.width = Math.ceil(spanX / this.cellSize) + 1;
    this.height = Math.ceil(spanZ / this.cellSize) + 1;

    const totalCells = this.width * this.height;
    this.staticMask = new Uint8Array(totalCells);
    this.dynamicGrid = new Uint8Array(totalCells);

    this.bakeStaticObstacles(map.staticObstacles);
    this.updateLandmarks(map.landmarks ?? []);
  }

  public worldToCell(x: number, z: number): { col: number; row: number } {
    return {
      col: Math.floor((x - this.bounds.min.x) / this.cellSize),
      row: Math.floor((z - this.bounds.min.z) / this.cellSize),
    };
  }

  public cellToWorld(col: number, row: number): Vector2D {
    return {
      x: this.bounds.min.x + (col + 0.5) * this.cellSize,
      z: this.bounds.min.z + (row + 0.5) * this.cellSize,
    };
  }

  public inBounds(col: number, row: number): boolean {
    return col >= 0 && col < this.width && row >= 0 && row < this.height;
  }

  public getIndex(col: number, row: number): number {
    return row * this.width + col;
  }

  public isCellWalkable(col: number, row: number): boolean {
    if (!this.inBounds(col, row)) return false;
    return this.dynamicGrid[this.getIndex(col, row)] === 0;
  }

  public isWalkable(x: number, z: number): boolean {
    const { col, row } = this.worldToCell(x, z);
    return this.isCellWalkable(col, row);
  }

  public updateLandmarks(landmarks: LandmarkDefinition[]): void {
    // Reset dynamic grid from static mask
    this.dynamicGrid.set(this.staticMask);

    for (const lm of landmarks) {
      if (!isBlockingObjective(lm)) continue;
      const totalR = getLandmarkCollisionRadius(lm) + this.agentRadius;
      this.stampCircle(lm.position, totalR, true);
    }
  }

  private bakeStaticObstacles(obstacles: Polygon2D[]): void {
    const r = this.agentRadius;
    const rSq = r * r;

    for (const poly of obstacles) {
      if (poly.length < 3) continue;

      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;

      for (const p of poly) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }

      const startCell = this.worldToCell(minX - r, minZ - r);
      const endCell = this.worldToCell(maxX + r, maxZ + r);

      const minCol = Math.max(0, startCell.col);
      const maxCol = Math.min(this.width - 1, endCell.col);
      const minRow = Math.max(0, startCell.row);
      const maxRow = Math.min(this.height - 1, endCell.row);

      const n = poly.length;

      for (let row = minRow; row <= maxRow; row++) {
        for (let col = minCol; col <= maxCol; col++) {
          const idx = this.getIndex(col, row);
          if (this.staticMask[idx] === 1) continue;

          const pt = this.cellToWorld(col, row);

          if (isPointInPolygon2D(pt, poly)) {
            this.staticMask[idx] = 1;
            continue;
          }

          // Check distance to each polygon edge
          let blocked = false;
          for (let i = 0; i < n; i++) {
            const a = poly[i]!;
            const b = poly[(i + 1) % n]!;
            const abX = b.x - a.x;
            const abZ = b.z - a.z;
            const lenSq = abX * abX + abZ * abZ;
            if (lenSq === 0) continue;

            const apX = pt.x - a.x;
            const apZ = pt.z - a.z;
            const t = Math.max(0, Math.min(1, (apX * abX + apZ * abZ) / lenSq));
            const qX = a.x + t * abX;
            const qZ = a.z + t * abZ;

            const dX = pt.x - qX;
            const dZ = pt.z - qZ;
            if (dX * dX + dZ * dZ <= rSq) {
              blocked = true;
              break;
            }
          }

          if (blocked) {
            this.staticMask[idx] = 1;
          }
        }
      }
    }
  }

  private stampCircle(center: Vector2D, radius: number, blocked: boolean): void {
    const val = blocked ? 1 : 0;
    const rSq = radius * radius;
    const minCell = this.worldToCell(center.x - radius, center.z - radius);
    const maxCell = this.worldToCell(center.x + radius, center.z + radius);

    const minCol = Math.max(0, minCell.col);
    const maxCol = Math.min(this.width - 1, maxCell.col);
    const minRow = Math.max(0, minCell.row);
    const maxRow = Math.min(this.height - 1, maxCell.row);

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const pt = this.cellToWorld(col, row);
        const dX = pt.x - center.x;
        const dZ = pt.z - center.z;
        if (dX * dX + dZ * dZ <= rSq) {
          this.dynamicGrid[this.getIndex(col, row)] = val;
        }
      }
    }
  }

  public findNearestWalkable(target: Vector2D, maxSearchDistance = 50): Vector2D {
    // Clamp to valid map bounds first
    const clampedTarget = {
      x: Math.max(this.bounds.min.x + this.agentRadius, Math.min(this.bounds.max.x - this.agentRadius, target.x)),
      z: Math.max(this.bounds.min.z + this.agentRadius, Math.min(this.bounds.max.z - this.agentRadius, target.z)),
    };

    if (this.isWalkable(clampedTarget.x, clampedTarget.z)) {
      return clampedTarget;
    }

    const startCell = this.worldToCell(clampedTarget.x, clampedTarget.z);
    const maxRings = Math.ceil(maxSearchDistance / this.cellSize);

    for (let ring = 1; ring <= maxRings; ring++) {
      let closestPt: Vector2D | null = null;
      let minDistanceSq = Infinity;

      for (let dRow = -ring; dRow <= ring; dRow++) {
        for (let dCol = -ring; dCol <= ring; dCol++) {
          if (Math.abs(dRow) !== ring && Math.abs(dCol) !== ring) continue;

          const c = startCell.col + dCol;
          const r = startCell.row + dRow;
          if (this.isCellWalkable(c, r)) {
            const pt = this.cellToWorld(c, r);
            const distSq = (pt.x - clampedTarget.x) ** 2 + (pt.z - clampedTarget.z) ** 2;
            if (distSq < minDistanceSq) {
              minDistanceSq = distSq;
              closestPt = pt;
            }
          }
        }
      }

      if (closestPt) {
        return closestPt;
      }
    }

    return clampedTarget;
  }

  public hasLineOfSight(start: Vector2D, target: Vector2D): boolean {
    const dx = target.x - start.x;
    const dz = target.z - start.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 1e-4) return true;

    const stepDist = this.cellSize * 0.5;
    const steps = Math.ceil(dist / stepDist);

    // Normal vector perpendicular to line for clearance check
    const nx = -dz / dist;
    const nz = dx / dist;
    const clearance = 0.2; // 20cm lateral clearance buffer to prevent grazing corners

    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = start.x + dx * t;
      const z = start.z + dz * t;
      if (!this.isWalkable(x, z)) {
        return false;
      }
      if (
        !this.isWalkable(x + nx * clearance, z + nz * clearance) ||
        !this.isWalkable(x - nx * clearance, z - nz * clearance)
      ) {
        return false;
      }
    }

    return this.isWalkable(target.x, target.z);
  }
}
