import { describe, expect, it } from 'vitest';
import {
  checkCircleBoxCollision,
  checkCircleCircleCollision,
  isPointInBox2D,
} from '../../src/math/collision2d';

describe('Collision2D Math', () => {
  it('detects overlapping circles', () => {
    const c1 = { center: { x: 0, z: 0 }, radius: 2 };
    const c2 = { center: { x: 3, z: 0 }, radius: 2 };
    expect(checkCircleCircleCollision(c1, c2)).toBe(true);
  });

  it('rejects separated circles', () => {
    const c1 = { center: { x: 0, z: 0 }, radius: 1 };
    const c2 = { center: { x: 5, z: 0 }, radius: 1 };
    expect(checkCircleCircleCollision(c1, c2)).toBe(false);
  });

  it('detects point in bounding box', () => {
    const box = { min: { x: -5, z: -5 }, max: { x: 5, z: 5 } };
    expect(isPointInBox2D({ x: 0, z: 0 }, box)).toBe(true);
    expect(isPointInBox2D({ x: 10, z: 0 }, box)).toBe(false);
  });

  it('detects circle vs box collision', () => {
    const box = { min: { x: 0, z: 0 }, max: { x: 4, z: 4 } };
    const overlappingCircle = { center: { x: -1, z: 2 }, radius: 1.5 };
    const separatedCircle = { center: { x: -5, z: 2 }, radius: 1.0 };

    expect(checkCircleBoxCollision(overlappingCircle, box)).toBe(true);
    expect(checkCircleBoxCollision(separatedCircle, box)).toBe(false);
  });
});
