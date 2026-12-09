import { Group, IcosahedronGeometry, SphereGeometry } from 'three';
import { bevelBox, hoop, leaf, mesh, node, paint, slab, sweep, type Point } from '../../shared/harvestGeometry';

export function barrelLid(primal: boolean, diameter: number) {
  const root = new Group();
  root.name = 'gear_minion_melee_barrel_lid_shield' + (primal ? '_primal_harvest' : '');
  const radius = diameter / 2;
  const iron = paint('hammered_iron', '#6c6562', .64, .50);
  const bolt = paint('iron_rivets', '#8b7970', .58, .55);
  const blue = paint('team_accent', '#3aa3b5');
  const leather = paint('strap_leather', '#543628');
  const woods = ['#a46a35', '#b7773b', '#c48a47', '#b37436', '#a16b3a'].map((color, i) => paint('oak_stave_' + i, color));

  const staves = node(root, 'oak_staves');
  const boardRadius = radius - .027;
  const cutoff = [-.985, -.64, -.23, .25, .65, .985];
  for (let index = 0; index < woods.length; index++) {
    const left = cutoff[index] * boardRadius + .0018;
    const right = cutoff[index + 1] * boardRadius - .0018;
    const upper = Array.from({ length: 5 }, (_, sample) => {
      const x = left + (right - left) * sample / 4;
      return [x, Math.sqrt(boardRadius ** 2 - x ** 2)] as const;
    });
    const outline = [...upper, ...[...upper].reverse().map(([x, y]) => [x, -y] as const)];
    mesh(staves, 'oak_board_' + index, slab(outline, .033, .0015), woods[index]);
    for (let grain = 0; grain < 2; grain++) {
      const x = left + (right - left) * (grain ? .69 : .34);
      const y = Math.sqrt(boardRadius ** 2 - x ** 2) * (.75 - .13 * grain);
      const grainBand = mesh(staves, 'grain_' + index + '_' + grain, sweep([
        [x, -.9 * y, .017], [x - .008, -.43 * y, .017], [x + .005, .24 * y, .017], [x + .009, y, .017],
      ], [.0005, .0019, .0007], 4, 8), woods[(index + (grain ? 3 : 1)) % woods.length]);
      grainBand.userData.explodeWithParent = true;
    }
  }

  const rim = node(root, 'iron_rim');
  mesh(rim, 'forged_ring', hoop(radius, .048, .036, 28, 'z'), iron);
  for (let index = 0; index < 4; index++) {
    const angle = Math.PI * index / 2;
    const r = radius - .015;
    const rivet = mesh(rim, 'rim_rivet_' + index, new SphereGeometry(.0125, 7, 4), bolt, [r * Math.sin(angle), r * Math.cos(angle), .025]);
    rivet.scale.z = .52;
    const wrap = angle + Math.PI / 4;
    const x = Math.sin(wrap) * (radius - .009);
    const y = Math.cos(wrap) * (radius - .009);
    for (const offset of [-.008, .008]) {
      const binding = mesh(rim, 'rim_binding_' + index + '_' + offset, bevelBox(.017, .043, .058, .008),
        blue, [x + Math.cos(wrap) * offset, y - Math.sin(wrap) * offset, 0]);
      binding.rotation.z = -wrap;
    }
  }

  const grip = node(root, 'rear_grip');
  const strap = node(root, 'forearm_strap');
  mesh(grip, 'wood_grip', sweep([[-.077, .058, -.025], [-.058, .058, -.060], [.058, .058, -.060], [.077, .058, -.025]],
    [.0125, .0134], 7, 10), woods[3]);
  const leatherBand = mesh(strap, 'leather_band', sweep([
    [-.080, -.062, -.024], [-.059, -.067, -.055], [0, -.069, -.070], [.060, -.067, -.055], [.080, -.062, -.024],
  ], [.010, .012], 6, 12), leather);
  leatherBand.scale.y = 1.35;
  leatherBand.position.y = .023;
  for (const [parent, y] of [[grip, .058], [strap, -.068]] as const) {
    for (const side of [-1, 1]) {
      mesh(parent, 'backplate_' + side, bevelBox(.033, .056, .014, .004), iron, [side * .08, y, -.020]);
      for (const offset of [-.016, .016]) {
        const rivet = mesh(parent, 'rear_rivet_' + side + '_' + offset, new SphereGeometry(.0065, 6, 4), bolt,
          [side * .08, y + offset, -.030]);
        rivet.scale.z = .55;
      }
    }
  }
  node(grip, 'grip_anchor', [0, .058, -.057]);
  node(strap, 'forearm_anchor', [0, -.068, -.048]);
  if (!primal) return root;

  const vines = node(root, 'rim_vines');
  const olive = paint('olive_vine', '#727235');
  const leafPaint = paint('deep_green_leaves', '#465d2c');
  const leafLight = paint('olive_leaves', '#667c32');
  for (let index = 0; index < 4; index++) {
    const points: Point[] = Array.from({ length: 10 }, (_, i) => {
      const t = i / 9;
      const angle = index * Math.PI / 2 + (t - .5) * 1.18;
      const r = radius - .032 + Math.sin(t * 8.4 + index) * .013;
      return [r * Math.cos(angle), r * Math.sin(angle), .033 + .009 * Math.cos(t * 6)];
    });
    mesh(vines, 'laced_vine_' + index, sweep(points, [.003, .010, .008, .003], 6, 17), olive);
    const [x, y, z] = points[5];
    const foliage = mesh(vines, 'rim_leaf_' + index, leaf(.064, .043, .012), leafLight, [x, y, z]);
    foliage.rotation.set(-Math.PI / 2 + .16, 0, .75 + index * Math.PI / 2, 'ZYX');
  }

  const badge = node(root, 'primal_ornament', [0, 0, .023]);
  for (let index = 0; index < 9; index++) {
    const foliage = mesh(badge, 'rosette_leaf_' + index, leaf(.090 + (index % 2) * .014, .051, .016),
      index % 3 ? leafPaint : leafLight, [0, 0, .009]);
    foliage.rotation.set(-Math.PI / 2, 0, index * 2 * Math.PI / 9, 'ZYX');
  }
  const amber = paint('pumpkin_crystal', '#e78c30', .40, 0, .18);
  const amberShade = paint('pumpkin_crystal_edge', '#c9631b', .47, 0, .12);
  for (let i = -2; i <= 2; i++) {
    const gem = mesh(badge, 'amber_lobe_' + i, new IcosahedronGeometry(.044, 1), i % 2 ? amberShade : amber, [i * .014, 0, .037 - Math.abs(i) * .006]);
    gem.scale.set(.61, 1 - Math.abs(i) * .12, .53);
    gem.rotation.z = i * .108;
  }
  mesh(badge, 'amber_stem', sweep([[0, .037, .04], [.002, .058, .046], [.012, .066, .049], [.020, .058, .050]],
    [.009, .007, .002], 6, 8), amberShade);
  return root;
}

