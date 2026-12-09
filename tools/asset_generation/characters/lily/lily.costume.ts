import { DoubleSide, Group, MathUtils } from 'three';
import {
  at, ellipsoid, line, material, mesh, part, sectionGeometry, sweep,
  type Point, type Section,
} from './lily.geometry';

const skin = material('warm_skin', '#e7ac86', 0.74);
const linen = material('ivory_linen', '#f5dfb1', 0.92);
const lining = material('linen_shadow', '#dabd8d', 0.93);
const olive = material('olive_corset', '#4b642a', 0.86);
const stitching = material('olive_stitching', '#849049', 0.88);
const leaf = material('leaf_fabric', '#658234', 0.88);
const leafDark = material('dark_leaf_fabric', '#4e6f2b', 0.89);
const petal = material('tangerine_skirt', '#d97523', 0.88);
const trim = material('stitched_amber_hems', '#eb9b40', 0.87);
const tights = material('brown_stockings', '#473831', 0.98);
const boot = material('walnut_leather', '#633b2c', 0.82);
const collar = material('worn_leather_edges', '#875839', 0.77);
const sole = material('stacked_leather', '#41302a', 0.92);
const lace = material('orange_bootlaces', '#df7c2d', 0.94);
const brass = material('antique_brass', '#aa803d', 0.58, 0.34);
linen.side = DoubleSide;
petal.side = DoubleSide;

type WaistSection = readonly [y: number, xRadius: number, zRadius: number, z: number];

function torso(sections: readonly WaistSection[], ripple: number) {
  return sectionGeometry(sections.length * 5, 48, (u, t) => {
    const position = t * (sections.length - 1);
    const index = Math.min(sections.length - 2, Math.floor(position));
    const weight = position - index;
    const [y, rx, rz, z] = sections[index].map((value, i) => MathUtils.lerp(value, sections[index + 1][i], weight));
    const a = u * Math.PI * 2;
    const pleat = 1 + ripple * Math.sin(a * 12 + t * 5);
    return at([-Math.sin(a) * rx * pleat, y + ripple * 8 * Math.cos(a * 10), z + Math.cos(a) * rz * pleat]);
  });
}

function buildTorso(root: Group) {
  const bodice = part(root, 'bodice');
  ellipsoid(bodice, 'bare_shoulders', skin, [0, 183, 0], [59, 20, 23]);
  mesh(bodice, 'gathered_chemise', torso([
    [186, 54, 22, 0], [195, 53, 26, 2], [209, 42, 26, 6], [219, 35, 22, 5], [227, 30, 18, 3],
  ], 0.042), linen);
  const neckline = Array.from({ length: 41 }, (_, i): Point => {
    const a = i * Math.PI / 20;
    return [55 * Math.sin(a), 189 + 7 * Math.cos(a) ** 2, 24 * Math.cos(a) + 2];
  });
  line(bodice, 'green_neckline_binding', olive, neckline, 1.65);
  for (let i = 0; i < neckline.length - 1; i += 2) {
    const [x, y, z] = neckline[i];
    ellipsoid(bodice, `neckline_scallop_${i}`, linen, [x, y - 2.2, z], [2.4, 3, 1.6]);
  }
  mesh(bodice, 'fitted_corset', torso([
    [215, 37, 24, 2], [228, 35, 25, 2], [248, 28, 22, 1], [271, 34, 24, 0],
    [287, 45, 28, 0], [294, 35, 23, 0],
  ], 0.013), olive);
  for (const side of [-1, 1]) {
    for (const depth of [-1, 1]) {
      line(bodice, `corset_boning_${side}_${depth}`, stitching, [
        [side * 21, 220, depth * 21 + 2], [side * 17, 246, depth * 19 + 1],
        [side * 16, 269, depth * 22], [side * 23, 288, depth * 25],
      ], 0.85);
    }
  }
  for (let row = 0; row < 3; row++) {
    const y = 235 + row * 16;
    const z = row === 0 ? 27 : 24;
    ellipsoid(bodice, `carrot_closure_${row}`, petal, [1.5, y, z], [7, 2.7, 2.8]);
    ellipsoid(bodice, `carrot_closure_leaves_${row}`, leaf, [-5, y, z], [2.4, 3, 2]);
  }
}

