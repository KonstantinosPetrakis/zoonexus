import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import spec from './kikicha.sculpt-spec.json';

export type Point = [x: number, y: number, z: number];
export type Profile = [height: number, width: number, front: number, back: number];
type PathPoint = [x: number, y: number, z: number, width: number, depth: number];
export type Region = 'face' | 'neck' | 'crown' | 'mane' | 'lock' | 'ear' | 'bodice'
  | 'corset' | 'sleeve' | 'hand' | 'skirt' | 'tights' | 'boot' | 'tail' | 'gem';

export interface Surface {
  name: string;
  region: Region;
  geometry: THREE.BufferGeometry;
  patch: [width: number, height: number];
  accent?: 'upper' | 'ruffle' | 'bottom';
  mirrorTexture?: boolean;
}

const { groundY, crownY } = spec.referenceCamera;
export const metersPerPixel = spec.coordinateFrame.exportHeightMeters / (groundY - crownY);
export const atlasSize = spec.performanceBudget.textureSize;
const TAU = 2 * Math.PI;

function curve(rows: number[][], t: number, column: number): number {
  const position = THREE.MathUtils.clamp(t, 0, 1) * (rows.length - 1);
  const index = Math.min(Math.floor(position), rows.length - 2);
  const p0 = rows[Math.max(index - 1, 0)][column];
  const p1 = rows[index][column];
  const p2 = rows[index + 1][column];
  const p3 = rows[Math.min(index + 2, rows.length - 1)][column];
  const f = position - index;
  return p1 + 0.5 * f * ((p2 - p0) + f * ((2 * p0 - 5 * p1 + 4 * p2 - p3)
    + f * (3 * p1 - p0 - 3 * p2 + p3)));
}

function profileAt(rows: Profile[], y: number, column: number): number {
  const next = rows.findIndex(([height]) => height >= y);
  if (next <= 0) return rows[next === 0 ? 0 : rows.length - 1][column];
  const a = rows[next - 1];
  const b = rows[next];
  return THREE.MathUtils.lerp(a[column], b[column], (y - a[0]) / (b[0] - a[0]));
}

function sampleRows(rows: Profile[], steps: number): number[] {
  const start = rows[0][0];
  const end = rows.at(-1)![0];
  const spacing = (end - start) / steps;
  const samples = [start];
  for (const [y] of rows.slice(1)) {
    const from = samples.at(-1)!;
    const subdivisions = Math.max(1, Math.round((y - from) / spacing));
    for (let step = 1; step <= subdivisions; step++) {
      samples.push(THREE.MathUtils.lerp(from, y, step / subdivisions));
    }
  }
  return samples;
}

function grid(
  columns: number, rows: number, sample: (u: number, v: number) => Point,
  reversed = false, closed = true,
): THREE.BufferGeometry {
  const vertices: number[] = [];
  const uv: number[] = [];
  const triangles: number[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      vertices.push(...sample(i / columns, j / rows));
      uv.push(i / columns, j / rows);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const a = j * (columns + 1) + i;
      const b = a + columns + 1;
      if (reversed) triangles.push(a, a + 1, b, a + 1, b + 1, b);
      else triangles.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  if (closed) {
    const normals = geometry.getAttribute('normal');
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let j = 0; j <= rows; j++) {
      const start = j * (columns + 1);
      const end = start + columns;
      a.fromBufferAttribute(normals, start).add(b.fromBufferAttribute(normals, end)).normalize();
      normals.setXYZ(start, a.x, a.y, a.z);
      normals.setXYZ(end, a.x, a.y, a.z);
    }
  }
  return geometry;
}

function verticalLoft(
  profile: Profile[], columns: number, steps: number,
  shape: (point: Point, angle: number) => Point = (point) => point,
): THREE.BufferGeometry {
  const heights = sampleRows(profile, steps);
  return grid(columns, heights.length - 1, (u, v) => {
    const angle = (u - 0.5) * TAU;
    const y = heights[Math.round(v * (heights.length - 1))];
    const width = profileAt(profile, y, 1);
    const front = profileAt(profile, y, 2);
    const back = profileAt(profile, y, 3);
    const z = (front + back) / 2 + (front - back) / 2 * Math.cos(angle);
    return shape([width * Math.sin(angle), y, z], angle);
  }, true);
}

