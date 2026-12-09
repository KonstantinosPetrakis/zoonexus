import { Vector2D, distanceSq2D } from './vector2d';

export interface Circle {
  center: Vector2D;
  radius: number;
}

export interface Box2D {
  min: Vector2D;
  max: Vector2D;
}

export function checkCircleCircleCollision(a: Circle, b: Circle): boolean {
  const minDist = a.radius + b.radius;
  return distanceSq2D(a.center, b.center) <= minDist * minDist;
}

export function checkCircleBoxCollision(circle: Circle, box: Box2D): boolean {
  const closestX = Math.max(box.min.x, Math.min(circle.center.x, box.max.x));
  const closestZ = Math.max(box.min.z, Math.min(circle.center.z, box.max.z));
  const dx = circle.center.x - closestX;
  const dz = circle.center.z - closestZ;
  return dx * dx + dz * dz <= circle.radius * circle.radius;
}

export function isPointInBox2D(p: Vector2D, box: Box2D): boolean {
  return p.x >= box.min.x && p.x <= box.max.x && p.z >= box.min.z && p.z <= box.max.z;
}

export function pointToSegmentDistanceSq(p: Vector2D, a: Vector2D, b: Vector2D): number {
  const abX = b.x - a.x;
  const abZ = b.z - a.z;
  const lenSq = abX * abX + abZ * abZ;
  if (lenSq === 0) return distanceSq2D(p, a);

  const apX = p.x - a.x;
  const apZ = p.z - a.z;
  const t = Math.max(0, Math.min(1, (apX * abX + apZ * abZ) / lenSq));
  const projX = a.x + t * abX;
  const projZ = a.z + t * abZ;
  const dx = p.x - projX;
  const dz = p.z - projZ;
  return dx * dx + dz * dz;
}

export function isPointInPolygon2D(p: Vector2D, poly: Vector2D[], tolerance = 0.05): boolean {
  const n = poly.length;
  if (n < 3) return false;

  const tolSq = tolerance * tolerance;
  let inside = false;
  let j = n - 1;
  for (let i = 0; i < n; i++) {
    const pi = poly[i]!;
    const pj = poly[j]!;

    if (pointToSegmentDistanceSq(p, pi, pj) <= tolSq) {
      return true;
    }

    if (
      ((pi.z > p.z) !== (pj.z > p.z)) &&
      (p.x < ((pj.x - pi.x) * (p.z - pi.z)) / (pj.z - pi.z) + pi.x)
    ) {
      inside = !inside;
    }
    j = i;
  }
  return inside;
}

export function checkCirclePolygonCollision(circle: Circle, poly: Vector2D[]): boolean {
  if (poly.length < 3) return false;
  if (isPointInPolygon2D(circle.center, poly)) return true;

  const rSq = circle.radius * circle.radius;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (pointToSegmentDistanceSq(circle.center, poly[i]!, poly[j]!) <= rSq) {
      return true;
    }
  }
  return false;
}

function orientationSign2D(a: Vector2D, b: Vector2D, c: Vector2D): number {
  const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  if (Math.abs(cross) <= 1e-9) return 0;
  return cross > 0 ? 1 : -1;
}

function isPointOnSegment2D(p: Vector2D, a: Vector2D, b: Vector2D): boolean {
  return (
    p.x >= Math.min(a.x, b.x) - 1e-7 &&
    p.x <= Math.max(a.x, b.x) + 1e-7 &&
    p.z >= Math.min(a.z, b.z) - 1e-7 &&
    p.z <= Math.max(a.z, b.z) + 1e-7
  );
}

/**
 * Checks whether closed 2D segments a1-a2 and b1-b2 intersect or touch.
 */
export function segmentsIntersect2D(
  a1: Vector2D,
  a2: Vector2D,
  b1: Vector2D,
  b2: Vector2D
): boolean {
  // Fast AABB rejection
  if (
    Math.max(a1.x, a2.x) < Math.min(b1.x, b2.x) ||
    Math.min(a1.x, a2.x) > Math.max(b1.x, b2.x) ||
    Math.max(a1.z, a2.z) < Math.min(b1.z, b2.z) ||
    Math.min(a1.z, a2.z) > Math.max(b1.z, b2.z)
  ) {
    return false;
  }

  const o1 = orientationSign2D(a1, a2, b1);
  const o2 = orientationSign2D(a1, a2, b2);
  const o3 = orientationSign2D(b1, b2, a1);
  const o4 = orientationSign2D(b1, b2, a2);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && isPointOnSegment2D(b1, a1, a2)) return true;
  if (o2 === 0 && isPointOnSegment2D(b2, a1, a2)) return true;
  if (o3 === 0 && isPointOnSegment2D(a1, b1, b2)) return true;
  if (o4 === 0 && isPointOnSegment2D(a2, b1, b2)) return true;
  return false;
}

/**
 * Checks whether segment start-end intersects any edge of poly (skipping endpoint-in-polygon tests).
 */
export function doesSegmentIntersectPolygonEdges2D(
  start: Vector2D,
  end: Vector2D,
  poly: Vector2D[]
): boolean {
  const n = poly.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    if (segmentsIntersect2D(start, end, poly[i]!, poly[j]!)) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether segment start-end intersects any edge of poly or has an endpoint inside it.
 */
export function doesSegmentIntersectPolygon2D(
  start: Vector2D,
  end: Vector2D,
  poly: Vector2D[],
  tolerance = 0.05,
  bounds?: Box2D
): boolean {
  const n = poly.length;
  if (n < 3) return false;
  const startInBounds =
    !bounds ||
    (start.x >= bounds.min.x - tolerance &&
      start.x <= bounds.max.x + tolerance &&
      start.z >= bounds.min.z - tolerance &&
      start.z <= bounds.max.z + tolerance);
  if (startInBounds && isPointInPolygon2D(start, poly, tolerance)) {
    return true;
  }
  const endInBounds =
    !bounds ||
    (end.x >= bounds.min.x - tolerance &&
      end.x <= bounds.max.x + tolerance &&
      end.z >= bounds.min.z - tolerance &&
      end.z <= bounds.max.z + tolerance);
  if (endInBounds && isPointInPolygon2D(end, poly, tolerance)) {
    return true;
  }
  return doesSegmentIntersectPolygonEdges2D(start, end, poly);
}