function buildArm(root: Group, side: number) {
  const arm = part(root, side > 0 ? 'arm_left' : 'arm_right');
  const row = (x: number, y: number, z: number, width: number, depth: number): Section =>
    [[side * x, y, z], width, depth];
  mesh(arm, 'gathered_sleeve', sweep([
    row(40, 199, 1, 16, 17), row(59, 198, 0, 21, 21), row(80, 196, -2, 16, 18),
    row(103, 205, -2, 17, 18), row(126, 206, -1, 23, 20),
    row(141, 207, 0, 16, 15), row(148, 207, 0, 7, 7),
  ], { ripple: 0.125, sides: 22 }), linen);
  mesh(arm, 'wrist_binding', sweep([
    row(145, 207, 0, 9.5, 8.5), row(151, 208, 0, 9, 8),
  ]), olive);
  mesh(arm, 'wrist_frill', sweep([
    row(150, 208, 0, 8, 8), row(155, 208, 0, 12, 8), row(161, 208, 0, 8, 6),
  ], { ripple: 0.21 }), linen);
  mesh(arm, 'hand', sweep([
    row(156, 207, 0, 5, 6), row(169, 210, 0, 8, 7), row(177, 210, 0, 5, 6),
  ]), skin);
  const fingertips = [
    [185, 225, 7, 3], [199, 218, 1, 2.7], [205, 210, -2, 2.5],
    [201, 205, -4, 2.25], [193, 204, -6, 2.1],
  ];
  for (const [i, [x, y, z, width]] of fingertips.entries()) {
    mesh(arm, `finger_${i}`, sweep([
      row(i ? 171 : 166, i ? 213 - i * 1.4 : 214, i ? z * 0.65 : 3, width, width),
      row((175 + x) / 2, (210 + y) / 2, z, width, width * 0.85),
      row(x, y, z, 0.8, 0.9),
    ], { sides: 8 }), skin);
  }
}

type SkirtLayer = {
  name: string;
  start: number;
  end: number;
  radius: number;
  depth: number;
  folds: number;
  trimRadius: number;
  flare: number;
};

function skirtLayer(skirt: Group, cloth: typeof linen, edge: typeof linen, layer: SkirtLayer) {
  const { name, start, end, radius, depth, folds, trimRadius, flare } = layer;
  function fold(a: number, t: number): Point {
    const expansion = t ** flare;
    const amplitude = Math.sin(t * Math.PI * 0.58);
    const wave = Math.sin(a * folds + t * 2.2);
    return [
      -Math.sin(a) * (37 + (radius - 37) * expansion + 6 * amplitude * wave),
      MathUtils.lerp(start, end, t) + amplitude * (5 * Math.sin(a * folds + 0.8) - 5 * Math.cos(a)),
      Math.cos(a) * (24 + (depth - 24) * expansion + 6 * amplitude * wave),
    ];
  }
  mesh(skirt, name, sectionGeometry(14, 72, (u, t) => at(fold(u * Math.PI * 2, t))), cloth);
  const hem = Array.from({ length: 97 }, (_, i) => fold(i * Math.PI / 48, 1));
  line(skirt, `${name}_hem`, edge, hem, trimRadius);
}

function buildSkirt(root: Group) {
  const skirt = part(root, 'layered_skirt');
  skirtLayer(skirt, linen, lining, {
    name: 'cream_underskirt', start: 288, end: 365, radius: 96, depth: 60, folds: 12, trimRadius: 1.65, flare: 1.19,
  });
  skirtLayer(skirt, petal, trim, {
    name: 'orange_ruffle', start: 277, end: 343, radius: 92, depth: 58, folds: 10, trimRadius: 1.5, flare: 0.82,
  });
  for (let i = 0; i < 10; i++) {
    const a = (i + 0.1) / 10 * Math.PI * 2;
    const end = 317 + (i % 3) * 7;
    const finish = i % 2 ? leaf : leafDark;
    const plane: Point[] = [
      [-35 * Math.sin(a), 271, 24 * Math.cos(a)],
      [-54 * Math.sin(a), 295, 38 * Math.cos(a)],
      [-73 * Math.sin(a + 0.03), end - 7, 53 * Math.cos(a + 0.03)],
      [-89 * Math.sin(a + 0.10), end, 59 * Math.cos(a + 0.10)],
    ];
    const width = [7, 19, 16, 0.5];
    const panels: Section[] = plane.map((point, index) => [point, width[index], index === 3 ? 0.55 : 2.1]);
    mesh(skirt, `leaf_panel_${i}`, sweep(panels, {
      sides: 12, segments: 14, forward: at([-Math.sin(a), 557, Math.cos(a)]),
    }), finish);
    line(skirt, `leaf_midrib_${i}`, stitching, plane.map(([x, y, z]) =>
      [x - 2.2 * Math.sin(a), y, z + 2.2 * Math.cos(a)]), 0.7);
  }
}