function sweep(path: PathPoint[], segments: number, columns: number): THREE.BufferGeometry {
  const center = (t: number) => new THREE.Vector3(curve(path, t, 0), curve(path, t, 1), curve(path, t, 2));
  const forward = new THREE.Vector3(0, 0, 1);
  return grid(columns, segments, (u, v) => {
    const p = center(v);
    const tangent = center(v + 0.001).sub(center(v - 0.001)).normalize();
    const across = forward.clone().cross(tangent).normalize();
    const outward = tangent.clone().cross(across).normalize();
    const angle = (u - 0.5) * TAU;
    p.addScaledVector(across, Math.sin(angle) * Math.max(0.2, curve(path, v, 3)));
    p.addScaledVector(outward, Math.cos(angle) * Math.max(0.2, curve(path, v, 4)));
    return [p.x, p.y, p.z];
  });
}

function mirror(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const result = geometry.clone();
  result.scale(-1, 1, 1);
  const index = result.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  return result;
}

function bump(x: number, y: number, cx: number, cy: number, rx: number, ry: number): number {
  return Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));
}

function face(): THREE.BufferGeometry {
  return verticalLoft([
    [149, 2, 8, 6], [159, 50, 67, -46], [180, 77, 92, -68],
    [200, 84, 105, -76], [220, 84, 109, -78], [237, 82, 106, -78],
    [253, 78, 102, -77], [266, 76, 101, -75], [280, 73, 103, -73],
    [297, 69, 103, -69], [308, 65, 99, -63], [321, 57, 100, -56],
    [333, 48, 98, -45], [346, 36, 96, -26], [356, 24, 91, -10],
    [364, 12, 77, 23], [368, 2, 53, 50],
  ], 40, 21, ([x, y, z], angle) => {
    const ax = Math.abs(x);
    const brow = 6 * bump(ax, y, 37, 245, 23, 9);
    const eyelid = 6 * bump(ax, y, 38, 263, 22, 10);
    const cheek = 13 * bump(ax, y, 46, 285, 25, 25);
    const bridge = 12 * bump(x, y, 0, 272, 15, 28);
    const nose = 21 * bump(x, y, 0, 297, 13, 10);
    const lip = 12 * bump(x, y, 0, 322, 19, 8);
    z += Math.max(Math.cos(angle), 0) * (brow + eyelid + cheek + bridge + nose + lip);
    return [x, y, z];
  });
}

function crown(): THREE.BufferGeometry {
  return grid(28, 10, (u, v) => {
    const a = (u - 0.5) * TAU;
    const f = Math.max(0, Math.cos(a));
    const end = 265 - 74 * f ** 2 + 10 * Math.sin(a * 4) * f ** 3;
    const radial = Math.sin(v * Math.PI / 2) * (1 - 0.07 * Math.sin(v * 3));
    const x = 120 * Math.sin(a) * radial;
    const y = 123 + (end - 123) * (1 - Math.cos(v * Math.PI / 2)) + 5 * Math.sin(a) * v;
    const z = -4 + 112 * Math.cos(a) * radial;
    return [x, y, z];
  }, true);
}

function mane(): THREE.BufferGeometry {
  const rows = [
    [147, 34, -40, -65], [178, 90, 35, -105], [232, 101, 35, -115],
    [286, 115, 32, -130], [350, 161, 37, -169], [400, 157, 34, -166],
    [465, 176, 15, -192], [527, 187, 14, -186], [577, 174, 9, -158],
    [621, 152, 4, -139], [670, 116, 1, -126],
  ];
  return grid(30, 17, (u, v) => {
    const a = (u - 0.5) * TAU;
    const rw = curve(rows, v, 1);
    const front = curve(rows, v, 2);
    const back = curve(rows, v, 3);
    const root = Math.sin(Math.PI * v * 0.5);
    const scallop = Math.cos(10 * a + 2.2 * Math.sin(v * 11 + a)) * 6 * root;
    const end = v ** 5 * (13 * Math.cos(8 * a + 0.9) + 9 * Math.sin(a * 3));
    const x = (rw + scallop) * Math.sin(a);
    const y = curve(rows, v, 0) + end;
    const z = (front + back) / 2 + ((front - back) / 2 + scallop) * Math.cos(a);
    return [x, y, z];
  }, true);
}

