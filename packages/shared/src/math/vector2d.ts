export interface Vector2D {
  x: number;
  z: number;
}

export function createVector2D(x = 0, z = 0): Vector2D {
  return { x, z };
}

export function distance2D(a: Vector2D, b: Vector2D): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

export function distanceSq2D(a: Vector2D, b: Vector2D): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

export function normalize2D(v: Vector2D): Vector2D {
  const len = Math.sqrt(v.x * v.x + v.z * v.z);
  if (len === 0) return { x: 0, z: 0 };
  return { x: v.x / len, z: v.z / len };
}

export function lerp2D(a: Vector2D, b: Vector2D, t: number): Vector2D {
  const clampedT = Math.max(0, Math.min(1, t));
  return {
    x: a.x + (b.x - a.x) * clampedT,
    z: a.z + (b.z - a.z) * clampedT,
  };
}

export function direction2D(from: Vector2D, to: Vector2D): Vector2D {
  return normalize2D({ x: to.x - from.x, z: to.z - from.z });
}
