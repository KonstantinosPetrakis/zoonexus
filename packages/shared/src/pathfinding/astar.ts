import { Vector2D } from '../math/vector2d';
import { NavGrid } from './nav_grid';

interface HeapNode {
  index: number;
  f: number;
}

class MinHeap {
  private data: HeapNode[] = [];

  public get size(): number {
    return this.data.length;
  }

  public push(node: HeapNode): void {
    this.data.push(node);
    this.bubbleUp(this.data.length - 1);
  }

  public pop(): HeapNode | undefined {
    if (this.data.length === 0) return undefined;
    const top = this.data[0];
    const bottom = this.data.pop()!;
    if (this.data.length > 0) {
      this.data[0] = bottom;
      this.sinkDown(0);
    }
    return top;
  }

  public clear(): void {
    this.data.length = 0;
  }

  private bubbleUp(idx: number): void {
    const node = this.data[idx]!;
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      const parent = this.data[parentIdx]!;
      if (node.f >= parent.f) break;
      this.data[idx] = parent;
      idx = parentIdx;
    }
    this.data[idx] = node;
  }

  private sinkDown(idx: number): void {
    const length = this.data.length;
    const node = this.data[idx]!;

    while (true) {
      const leftChildIdx = (idx << 1) + 1;
      const rightChildIdx = leftChildIdx + 1;
      let swapIdx = -1;
      let minF = node.f;

      if (leftChildIdx < length) {
        const left = this.data[leftChildIdx]!;
        if (left.f < minF) {
          minF = left.f;
          swapIdx = leftChildIdx;
        }
      }

      if (rightChildIdx < length) {
        const right = this.data[rightChildIdx]!;
        if (right.f < minF) {
          swapIdx = rightChildIdx;
        }
      }

      if (swapIdx === -1) break;
      this.data[idx] = this.data[swapIdx]!;
      idx = swapIdx;
    }

    this.data[idx] = node;
  }
}

// 8 Directions: 4 Cardinal, 4 Diagonal
const NEIGHBORS = [
  // dx, dz, costMultiplier, isDiagonal, checkDx1, checkDz1, checkDx2, checkDz2
  { dx: 1, dz: 0, cost: 1.0, isDiag: false, c1x: 0, c1z: 0, c2x: 0, c2z: 0 },
  { dx: -1, dz: 0, cost: 1.0, isDiag: false, c1x: 0, c1z: 0, c2x: 0, c2z: 0 },
  { dx: 0, dz: 1, cost: 1.0, isDiag: false, c1x: 0, c1z: 0, c2x: 0, c2z: 0 },
  { dx: 0, dz: -1, cost: 1.0, isDiag: false, c1x: 0, c1z: 0, c2x: 0, c2z: 0 },
  // Diagonals require both adjacent cardinals to be walkable to avoid cutting corners
  { dx: 1, dz: 1, cost: Math.SQRT2, isDiag: true, c1x: 1, c1z: 0, c2x: 0, c2z: 1 },
  { dx: 1, dz: -1, cost: Math.SQRT2, isDiag: true, c1x: 1, c1z: 0, c2x: 0, c2z: -1 },
  { dx: -1, dz: 1, cost: Math.SQRT2, isDiag: true, c1x: -1, c1z: 0, c2x: 0, c2z: 1 },
  { dx: -1, dz: -1, cost: Math.SQRT2, isDiag: true, c1x: -1, c1z: 0, c2x: 0, c2z: -1 },
];

export interface FindPathOptions {
  maxIterations?: number;
  isTransitionAllowed?: (from: Vector2D, to: Vector2D) => boolean;
  costModifier?: (pos: Vector2D) => number;
  isPositionValid?: (pos: Vector2D) => boolean;
}

export class AStarPathfinder {
  public readonly navGrid: NavGrid;