const locks: { name: string; path: PathPoint[]; patch: [number, number] }[] = [
  { name: 'Fringe left', patch: [95, 161], path: [
    [-9, 168, 85, 15, 15], [-53, 187, 91, 27, 23], [-83, 229, 60, 29, 23],
    [-89, 303, 30, 24, 28], [-116, 366, 49, 25, 31], [-96, 419, 83, 26, 28],
    [-65, 452, 106, 23, 23], [-89, 490, 115, 18, 18], [-72, 512, 117, 1, 1],
  ] },
  { name: 'Swept fringe right', patch: [102, 148], path: [
    [-22, 159, 86, 5, 13], [8, 165, 94, 28, 20], [38, 186, 96, 34, 25],
    [66, 225, 85, 32, 23], [88, 253, 56, 27, 23], [95, 296, 30, 23, 25],
    [89, 355, 34, 25, 26], [112, 400, 58, 28, 21], [137, 432, 44, 1, 2],
  ] },
  { name: 'Face frame left', patch: [62, 139], path: [
    [-90, 257, 37, 16, 19], [-112, 312, 22, 23, 26], [-151, 364, 15, 21, 23],
    [-148, 419, 39, 25, 26], [-165, 467, 20, 27, 28], [-170, 538, 27, 24, 25],
    [-195, 578, 15, 14, 16], [-217, 569, 6, 1, 1],
  ] },
  { name: 'Face frame right', patch: [62, 139], path: [
    [92, 259, 29, 17, 20], [119, 320, 20, 21, 28], [152, 361, 17, 22, 28],
    [144, 430, 28, 26, 31], [169, 488, 20, 26, 27], [169, 540, 19, 24, 24],
    [196, 578, 12, 13, 16], [216, 568, 8, 1, 1],
  ] },
  { name: 'Lower curl left', patch: [55, 88], path: [
    [-133, 440, -35, 25, 26], [-148, 528, -8, 27, 31], [-149, 588, 10, 31, 32],
    [-119, 643, 13, 25, 22], [-131, 670, 6, 13, 14], [-158, 669, -3, 1, 1],
  ] },
  { name: 'Lower curl right', patch: [55, 88], path: [
    [131, 435, -32, 23, 28], [151, 520, -9, 28, 31], [147, 581, 9, 30, 28],
    [119, 640, 12, 25, 23], [131, 671, 3, 14, 14], [161, 669, -9, 1, 1],
  ] },
];

function ear(): THREE.BufferGeometry {
  const rows = [
    [92, 0.4, 23, 22], [104, 4, 31, 21], [117, 16, 39, 13],
    [138, 29, 43, -2], [161, 37, 37, -19], [186, 32, 22, -34], [217, 22, 2, -39],
  ] as Profile[];
  return verticalLoft(rows, 14, 8, ([x, y, z], a) => {
    const root = (y - 92) / 125;
    const bowl = 12 * Math.max(0, Math.cos(a)) ** 7 * Math.sin(root * Math.PI);
    return [THREE.MathUtils.lerp(116, 83, root) + x, y, z - bowl];
  });
}

function bodice(): THREE.BufferGeometry {
  return verticalLoft([
    [367, 41, 69, -38], [397, 53, 64, -62], [414, 89, 76, -70],
    [440, 144, 91, -85], [469, 154, 103, -91], [490, 138, 119, -86],
    [517, 133, 134, -82], [549, 127, 133, -82], [581, 117, 122, -85],
    [607, 109, 101, -80], [622, 102, 95, -73],
  ], 24, 12, ([x, y, z], angle) => {
    const lift = 18 * bump(Math.abs(x), y, 55, 531, 46, 48);
    return [x, y, z + lift * Math.max(0, Math.cos(angle))];
  });
}

function corset(): THREE.BufferGeometry {
  return verticalLoft([
    [594, 110, 112, -80], [608, 104, 106, -76], [640, 97, 101, -67],
    [676, 93, 104, -58], [710, 104, 114, -74], [733, 123, 122, -100],
    [758, 137, 126, -119], [773, 135, 115, -121],
  ], 24, 9, ([x, y, z], a) => {
    const f = Math.cos(a);
    const rib = 1.5 * Math.cos(12 * a);
    return [x + Math.sin(a) * rib, y, z + f * rib];
  });
}

