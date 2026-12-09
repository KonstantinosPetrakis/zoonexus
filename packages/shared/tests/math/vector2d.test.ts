import { describe, expect, it } from 'vitest';
import {
  createVector2D,
  direction2D,
  distance2D,
  distanceSq2D,
  lerp2D,
  normalize2D,
} from '../../src/math/vector2d';

describe('Vector2D Math', () => {
  it('creates vector with correct components', () => {
    const v = createVector2D(3, 4);
    expect(v.x).toBe(3);
    expect(v.z).toBe(4);
  });

  it('calculates Euclidean distance and squared distance', () => {
    const a = createVector2D(0, 0);
    const b = createVector2D(3, 4);
    expect(distance2D(a, b)).toBe(5);
    expect(distanceSq2D(a, b)).toBe(25);
  });

  it('normalizes vector to unit length', () => {
    const v = normalize2D({ x: 10, z: 0 });
    expect(v.x).toBe(1);
    expect(v.z).toBe(0);

    const zero = normalize2D({ x: 0, z: 0 });
    expect(zero.x).toBe(0);
    expect(zero.z).toBe(0);
  });

  it('interpolates linearly (lerp)', () => {
    const a = { x: 0, z: 0 };
    const b = { x: 10, z: 20 };
    const mid = lerp2D(a, b, 0.5);
    expect(mid.x).toBe(5);
    expect(mid.z).toBe(10);
  });

  it('computes normalized direction vector', () => {
    const from = { x: 0, z: 0 };
    const to = { x: 0, z: 5 };
    const dir = direction2D(from, to);
    expect(dir.x).toBe(0);
    expect(dir.z).toBe(1);
  });
});