  private gScore: Float32Array;
  private parent: Int32Array;
  private runToken: Uint32Array;
  private closedSet: Uint32Array;
  private currentSearchId = 0;
  private heap = new MinHeap();

  constructor(navGrid: NavGrid) {
    this.navGrid = navGrid;
    const totalCells = navGrid.width * navGrid.height;
    this.gScore = new Float32Array(totalCells);
    this.parent = new Int32Array(totalCells);
    this.runToken = new Uint32Array(totalCells);
    this.closedSet = new Uint32Array(totalCells);
  }

  public findPath(
    rawStart: Vector2D,
    rawTarget: Vector2D,
    optionsOrMaxIterations: FindPathOptions | number = 100000
  ): Vector2D[] {
    const options: FindPathOptions =
      typeof optionsOrMaxIterations === 'number'
        ? { maxIterations: optionsOrMaxIterations }
        : optionsOrMaxIterations;

    const maxIterations = options.maxIterations ?? 100000;
    const start = this.navGrid.findNearestWalkable(rawStart);
    const target = this.navGrid.findNearestWalkable(rawTarget);

    // Fast path: if start and target have direct unblocked line-of-sight and no transition filters, walk straight there
    if (
      !options.isTransitionAllowed &&
      !options.isPositionValid &&
      this.navGrid.hasLineOfSight(start, target)
    ) {
      return [{ x: target.x, z: target.z }];
    }

    const startCell = this.navGrid.worldToCell(start.x, start.z);
    const targetCell = this.navGrid.worldToCell(target.x, target.z);

    if (startCell.col === targetCell.col && startCell.row === targetCell.row) {
      return [{ x: target.x, z: target.z }];
    }

    const startIdx = this.navGrid.getIndex(startCell.col, startCell.row);
    const targetIdx = this.navGrid.getIndex(targetCell.col, targetCell.row);

    this.currentSearchId++;
    if (this.currentSearchId >= 0xfffffffe) {
      this.currentSearchId = 1;
      this.runToken.fill(0);
      this.closedSet.fill(0);
    }
    const searchId = this.currentSearchId;

    this.heap.clear();

    this.gScore[startIdx] = 0;
    this.parent[startIdx] = -1;
    this.runToken[startIdx] = searchId;

    const HEURISTIC_WEIGHT = 1.5;
    const TIE_BREAKER = 1.001; // Slightly favor nodes closer to goal on tie
    const startH = this.heuristic(startCell.col, startCell.row, targetCell.col, targetCell.row) * HEURISTIC_WEIGHT * TIE_BREAKER;
    this.heap.push({ index: startIdx, f: startH });

    let iterations = 0;
    let closestIdx = startIdx;
    let closestH = startH;
    let targetReached = false;

    while (this.heap.size > 0 && iterations++ < maxIterations) {
      const current = this.heap.pop()!;
      const currIdx = current.index;

      if (this.closedSet[currIdx] === searchId) continue;
      this.closedSet[currIdx] = searchId;

      if (currIdx === targetIdx) {
        targetReached = true;
        break;
      }

      const currCol = currIdx % this.navGrid.width;
      const currRow = Math.floor(currIdx / this.navGrid.width);

      const hVal = this.heuristic(currCol, currRow, targetCell.col, targetCell.row);
      if (hVal < closestH) {
        closestH = hVal;
        closestIdx = currIdx;
      }

      const currG = this.gScore[currIdx]!;

      const currWorld = this.navGrid.cellToWorld(currCol, currRow);

      for (const n of NEIGHBORS) {
        const nextCol = currCol + n.dx;
        const nextRow = currRow + n.dz;

        if (!this.navGrid.isCellWalkable(nextCol, nextRow)) continue;

        // Prevent cutting corners through diagonal gaps
        if (n.isDiag) {
          if (!this.navGrid.isCellWalkable(currCol + n.c1x, currRow + n.c1z)) continue;
          if (!this.navGrid.isCellWalkable(currCol + n.c2x, currRow + n.c2z)) continue;
        }

        const nextWorld = this.navGrid.cellToWorld(nextCol, nextRow);
        if (options.isTransitionAllowed && !options.isTransitionAllowed(currWorld, nextWorld)) {
          continue;
        }

        const nextIdx = this.navGrid.getIndex(nextCol, nextRow);
        if (this.closedSet[nextIdx] === searchId) continue;

        let moveCost = n.cost * this.navGrid.cellSize;
        if (options.costModifier) {
          moveCost *= options.costModifier(nextWorld);
        }
        const tentativeG = currG + moveCost;

        const isDiscovered = this.runToken[nextIdx] === searchId;
        if (!isDiscovered || tentativeG < this.gScore[nextIdx]!) {
          this.runToken[nextIdx] = searchId;
          this.gScore[nextIdx] = tentativeG;
          this.parent[nextIdx] = currIdx;

          const h = this.heuristic(nextCol, nextRow, targetCell.col, targetCell.row);
          this.heap.push({ index: nextIdx, f: tentativeG + h * HEURISTIC_WEIGHT * TIE_BREAKER });
        }
      }
    }

    if (!targetReached && closestIdx === startIdx) {
      return [];
    }

    // Reconstruct raw cell path
    const endIdx = targetReached ? targetIdx : closestIdx;
    const rawPoints: Vector2D[] = [];

    let curr: number = endIdx;
    while (curr !== -1) {
      const c = curr % this.navGrid.width;
      const r = Math.floor(curr / this.navGrid.width);
      rawPoints.push(this.navGrid.cellToWorld(c, r));
      curr = this.parent[curr]!;
    }
    rawPoints.reverse();

    // Fast sanity: if start/end point slightly offsets from cell centers, plug the exact start/target
    if (rawPoints.length > 0) {
      rawPoints[0] = { x: start.x, z: start.z };
      if (targetReached) {
        rawPoints[rawPoints.length - 1] = { x: target.x, z: target.z };
      }
    }

    // Apply Line-of-Sight Path Smoothing (Greedy string pulling)
    return this.smoothPath(rawPoints, options);
  }