function sleeve(): THREE.BufferGeometry {
  const sections = [
    [118, 470, 48, 52], [143, 466, 55, 65], [179, 465, 67, 74],
    [212, 464, 69, 72], [231, 466, 51, 58], [249, 477, 38, 44],
    [262, 477, 38, 45], [271, 477, 36, 43], [307, 478, 34, 38],
    [337, 479, 39, 41], [365, 478, 48, 43], [391, 476, 53, 46],
    [404, 474, 49, 47], [422, 474, 40, 44], [432, 477, 37, 40],
    [470, 479, 29, 37], [508, 479, 29, 37], [519, 479, 27, 34],
    [541, 480, 39, 44], [557, 481, 46, 47], [565, 482, 43, 43], [568, 484, 20, 27],
  ];
  return grid(14, sections.length - 1, (u, v) => {
    const [x, y, ry, rz] = sections[Math.round(v * (sections.length - 1))];
    const a = (u - 0.5) * TAU;
    const cuff = 18 * bump(x, y, 397, 476, 21, 60) * Math.max(0, -Math.sin(a)) ** 6;
    const fold = 1 + 0.07 * Math.sin(a * 6 + x / 18);
    return [x, y + ry * fold * Math.sin(a) - cuff, 7 + rz * fold * Math.cos(a)];
  });
}

function handPalm(): THREE.BufferGeometry {
  return sweep([
    [542, 483, 6, 11, 22], [563, 484, 6, 20, 27], [594, 485, 8, 21, 39],
    [620, 483, 7, 17, 40], [648, 481, 5, 13, 36], [664, 481, 1, 8, 28],
  ], 7, 10);
}

function fingers(): THREE.BufferGeometry {
  const lengths = [
    [50, 485, 679, 38, 508], [32, 474, 711, 29, 477], [12, 473, 722, 12, 474],
    [-10, 473, 716, -12, 478], [-29, 476, 703, -32, 481],
  ];
  const parts = lengths.map(([rootZ, rootY, tipX, tipZ, tipY], index) => {
    const rootX = index === 0 ? 592 : 640;
    const geometry = sweep([
      [rootX, rootY + 9, rootZ * 0.79, 12, 10],
      [rootX + (tipX - rootX) * 0.49, (rootY + tipY) / 2 + 3, rootZ, 8, 9],
      [tipX - 8, tipY + 2, tipZ, 6, 7], [tipX, tipY, tipZ, 0.7, 1.8],
    ], 5, 6);
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setX(i, (index + uv.getX(i)) / lengths.length);
    return geometry;
  });
  const geometry = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return geometry;
}

function skirtPoint(a: number, y: number, size: number, folds: number): Point {
  const progress = THREE.MathUtils.clamp((y - 726) / 350, 0, 1.16);
  const section = Math.sin(progress * 1.38) / Math.sin(1.38);
  const rx = (132 + 170 * section) * size;
  const rz = (106 + 140 * section) * size;
  const wave = 0.73 * Math.cos(17 * a + 1.1 * progress) + 0.27 * Math.sin(31 * a - 1.5 * progress);
  const flare = folds * wave * (0.4 + 0.6 * progress);
  return [(rx + flare) * Math.sin(a), y, -17 + (rz + flare) * Math.cos(a)];
}

function lowerSkirt(bottom: boolean): THREE.BufferGeometry {
  return grid(bottom ? 85 : 68, bottom ? 5 : 6, (u, v) => {
    const a = (u - 0.5) * TAU;
    const rear = (1 - Math.cos(a)) * 0.5;
    const y0 = bottom ? 983 + 29 * rear + 21 * rear ** 4 : 740;
    const y1 = bottom ? 1087 + 42 * rear ** 3 : 995 + 34 * rear + 24 * rear ** 4;
    const t = bottom ? Math.min(v / 0.8, 1) : v;
    const wave = Math.cos(17 * a + t * 1.1);
    const size = bottom ? THREE.MathUtils.lerp(0.91, 1, t) - Math.max(0, v - 0.8) * 0.35 : 0.993;
    const p = skirtPoint(a, THREE.MathUtils.lerp(y0, y1, t), size, bottom ? 10 + 7 * t : 9);
    p[1] += (bottom ? 9 : 7) * wave * t ** 3 - 13 * Math.sin(a) ** 4 * t - (v - t) ** 2 * 60;
    if (bottom && v > 0.8) p[1] -= (v - 0.8) * 31;
    return p;
  }, true);
}

function overskirt(ruffle: boolean): THREE.BufferGeometry {
  return grid(62, ruffle ? 3 : 6, (u, v) => {
    const a = (u - 0.5) * (TAU - 0.74);
    const angle = Math.PI + a;
    const nearFront = Math.abs(a) / (Math.PI - 0.37);
    const y0 = 729 + 32 * nearFront ** 4;
    const y1 = 978 - 194 * nearFront ** 3.2;
    const y = ruffle ? y1 - 5 + v * 45 : THREE.MathUtils.lerp(y0, y1, v);
    const size = ruffle ? THREE.MathUtils.lerp(1.018, 1.074, v) : 1.069;
    const p = skirtPoint(angle, y, size, ruffle ? 4 + 16 * v : 8);
    if (ruffle) p[1] += 7 * Math.cos(17 * angle) * v;
    return p;
  }, true, false);
}

