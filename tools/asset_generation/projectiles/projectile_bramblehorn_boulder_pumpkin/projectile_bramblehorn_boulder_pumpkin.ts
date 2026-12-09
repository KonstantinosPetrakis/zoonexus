import { BufferAttribute, BufferGeometry, Group, type MeshStandardMaterial } from 'three';
import { flightModel, leaf, mesh, node, paint, sweep, type FactoryOptions, type Point } from '../../shared/harvestGeometry';
import spec from './projectile_bramblehorn_boulder_pumpkin.sculpt-spec.json';

const sections = [
  [-.51, .09, -.045, -.035], [-.446, .255, -.012, .008], [-.31, .357, -.024, -.019],
  [-.14, .339, .016, .015], [.034, .298, .021, .028], [.205, .235, .018, .008],
  [.38, .117, .025, .031], [.525, 0, .040, .051],
] as const;

function outline(section: number, angle: number, lift = 0): Point {
  const [z, size, x, y] = sections[section];
  const radius = size * (1 + .10 * Math.cos(angle * 5 + section * .38) + .10 * Math.sin(angle - .34)) + lift;
  return [x + radius * Math.cos(angle), y + radius * .89 * Math.sin(angle), z];
}

function alongZ(z: number, angle: number, lift: number): Point {
  const next = sections.findIndex(([depth]) => z < depth);
  const a = outline(next - 1, angle, lift);
  const b = outline(next, angle, lift);
  const t = (z - a[2]) / (b[2] - a[2]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z];
}

export function createBramblehornPumpkinModel(options: FactoryOptions = {}) {
  const root = new Group();
  root.name = spec.targetId;
  const darkSoil = paint('dark_earth', '#664532');
  const terracotta = paint('rust_rind', '#a04b2d');
  const orange = paint('orange_rind', '#c36a32');
  const vine = paint('dark_olive_bramble', '#4d5730');
  const thorn = paint('thorn_young_tip', '#818043');
  const ember = paint('ember_fissure', '#ffbf51', .56, 0, .72);
  const glyph = paint('emerald_glyph', '#7a9b40', .73, 0, .19);

  const rind = node(root, 'rind');
  const sides = 12;
  const faces = new Map<MeshStandardMaterial, number[]>();
  function face(material: MeshStandardMaterial, a: Point, b: Point, c: Point) {
    const positions = faces.get(material) ?? [];
    positions.push(...a, ...b, ...c);
    faces.set(material, positions);
  }
  for (let side = 0; side < sides; side++) {
    const a = 2 * Math.PI * side / sides;
    const b = 2 * Math.PI * (side + 1) / sides;
    face(darkSoil, [0, 0, sections[0][0]], outline(0, b), outline(0, a));
    for (let ring = 0; ring < sections.length - 1; ring++) {
      const back = ring < 2 && side % 3 !== 0;
      const basal = Math.sin(a + .24) < -.65;
      const material = back || basal ? darkSoil : (ring + side * 3) % 4 === 0 ? orange : terracotta;
      const p = outline(ring, a);
      const q = outline(ring, b);
      const r = outline(ring + 1, a);
      face(material, p, q, r);
      if (ring < sections.length - 2) face(material, r, q, outline(ring + 1, b));
    }
  }
  for (const [material, positions] of faces) {
    const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(positions.length * 2 / 3), 2));
    geometry.computeVertexNormals();
    mesh(rind, material.name + '_facets', geometry, material);
  }
  for (const [index, [name, center]] of ([['rear', -.295], ['front', .105]] as const).entries()) {
    const binding = node(root, 'binding_vine_' + name);
    const points: Point[] = Array.from({ length: 21 }, (_, i) => {
      const a = 2 * Math.PI * i / 20;
      return alongZ(center + .030 * Math.sin(a * 2 + index), a, .012);
    });
    mesh(binding, 'encircling_vine_' + name, sweep(points, [.035, .032, .040, .032, .035], 6, 27), vine);
    for (let i = 0; i < 6; i++) {
      const a = (i + .35) * Math.PI / 3 + index * .15;
      const z = center + .030 * Math.sin(a * 2 + index);
      mesh(binding, 'vine_thorn_' + name + '_' + i, sweep([
        alongZ(z, a, .016), alongZ(z - .016, a + .043, .064), alongZ(z - .059, a + .089, .077),
      ], [.028, .020, .001], 5, 6), thorn);
    }
  }
  const seam = node(root, 'inner_seam');
  mesh(seam, 'lit_jagged_break', sweep([
    alongZ(-.25, .21, -.002), alongZ(-.175, .42, -.011), alongZ(-.13, .34, -.001),
    alongZ(-.067, .52, -.003), alongZ(-.041, .43, .002), alongZ(.015, .59, -.009),
    alongZ(.080, .54, -.009),
  ], [.002, .012, .008, .002], 4, 16), ember);
  const insignia = node(root, 'glyphs');
  for (const [i, angle] of [.92, 1.60, 2.23].entries()) {
    const mark = mesh(insignia, 'rind_leaf_glyph_' + i, leaf(.113, .064, .006), glyph, alongZ(-.162, angle, .005));
    mark.rotation.set(0, .34 - i * .30, angle - Math.PI / 2);
  }

  const [width, height, length] = spec.silhouette.dimensionsMeters;
  return flightModel(root, [width, height, length], options.mergeForExport);
}