  private heuristic(c1: number, r1: number, c2: number, r2: number): number {
    const dx = Math.abs(c1 - c2);
    const dz = Math.abs(r1 - r2);
    // Octile distance heuristic
    return (Math.min(dx, dz) * Math.SQRT2 + Math.abs(dx - dz)) * this.navGrid.cellSize;
  }

  private smoothPath(points: Vector2D[], options?: FindPathOptions): Vector2D[] {
    if (points.length <= 2) {
      return points.length === 2 ? [points[1]!] : points;
    }

    const smoothed: Vector2D[] = [points[0]!];
    let currentIdx = 0;

    while (currentIdx < points.length - 1) {
      let nextIdx = points.length - 1;
      while (nextIdx > currentIdx + 1) {
        if (this.canSmoothLine(points[currentIdx]!, points[nextIdx]!, options)) {
          break;
        }
        nextIdx--;
      }
      smoothed.push(points[nextIdx]!);
      currentIdx = nextIdx;
    }

    // Remove the starting point since the entity is already there
    smoothed.shift();
    return smoothed;
  }

  private canSmoothLine(
    start: Vector2D,
    target: Vector2D,
    options?: FindPathOptions
  ): boolean {
    if (!this.navGrid.hasLineOfSight(start, target)) return false;
    if (!options?.isTransitionAllowed) return true;

    const dx = target.x - start.x;
    const dz = target.z - start.z;
    const dist = Math.hypot(dx, dz);
    const stepDist = this.navGrid.cellSize * 0.5;
    const steps = Math.ceil(dist / stepDist);

    let prev = start;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const pt = { x: start.x + dx * t, z: start.z + dz * t };
      if (!options.isTransitionAllowed(prev, pt)) {
        return false;
      }
      prev = pt;
    }
    return true;
  }
}