function waistRuffle(): THREE.BufferGeometry {
  return grid(44, 3, (u, v) => {
    const a = (u - 0.5) * TAU;
    const y = (723 + 35 * Math.abs(Math.cos(a)) ** 4) + v * 35;
    const wave = Math.cos(15 * a + v * 0.9) * v;
    const p = skirtPoint(a, y, 1.03 + v * 0.13, 13);
    p[1] += wave * 11;
    return p;
  }, true);
}

function tights(): THREE.BufferGeometry {
  return verticalLoft([
    [824, 85, 93, -103], [941, 79, 77, -111], [1065, 72, 63, -111],
    [1151, 58, 48, -99], [1215, 52, 30, -90], [1250, 52, 24, -106],
    [1308, 53, 11, -121], [1336, 48, 4, -117],
  ], 14, 9, ([x, y, z]) => [82 + x, y, z]);
}

function boot(): THREE.BufferGeometry {
  return verticalLoft([
    [1297, 49, 23, -123], [1305, 69, 19, -137], [1330, 67, 13, -140],
    [1348, 66, 10, -140], [1354, 76, 15, -147], [1399, 73, 9, -145],
    [1409, 65, 1, -138], [1435, 61, -2, -135], [1443, 68, 3, -139],
    [1481, 65, 0, -135], [1490, 55, -8, -125], [1522, 48, -9, -116],
    [1529, 54, -2, -125], [1568, 51, 0, -121], [1576, 45, -6, -115],
    [1595, 46, 22, -121], [1617, 54, 45, -133], [1640, 57, 67, -140],
    [1658, 58, 104, -142], [1694, 59, 111, -143], [1705, 62, 115, -142],
    [1744, 61, 111, -139], [1752, 53, 104, -131], [1752.1, 0.6, -17, -19],
  ], 16, 23, ([x, y, z], a) => {
    const arch = Math.exp(-(((z + 49) / 30) ** 4))
      * THREE.MathUtils.smoothstep(y, 1685, 1750) * 51;
    const tongue = THREE.MathUtils.smoothstep(1326 - y, 0, 29) * Math.cos(a) ** 6 * 13;
    const lateral = Math.max(Math.sin(a), 0) ** 8;
    const buckle = 15 * lateral * (bump(x, y, x, 1375, 40, 23) + bump(x, y, x, 1460, 40, 20)
      + bump(x, y, x, 1547, 40, 18));
    return [84 + x + buckle, y - arch - tongue, z];
  });
}

function tail(): THREE.BufferGeometry {
  return sweep([
    [0, 763, -91, 25, 27], [-5, 818, -199, 27, 33], [-18, 932, -302, 29, 32],
    [-63, 1083, -358, 31, 34], [-148, 1204, -420, 31, 33],
    [-260, 1259, -515, 29, 31], [-359, 1237, -610, 29, 29],
    [-396, 1171, -664, 31, 31], [-404, 1129, -666, 26, 26],
    [-404, 1107, -663, 16, 17], [-403, 1098, -659, 0.5, 0.5],
  ], 28, 12);
}

function pendant(): THREE.BufferGeometry {
  const perimeter: [number, number][] = [
    [-0.5, -20], [8, -14], [15, -3], [12, 7], [0, 20], [-11, 8], [-15, 0], [-10, -12],
  ];
  return grid(8, 3, (u, v) => {
    const [x, y] = perimeter[Math.round(8 * u) % 8];
    const radius = [0.04, 0.75, 1, 0.96][Math.round(v * 3)];
    const depth = [119, 116, 110, 98][Math.round(v * 3)];
    return [x * radius, 455 + y * radius, depth];
  }, true);
}

