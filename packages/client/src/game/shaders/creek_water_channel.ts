import { Mesh, Vector3, VertexBuffer } from '@babylonjs/core';

type Point = { x: number; z: number };
type Edge = readonly [number, number];
type Triangle = readonly [number, number, number];
type Vec4 = readonly [number, number, number, number];

export interface CreekChannel {
  readonly shape: Vec4;
  readonly curve: Vec4;
}

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/** Use position keys to weld shoreline edges across glTF UV and tangent seams. */
function findShoreline(points: readonly Point[], triangles: readonly Triangle[]): Edge[] {
  const welded = new Map<string, number>();
  const ids = points.map(({ x, z }, i) => {
    const key = `${x}:${z}`;
    const id = welded.get(key) ?? i;
    welded.set(key, id);
    return id;
  });
  const edges = new Map<string, Edge>();
  const interior = new Set<string>();
  for (const [a, b, c] of triangles) {
    const triangleEdges: Edge[] = [[a, b], [b, c], [c, a]];
    for (const [start, end] of triangleEdges) {
      const key = edgeKey(ids[start]!, ids[end]!);
      if (edges.delete(key)) interior.add(key);
      else if (!interior.has(key)) edges.set(key, [start, end]);
    }
  }
  return Array.from(edges.values());
}

function sampleBanks(points: readonly Point[], shoreline: readonly Edge[], x: number): [number, number] {
  let low = Infinity;
  let high = -Infinity;
  for (const [i, j] of shoreline) {
    const a = points[i]!;
    const b = points[j]!;
    if (a.x === b.x || x < Math.min(a.x, b.x) || x > Math.max(a.x, b.x)) continue;
    const z = a.z + (b.z - a.z) * ((x - a.x) / (b.x - a.x));
    low = Math.min(low, z);
    high = Math.max(high, z);
  }
  return [low, high];
}

function fitChannel(points: readonly Point[], shoreline: readonly Edge[]): CreekChannel | undefined {
  let minX = Infinity;
  let maxX = -Infinity;
  for (const [a, b] of shoreline) {
    minX = Math.min(minX, points[a]!.x, points[b]!.x);
    maxX = Math.max(maxX, points[a]!.x, points[b]!.x);
  }
  if (!(maxX > minX)) return;
  const originX = (minX + maxX) * 0.5;
  const step = (maxX - minX) * 0.23;
  const samples = [-2, -1, 0, 1, 2].map((i) => sampleBanks(points, shoreline, originX + i * step));
  if (samples.some(([low, high]) => !(high > low))) return;

  const centers = samples.map(([low, high]) => (low + high) * 0.5);
  const [a, b, c, d, e] = [centers[0]!, centers[1]!, centers[2]!, centers[3]!, centers[4]!];
  const interiorWidth = samples.slice(1, 4).reduce((sum, [low, high]) => sum + high - low, 0) / 6;
  // Fit a smooth centerline through the five sections, in units of one sample interval.
  return {
    shape: [originX, 1 / step, c, 1 / interiorWidth],
    curve: [
      (8 * (d - b) - (e - a)) / 12,
      (16 * (d + b) - (e + a) - 30 * c) / 24,
      ((e - a) - 2 * (d - b)) / 12,
      ((e + a) - 4 * (d + b) + 6 * c) / 24,
    ],
  };
}

/** Fit water flow to the imported shoreline in world space. */
export function readCreekWaterChannel(mesh: Mesh): CreekChannel | undefined {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
  const indices = mesh.getIndices();
  if (!positions || !normals || !indices) return;

  const world = mesh.computeWorldMatrix(true);
  const pos = new Vector3();
  const points: Point[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    Vector3.TransformCoordinatesFromFloatsToRef(positions[i]!, positions[i + 1]!, positions[i + 2]!, world, pos);
    points.push({ x: pos.x, z: pos.z });
  }
  const cap: Triangle[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!;
    const b = indices[i + 1]!;
    const c = indices[i + 2]!;
    if (Math.min(normals[a * 3 + 1]!, normals[b * 3 + 1]!, normals[c * 3 + 1]!) > 0.99) cap.push([a, b, c]);
  }
  return fitChannel(points, findShoreline(points, cap));
}
