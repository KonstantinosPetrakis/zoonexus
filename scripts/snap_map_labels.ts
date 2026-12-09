import * as fs from 'fs';
import * as path from 'path';

interface Point {
  x: number;
  y: number;
}

interface ViaRegion {
  shape_attributes: {
    name: string;
    all_points_x?: number[];
    all_points_y?: number[];
    [key: string]: unknown;
  };
  region_attributes: {
    label: string;
    [key: string]: unknown;
  };
}

interface ViaData {
  regions: Record<string, ViaRegion>;
}

function distSq(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function dist(a: Point, b: Point): number {
  return Math.sqrt(distSq(a, b));
}

function projectPointToSegment(p: Point, a: Point, b: Point): { point: Point; t: number; dist: number } {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-8) {
    return { point: { ...a }, t: 0, dist: dist(p, a) };
  }
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const t = Math.max(0, Math.min(1, (apx * abx + apy * aby) / lenSq));
  const proj = { x: a.x + t * abx, y: a.y + t * aby };
  return { point: proj, t, dist: dist(p, proj) };
}

function minDistancePointToPolygon(p: Point, poly: Point[]): { dist: number; closestPt: Point; segIndex: number } {
  let minD = Infinity;
  let closest: Point = { x: 0, y: 0 };
  let bestSeg = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    const res = projectPointToSegment(p, a, b);
    if (res.dist < minD) {
      minD = res.dist;
      closest = res.point;
      bestSeg = i;
    }
  }
  return { dist: minD, closestPt: closest, segIndex: bestSeg };
}

function getPolygonPoints(region: ViaRegion): Point[] {
  const xs = region.shape_attributes.all_points_x ?? [];
  const ys = region.shape_attributes.all_points_y ?? [];
  const pts: Point[] = [];
  for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
    pts.push({ x: xs[i]!, y: ys[i]! });
  }

  // Deduplicate consecutive identical points
  const cleaned: Point[] = [];
  for (const pt of pts) {
    if (cleaned.length === 0) {
      cleaned.push(pt);
      continue;
    }
    const last = cleaned[cleaned.length - 1]!;
    if (Math.hypot(pt.x - last.x, pt.y - last.y) > 1e-3) {
      cleaned.push(pt);
    }
  }
  // Remove closing duplicate
  if (cleaned.length > 2) {
    const first = cleaned[0]!;
    const last = cleaned[cleaned.length - 1]!;
    if (Math.hypot(first.x - last.x, first.y - last.y) <= 1e-3) {
      cleaned.pop();
    }
  }
  return cleaned;
}

function setPolygonPoints(region: ViaRegion, pts: Point[]): void {
  // VIA format repeats the first point at the end for closed polygons
  const closedPts = [...pts];
  if (pts.length > 0) {
    closedPts.push({ ...pts[0]! });
  }
  region.shape_attributes.name = 'polygon';
  region.shape_attributes.all_points_x = closedPts.map((p) => Math.round(p.x * 100) / 100);
  region.shape_attributes.all_points_y = closedPts.map((p) => Math.round(p.y * 100) / 100);
}

