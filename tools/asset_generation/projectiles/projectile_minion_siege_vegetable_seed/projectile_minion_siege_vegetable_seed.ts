import { BufferAttribute, BufferGeometry, Group } from 'three';
import { flightModel, lathe, mesh, node, paint, sweep, type FactoryOptions, type Point } from '../../shared/harvestGeometry';
import spec from './projectile_minion_siege_vegetable_seed.sculpt-spec.json';

const hullProfile = [
  [0, -.50], [.19, -.465], [.325, -.334], [.348, -.193], [.302, -.03],
  [.206, .195], [.098, .382], [.022, .51], [0, .528],
] as const;
const inlayProfile = [
  [-.32, .098, .001], [-.28, .127, .037], [-.21, .152, .057], [-.13, .152, .057],
  [-.05, .139, .043], [.03, .120, .029], [.10, .093, .015], [.165, .073, .001],
] as const;

function hullHeight(x: number, z: number) {
  const next = hullProfile.findIndex(([, depth]) => z < depth);
  const [r0, z0] = hullProfile[next - 1];
  const [r1, z1] = hullProfile[next];
  const radius = r0 + (r1 - r0) * (z - z0) / (z1 - z0);
  return .46 * Math.sqrt(radius * radius - x * x);
}

function seedInlay(side: number, face: number) {
  const positions: number[] = [];
  const uv: number[] = [];
  const triangles: number[] = [];
  const columns = 5;
  for (const [row, [z, center, halfWidth]] of inlayProfile.entries()) {
    for (let column = 0; column < columns; column++) {
      const t = column / (columns - 1);
      const x = side * (center + halfWidth * (t * 2 - 1));
      positions.push(x, face * (hullHeight(x, z) + .006), z);
      uv.push(t, row / (inlayProfile.length - 1));
      if (row === inlayProfile.length - 1 || column === columns - 1) continue;
      const a = row * columns + column;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      if (side * face > 0) triangles.push(a, c, b, b, c, d);
      else triangles.push(a, b, c, b, d, c);
    }
  }
  const geometry = new BufferGeometry()
    .setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    .setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
    .setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

export function createVegetableSeedModel(options: FactoryOptions = {}) {
  const root = new Group();
  root.name = spec.targetId;
  const shell = paint('toasted_husk', '#ca6c29');
  const grain = paint('husk_grain', '#ae5d29');
  const tint = paint('team_tint', '#fff0c9', .67, 0, .10);
  const shape = lathe(hullProfile, 20, 'z');
  shape.scale(1, .46, 1);
  mesh(root, 'husk', shape, shell);

  const faces = node(root, 'inlays');
  const marks = node(root, 'husk_ridges');
  for (const y of [-1, 1]) {
    for (const x of [-1, 1]) {
      mesh(faces, 'pale_inlay_' + x + '_' + y, seedInlay(x, y), tint);
      const ridge: Point[] = [[.032, -.438], [.023, -.265], [.023, -.096], [.038, .114], [.025, .265], [.015, .432]]
        .map(([lateral, z]) => [x * lateral, y * hullHeight(lateral, z), z]);
      mesh(marks, 'long_husk_ridge_' + x + '_' + y, sweep(ridge, [.001, .005, .001], 4, 10), grain);
    }
  }
  const [width, height, length] = spec.silhouette.dimensionsMeters;
  return flightModel(root, [width, height, length], options.mergeForExport);
}