export function createKikichaSurfaces(): Surface[] {
  const surfaces: Surface[] = [];
  const add = (name: string, region: Region, patch: Surface['patch'], geometry: THREE.BufferGeometry,
    accent?: Surface['accent']) => surfaces.push({ name, region, patch, geometry, accent });
  const pair = (name: string, region: Region, patch: Surface['patch'], geometry: THREE.BufferGeometry) => {
    surfaces.push({ name: name + ' L', region, patch, geometry });
    surfaces.push({ name: name + ' R', region, patch, geometry: mirror(geometry), mirrorTexture: true });
  };
  add('Face', 'face', [283, 204], face());
  add('Neck and choker', 'neck', [105, 48], verticalLoft([
    [336, 38, 63, -35], [359, 39, 71, -39], [376, 42, 67, -43],
    [399, 46, 66, -46], [423, 61, 68, -58],
  ], 18, 6));
  add('Hair crown', 'crown', [204, 95], crown());
  add('Rear waves', 'mane', [294, 201], mane());
  locks.forEach(({ name, path, patch }) => add(name, 'lock', patch, sweep(path, 17, 8)));
  pair('Cat ear', 'ear', [112, 91], ear());
  add('Bodice and embroidery', 'bodice', [247, 145], bodice());
  add('Boned corset', 'corset', [207, 98], corset());
  pair('Puff sleeve and bracer', 'sleeve', [142, 186], sleeve());
  pair('Palm', 'hand', [98, 43], handPalm());
  pair('Fingers', 'hand', [110, 43], fingers());
  add('Underskirt', 'skirt', [272, 117], lowerSkirt(false));
  add('Scalloped lower hem', 'skirt', [338, 63], lowerSkirt(true), 'bottom');
  add('Split overskirt', 'skirt', [311, 127], overskirt(false), 'upper');
  add('Overskirt ruffle', 'skirt', [313, 46], overskirt(true), 'ruffle');
  add('Waist frill', 'skirt', [216, 45], waistRuffle(), 'ruffle');
  pair('Tights', 'tights', [118, 124], tights());
  pair('Platform boot', 'boot', [220, 216], boot());
  add('Hooked cat tail', 'tail', [145, 194], tail());
  add('Faceted violet pendant', 'gem', [68, 56], pendant());
  return surfaces;
}

export type AtlasPlacement = [left: number, top: number, width: number, height: number];
export type KikichaAtlas = { texture: THREE.Texture; placements: Map<string, AtlasPlacement> };

export function atlasKey(surface: Surface): string {
  return surface.mirrorTexture ? surface.name.replace(/ R$/, ' L') : surface.name;
}

export function assembleKikicha(
  surfaces: Surface[], atlas?: KikichaAtlas, merged = false,
): THREE.Group {
  const root = new THREE.Group();
  root.name = spec.targetId;
  const geometryByMaterial = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
  const cloth = new THREE.MeshStandardMaterial({
    name: 'Kikicha | diffuse atlas', color: atlas ? 0xffffff : 0x8c8699,
    map: atlas?.texture, roughness: 0.86, side: THREE.DoubleSide,
  });
  const satin = cloth.clone();
  satin.name = 'Kikicha | leather and hair';
  satin.roughness = 0.58;
  const meshes: Record<string, THREE.Mesh> = {};

  for (const surface of surfaces) {
    const geometry = surface.geometry.clone();
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) position.setY(i, groundY - position.getY(i));
    // The sculpt uses down-positive image coordinates. Reverse winding on conversion to Y up.
    const index = geometry.getIndex()!;
    for (let i = 0; i < index.count; i += 3) {
      const b = index.getX(i + 1);
      index.setX(i + 1, index.getX(i + 2));
      index.setX(i + 2, b);
    }
    const normal = geometry.getAttribute('normal');
    for (let i = 0; i < normal.count; i++) normal.setY(i, -normal.getY(i));
    geometry.scale(metersPerPixel, metersPerPixel, metersPerPixel);
    if (atlas) {
      const [x, y, w, h] = atlas.placements.get(atlasKey(surface))!;
      const uv = geometry.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, (x + uv.getX(i) * w) / atlasSize, 1 - (y + uv.getY(i) * h) / atlasSize);
      }
    }
    const material = ['crown', 'mane', 'lock', 'ear', 'boot', 'corset', 'tail'].includes(surface.region)
      ? satin : cloth;
    if (merged) {
      const bucket = geometryByMaterial.get(material) ?? [];
      bucket.push(geometry);
      geometryByMaterial.set(material, bucket);
      continue;
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = surface.name;
    mesh.castShadow = true;
    meshes[surface.name] = mesh;
    root.add(mesh);
  }

  for (const [material, geometries] of geometryByMaterial) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.name = material.name;
    root.add(mesh);
    geometries.forEach((geometry) => geometry.dispose());
  }
  if (!merged) {
    root.userData.sculptRuntime = { nodes: meshes, meshes, sockets: {}, colliders: {}, destructionGroups: {} };
  }
  return root;
}