export function snapMapLabels(): void {
  const labelsPath = path.resolve('tools/map_generation/harvest_valley_labels.json');
  const content = fs.readFileSync(labelsPath, 'utf-8');
  const viaData = JSON.parse(content) as ViaData;
  const { regions } = viaData;

  // Extract all region point arrays
  const polyMap = new Map<string, Point[]>();
  for (const [id, reg] of Object.entries(regions)) {
    polyMap.set(id, getPolygonPoints(reg));
  }

  console.log(`Loaded ${polyMap.size} regions from harvest_valley_labels.json`);

  // Snapping pass 1: Ramps -> Platforms
  // Each ramp has a high end and a low end.
  // We snap ramp vertices within SNAP_DIST (e.g. 25 pixels) to the platform edge/vertices.
  const SNAP_RAMP_DIST = 28.0; // ~5.5m in world units

  function snapRampToPlatform(rampId: string, platId: string, _isHighEnd: boolean): void {
    const rampPts = polyMap.get(rampId);
    const platPts = polyMap.get(platId);
    if (!rampPts || !platPts) return;

    // Find the 2 ramp vertices closest to the platform
    const distances: Array<{ index: number; dist: number; closestPt: Point }> = [];
    for (let i = 0; i < rampPts.length; i++) {
      const res = minDistancePointToPolygon(rampPts[i]!, platPts);
      distances.push({ index: i, dist: res.dist, closestPt: res.closestPt });
    }
    distances.sort((a, b) => a.dist - b.dist);

    // The two closest vertices are the seam
    const top2 = distances.slice(0, 2);
    for (const d of top2) {
      if (d.dist <= SNAP_RAMP_DIST) {
        const orig = rampPts[d.index]!;
        // Also check if there's an exact vertex of platPts very close to d.closestPt
        let targetPt = d.closestPt;
        for (const pv of platPts) {
          if (dist(d.closestPt, pv) <= 12.0) {
            targetPt = pv;
            break;
          }
        }
        console.log(
          `Snap [${regions[rampId]?.region_attributes.label}] vertex ${d.index} ` +
          `(${orig.x.toFixed(1)}, ${orig.y.toFixed(1)}) -> ` +
          `[${regions[platId]?.region_attributes.label}] (${targetPt.x.toFixed(1)}, ${targetPt.y.toFixed(1)}) ` +
          `[dist: ${d.dist.toFixed(1)}px]`
        );
        rampPts[d.index] = { ...targetPt };
      }
    }
  }

  // Blue Ramps:
  // 1: blue team top ramp 2_3 -> 0 (spawn l3) & 9 (base l2)
  snapRampToPlatform('1', '0', true);
  snapRampToPlatform('1', '9', false);

  // 2: blue team bottom ramp 2_3 -> 0 (spawn l3) & 9 (base l2)
  snapRampToPlatform('2', '0', true);
  snapRampToPlatform('2', '9', false);

  // 10: blue team top ramp 1_2 -> 9 (base l2) & 25 (top lane ground)
  snapRampToPlatform('10', '9', true);
  snapRampToPlatform('10', '25', false);

  // 11: blue team bottom ramp 1_2 -> 9 (base l2) & 24 (bottom lane ground)
  snapRampToPlatform('11', '9', true);
  snapRampToPlatform('11', '24', false);

  // Red Ramps:
  // 29: red team top ramp 2_3 -> 27 (spawn l3) & 40 (base l2)
  snapRampToPlatform('29', '27', true);
  snapRampToPlatform('29', '40', false);

  // 28: red team bot ramp 2_3 -> 27 (spawn l3) & 40 (base l2)
  snapRampToPlatform('28', '27', true);
  snapRampToPlatform('28', '40', false);

  // 38: red team top ramp 1_2 -> 40 (base l2) & 25 (top lane ground)
  snapRampToPlatform('38', '40', true);
  snapRampToPlatform('38', '25', false);

  // 39: red team bot ramp 1_2 -> 40 (base l2) & 24 (bottom lane ground)
  snapRampToPlatform('39', '40', true);
  snapRampToPlatform('39', '24', false);

  // Snapping pass 2: Ground <-> Ground Seams
  // 23 (jungle ground), 24 (bottom lane ground), 25 (top lane ground), 65 (vilemaw camp)
  const SNAP_GROUND_DIST = 22.0;

  function snapMutualBoundaries(idA: string, idB: string, maxDist: number): void {
    const ptsA = polyMap.get(idA);
    const ptsB = polyMap.get(idB);
    if (!ptsA || !ptsB) return;

    const labelA = regions[idA]?.region_attributes.label;
    const labelB = regions[idB]?.region_attributes.label;
    let snapCount = 0;

    // 1. If a vertex of A is close to a vertex of B, snap both to the midpoint
    for (let i = 0; i < ptsA.length; i++) {
      for (let j = 0; j < ptsB.length; j++) {
        const d = dist(ptsA[i]!, ptsB[j]!);
        if (d > 0 && d <= maxDist * 0.75) {
          const mid = {
            x: (ptsA[i]!.x + ptsB[j]!.x) / 2,
            y: (ptsA[i]!.y + ptsB[j]!.y) / 2,
          };
          ptsA[i] = { ...mid };
          ptsB[j] = { ...mid };
          snapCount++;
        }
      }
    }

    // 2. If a vertex of A is close to an edge of B (and not already at a vertex), project onto B's edge
    for (let i = 0; i < ptsA.length; i++) {
      const res = minDistancePointToPolygon(ptsA[i]!, ptsB);
      if (res.dist > 1e-2 && res.dist <= maxDist) {
        ptsA[i] = { ...res.closestPt };
        snapCount++;
      }
    }

    // 3. If a vertex of B is close to an edge of A, project onto A's edge
    for (let j = 0; j < ptsB.length; j++) {
      const res = minDistancePointToPolygon(ptsB[j]!, ptsA);
      if (res.dist > 1e-2 && res.dist <= maxDist) {
        ptsB[j] = { ...res.closestPt };
        snapCount++;
      }
    }

    if (snapCount > 0) {
      console.log(`Seam aligned: [${labelA}] <-> [${labelB}] (${snapCount} vertex adjustments)`);
    }
  }

  snapMutualBoundaries('23', '25', SNAP_GROUND_DIST); // jungle <-> top lane
  snapMutualBoundaries('23', '24', SNAP_GROUND_DIST); // jungle <-> bottom lane
  snapMutualBoundaries('25', '65', SNAP_GROUND_DIST); // top lane <-> vilemaw camp
  snapMutualBoundaries('23', '64', SNAP_GROUND_DIST); // jungle <-> vilemaw walls
  snapMutualBoundaries('25', '64', SNAP_GROUND_DIST); // top lane <-> vilemaw walls

  // Snapping ground to outer sides of base walls (facing jungle and lanes)
  snapMutualBoundaries('12', '23', SNAP_GROUND_DIST); // blue base wall <-> jungle ground
  snapMutualBoundaries('12', '24', SNAP_GROUND_DIST); // blue base wall <-> bottom lane ground
  snapMutualBoundaries('12', '25', SNAP_GROUND_DIST); // blue base wall <-> top lane ground
  snapMutualBoundaries('37', '23', SNAP_GROUND_DIST); // red base wall <-> jungle ground
  snapMutualBoundaries('37', '24', SNAP_GROUND_DIST); // red base wall <-> bottom lane ground
  snapMutualBoundaries('37', '25', SNAP_GROUND_DIST); // red base wall <-> top lane ground

  // Snapping pass 2 & 3: Outer lane ground -> border rail & base walls -> base platforms
  function snapPolylineToPolygonEdge(sourceId: string, targetId: string, maxDist: number, logLabel: string): void {
    const sourcePts = polyMap.get(sourceId);
    const targetPts = polyMap.get(targetId);
    if (!sourcePts || !targetPts) return;

    let adjusted = 0;
    for (let i = 0; i < sourcePts.length; i++) {
      const res = minDistancePointToPolygon(sourcePts[i]!, targetPts);
      if (res.dist > 1e-2 && res.dist <= maxDist) {
        sourcePts[i] = { ...res.closestPt };
        adjusted++;
      }
    }
    if (adjusted > 0) {
      console.log(
        `${logLabel}: [${regions[sourceId]?.region_attributes.label}] -> ` +
        `[${regions[targetId]?.region_attributes.label}] (${adjusted} vertices)`
      );
    }
  }

  const SNAP_BORDER_DIST = 26.0;
  snapPolylineToPolygonEdge('24', '26', SNAP_BORDER_DIST, 'Border aligned');
  snapPolylineToPolygonEdge('25', '26', SNAP_BORDER_DIST, 'Border aligned');

  const SNAP_WALL_DIST = 20.0;
  snapPolylineToPolygonEdge('12', '9', SNAP_WALL_DIST, 'Wall snapped');
  snapPolylineToPolygonEdge('37', '40', SNAP_WALL_DIST, 'Wall snapped');

  // Apply all updated polygons back to regions
  for (const [id, pts] of polyMap.entries()) {
    const reg = regions[id];
    if (reg) {
      setPolygonPoints(reg, pts);
    }
  }

  // Save updated harvest_valley_labels.json
  fs.writeFileSync(labelsPath, JSON.stringify(viaData, null, 2), 'utf-8');
  console.log(`Saved cleanly snapped labels to ${labelsPath}`);
}

snapMapLabels();
