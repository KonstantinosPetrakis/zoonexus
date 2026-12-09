import { BufferAttribute, BufferGeometry, Group } from 'three';
import { flightModel, leaf, mesh, node, paint, sweep, type FactoryOptions, type Point } from '../../shared/harvestGeometry';
import spec from './projectile_minion_primal_harvest_pumpkin.sculpt-spec.json';

const profile = [
  [-.472, .001], [-.425, .189], [-.320, .295], [-.16, .350], [.025, .351],
  [.209, .295], [.333, .206], [.422, .098], [.460, .001],
] as const;

function rindPoint(z: number, radius: number, angle: number, lift = 0): Point {
  const r = radius * (.93 + .07 * Math.cos(7 * angle)) + lift;
  return [r * Math.cos(angle), r * Math.sin(angle), z];
}

function rindGeometry() {
  const steps = 42;
  const vertices: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const [ring, [z, radius]] of profile.entries()) {
    for (let i = 0; i < steps; i++) {
      vertices.push(...rindPoint(z, radius, i * 2 * Math.PI / steps));
      uvs.push(i / steps, ring / (profile.length - 1));
      if (ring === profile.length - 1) continue;
      const a = ring * steps + i;
      const b = ring * steps + (i + 1) % steps;
      indices.push(a, b, a + steps, b, b + steps, a + steps);
    }
  }
  const geometry = new BufferGeometry()
    .setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3))
    .setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
    .setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createPrimalPumpkinProjectileModel(options: FactoryOptions = {}) {
  const root = new Group();
  root.name = spec.targetId;
  const rind = paint('pumpkin_rind', '#e08225', .67);
  const stemPaint = paint('olive_stem', '#726934');
  const leafPaint = paint('gourd_leaf', '#63823b');
  const tint = paint('team_tint', '#fff0d5', .51, 0, .48);

  mesh(root, 'rind', rindGeometry(), rind);
  const light = node(root, 'glowing_seams');
  for (const [i, lobe] of [.5, 2.5, 5.5].entries()) {
    const a = lobe * Math.PI * 2 / 7;
    const points = profile.slice(3).map(([z, radius]) => rindPoint(z, radius, a, .0035));
    mesh(light, 'lit_seam_' + i, sweep(points, [.001, .008, .008, .003, .001], 4, 10), tint);
  }
  mesh(root, 'stem', sweep([[.022, .263, -.235], [.013, .411, -.255], [.015, .461, -.208], [.034, .447, -.152]],
    [.061, .043, .025, .017], 7, 9), stemPaint);
  const foliage = node(root, 'leaves', [.013, .277, -.231]);
  const left = mesh(foliage, 'leaf_left', leaf(.243, .135, .037), leafPaint);
  left.rotation.set(.41, 1.63, -.16);
  const right = mesh(foliage, 'leaf_right', leaf(.205, .118, .033), leafPaint, [-.033, .012, .007]);
  right.rotation.set(.28, -1.98, .12);

  const [width, height, length] = spec.silhouette.dimensionsMeters;
  return flightModel(root, [width, height, length], options.mergeForExport);
}