function buildBoot(root: Group, side: number) {
  const leg = part(root, side > 0 ? 'leg_left' : 'leg_right');
  const row = (x: number, y: number, z: number, width: number, depth: number): Section =>
    [[side * x, y, z], width, depth];
  mesh(leg, 'stocking', sweep([
    row(24, 300, 1, 25, 28), row(25, 353, 1, 25, 24), row(27, 388, -1, 22, 22),
    row(30, 418, -4, 18, 19), row(33, 454, -7, 18, 19), row(35, 480, -7, 16, 17),
  ], { sides: 22 }), tights);
  mesh(leg, 'boot_shaft', sweep([
    row(33, 443, -6, 24, 21), row(34, 462, -5, 23, 23), row(35, 490, -4, 16, 18),
    row(37, 515, -3, 16, 17), row(38, 539, 1, 22, 21), row(38, 550, 4, 20, 20),
  ], { ripple: 0.052, sides: 22 }), boot);
  ellipsoid(leg, 'rounded_toe', boot, [side * 38, 537, 21], [25, 17, 32]);
  ellipsoid(leg, 'welt', collar, [side * 38, 547, 17], [26, 6, 36]);
  ellipsoid(leg, 'leather_sole', sole, [side * 38, 551, 17], [27, 6, 37]);
  mesh(leg, 'rolled_boot_cuff', sweep([
    row(33, 439, -6, 24, 22), row(33, 444, -6, 27, 23),
    row(34, 461, -5, 25, 24), row(34, 465, -5, 24, 23),
  ], { sides: 24 }), collar);
  for (let i = 0; i < 9; i++) {
    const a = i * Math.PI * 2 / 9;
    const x = side * 34 + Math.sin(a) * 23;
    const z = -5 + Math.cos(a) * 22;
    mesh(leg, `cuff_leaf_${i}`, sweep([
      [[x, 462, z], 4, 2], [[x + Math.sin(a) * 4, 471, z + Math.cos(a) * 3], 5, 2],
      [[x + Math.sin(a) * 6, 478, z + Math.cos(a) * 5], 0.5, 0.55],
    ], { sides: 8 }), i % 2 ? leaf : leafDark);
  }
  for (let i = 0; i < 6; i++) {
    const y = 470 + i * 9;
    const cx = side * (34 + i * 0.65);
    const z = 18 - 2.3 * Math.sin(i * 0.75) + (i === 5 ? 2 : 0);
    for (const edge of [-1, 1]) {
      ellipsoid(leg, `eyelet_${i}_${edge}`, brass, [cx + edge * 6, y, z], [1.6, 1.35, 1.5]);
      if (i === 5) continue;
      line(leg, `cross_lace_${i}_${edge}`, lace, [
        [cx + edge * 6, y, z + 0.7], [cx, y + 4.5, z + 2.1], [cx - edge * 6, y + 9, z + 0.4],
      ], 0.91);
    }
  }
  for (const edge of [-1, 1]) {
    const cx = side * 34;
    line(leg, `tied_lace_${edge}`, lace, [
      [cx, 467, 21], [cx + edge * 10, 464, 22], [cx + edge * 13, 473, 23],
      [cx + edge * 8, 478, 22], [cx, 467, 21], [cx + edge * 5, 490, 17],
    ], 1.1);
  }
}

export function buildCostume(root: Group, includeAppendages: boolean) {
  buildTorso(root);
  buildSkirt(root);
  for (const side of [-1, 1]) {
    buildArm(root, side);
    buildBoot(root, side);
  }
  if (!includeAppendages) return;
  const tail = part(root, 'tail');
  ellipsoid(tail, 'cottontail', linen, [0, 271, -34], [17, 18, 15]);
  for (let i = 0; i < 7; i++) {
    const a = i * Math.PI * 2 / 7;
    ellipsoid(tail, `fur_tuft_${i}`, linen,
      [10 * Math.sin(a), 269 + 10 * Math.cos(a), -43 - (i % 2) * 2], [7, 8, 7]);
  }
}
