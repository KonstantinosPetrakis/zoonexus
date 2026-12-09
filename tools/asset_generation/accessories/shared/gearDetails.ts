import { Group, type MeshStandardMaterial } from 'three';
import { lathe, mesh, node, sweep, type Point } from '../../shared/harvestGeometry';

export function wrappedGrip(parent: Group, center: number, height: number, radius: number, cloth: MeshStandardMaterial) {
  const grip = node(parent, 'grip_wrap', [0, center, 0]);
  mesh(grip, 'grip_underwrap', lathe([
    [0, -height / 2], [radius * .90, -height / 2], [radius, -height / 2 + .008],
    [radius, height / 2 - .008], [radius * .90, height / 2], [0, height / 2],
  ], 10), cloth);
  for (const sign of [-1, 1]) {
    const turns = 2.25;
    const points: Point[] = Array.from({ length: 25 }, (_, i) => {
      const t = i / 24;
      const theta = sign * t * turns * 2 * Math.PI;
      return [radius * .91 * Math.cos(theta), (t - .5) * (height - .013), radius * .91 * Math.sin(theta)];
    });
    mesh(grip, 'cross_wrap_' + sign, sweep(points, [radius * .19, radius * .20], 4, 32), cloth);
  }
  return grip;
}

