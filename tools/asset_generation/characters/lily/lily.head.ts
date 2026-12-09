import { CanvasTexture, Color, Group, MathUtils, SRGBColorSpace } from 'three';
import {
  at, ellipsoid, line, material, mesh, part, sectionGeometry, sweep,
  type Point, type Section,
} from './lily.geometry';

const faceCrop = { left: 343, top: 100, width: 74, height: 60 };
const headTop = 90;
const chin = 156;
// Cross sections assembled from the front outline and the right-profile jaw and nose.
const headSlices = [
  [90, 1, 0, 3], [95, 22, -1, 25], [103, 32, -1, 33], [115, 34, 1, 34],
  [125, 31, 3, 32], [134, 28, 4, 33], [142, 23, 7, 29], [149, 16, 11, 24],
  [154, 9, 15, 17], [156, 0.5, 15, 1],
] as const;
const skin = material('warm_skin', '#e7ac86', 0.74);
const copper = material('copper_hair', '#a94b17', 0.67);
const ginger = material('ginger_hair', '#c9631b', 0.64);
const amber = material('amber_hair', '#da7c27', 0.59);
const shadow = material('russet_hair', '#8e3b12', 0.71);
const band = material('olive_headband', '#53712c', 0.8);

function headSurface(u: number, t: number) {
  const y = MathUtils.lerp(headTop, chin, t);
  const row = headSlices.findIndex(([end]) => end >= y);
  const previous = headSlices[Math.max(0, row - 1)];
  const next = headSlices[Math.max(1, row)];
  const blend = (y - previous[0]) / (next[0] - previous[0]);
  const angle = u * Math.PI * 2;
  const x = -Math.sin(angle) * MathUtils.lerp(previous[1], next[1], blend);
  const front = Math.cos(angle);
  const nose = 10 * Math.exp(-((x / 8) ** 2) - (((y - 133) / 5.5) ** 2)) * Math.max(0, front);
  const z = MathUtils.lerp(previous[2], next[2], blend) +
    front * MathUtils.lerp(previous[3], next[3], blend) + nose;
  return at([x, y, z]);
}

async function bakeFace() {
  const image = new Image();
  image.src = new URL('./lily_face_albedo.png', import.meta.url).href;
  await image.decode();
  const source = document.createElement('canvas');
  source.width = image.naturalWidth;
  source.height = image.naturalHeight;
  const sourceContext = source.getContext('2d');
  if (!sourceContext) throw new Error('Lily face projection requires a 2D canvas');
  sourceContext.drawImage(image, 0, 0);
  const reference = sourceContext.getImageData(0, 0, source.width, source.height).data;
  const bake = document.createElement('canvas');
  bake.width = 512;
  bake.height = 256;
  const context = bake.getContext('2d');
  if (!context) throw new Error('Lily face bake requires a 2D canvas');
  const albedo = context.createImageData(bake.width, bake.height);
  const base = [231, 172, 134];
  for (let row = 0; row < bake.height; row++) {
    const t = 1 - row / (bake.height - 1);
    for (let col = 0; col < bake.width; col++) {
      const u = col / (bake.width - 1);
      const { x } = headSurface(u, t);
      const y = MathUtils.lerp(headTop, chin, t);
      const sx = Math.floor((x + 380 - faceCrop.left) * source.width / faceCrop.width);
      const sy = Math.floor((y - faceCrop.top) * source.height / faceCrop.height);
      const pixel = (row * bake.width + col) * 4;
      const index = (sy * source.width + sx) * 4;
      const inside = sx >= 0 && sx < source.width && sy >= 0 && sy < source.height;
      const center = MathUtils.smoothstep(Math.cos(u * Math.PI * 2), 0.47, 0.82);
      const forehead = MathUtils.smoothstep(y, 106, 117);
      const jaw = 1 - MathUtils.smoothstep(y, 150, 156);
      const opacity = inside ? center * forehead * jaw : 0;
      for (let channel = 0; channel < 3; channel++) {
        albedo.data[pixel + channel] = MathUtils.lerp(base[channel], reference[index + channel] ?? base[channel], opacity);
      }
      albedo.data[pixel + 3] = 255;
    }
  }
  context.putImageData(albedo, 0, 0);
  const texture = new CanvasTexture(bake);
  texture.name = 'lily_face_albedo';
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const leftEar: Section[] = [
  [[15, 90, 0], 5, 4], [[17, 72, -3], 8, 5], [[25, 53, -3], 12, 6],
  [[35, 29, -2], 12, 6], [[43, 13, 1], 6, 4], [[47, 7, 2], 0.5, 0.6],
];
const rightEar: Section[] = [
  [[-23, 91, -2], 5, 4], [[-28, 72, -1], 7, 6], [[-34, 49, 1], 11, 6],
  [[-46, 42, 4], 13, 8], [[-57, 47, 10], 14, 7], [[-61, 58, 18], 8, 5],
  [[-61, 71, 23], 0.8, 0.8],
];

function buildEar(root: Group, name: string, sections: Section[]) {
  const finish = material('ear_fur', '#ffffff', 0.87);
  finish.vertexColors = true;
  const outside = new Color('#e4aa71');
  const edge = new Color('#f4d0a6');
  const inside = new Color('#c96c53');
  function concha(angle: number, t: number) {
    return MathUtils.smoothstep(Math.sin(angle), 0.38, 0.78) *
      MathUtils.smoothstep(t, 0.05, 0.2) * (1 - MathUtils.smoothstep(t, 0.78, 0.96));
  }
  const geometry = sweep(sections, {
    sides: 28,
    segments: 36,
    shape: (depth, angle, t) => depth - 4.5 * concha(angle, t),
    color: (angle, t) => outside.clone().lerp(edge, Math.max(0.25, Math.sin(angle)))
      .lerp(inside, concha(angle, t)),
  });
  mesh(root, name, geometry, finish);
}

const fringe: [string, Section[]][] = [
  ['swept_center', [
    [[-10, 86, 21], 3, 6], [[-4, 91, 30], 13, 9], [[8, 100, 34], 17, 10],
    [[20, 109, 33], 13, 10], [[33, 113, 24], 8, 7], [[44, 108, 18], 0.5, 0.7],
  ]],
  ['short_swept_center', [
    [[-12, 90, 25], 2, 4], [[-10, 99, 34], 10, 6], [[-5, 110, 36], 8, 6],
    [[4, 117, 33], 0.4, 0.6],
  ]],
  ['temple_fringe', [
    [[-13, 86, 18], 2, 5], [[-24, 93, 28], 12, 8], [[-29, 105, 30], 10, 8],
    [[-39, 114, 28], 7, 7], [[-47, 108, 19], 0.6, 0.6],
  ]],
  ['crown_cowlick', [
    [[-4, 91, -4], 5, 6], [[1, 79, -4], 5, 6], [[0, 73, -4], 3, 4], [[-6, 69, -3], 0.5, 1],
  ]],
];

function buildHair(root: Group) {
  const hair = part(root, 'copper_bob');
  ellipsoid(hair, 'scalp', shadow, [0, 113, -10], [44, 33, 34]);
  ellipsoid(hair, 'crown', copper, [0, 103, -6], [41, 24, 35]);
  const locks = [ginger, copper, amber, copper];
  for (const [index, [name, sections]] of fringe.entries()) {
    mesh(hair, name, sweep(sections, { ripple: 0.1 }), locks[index]);
  }
  for (const side of [-1, 1]) {
    for (let tier = 0; tier < 3; tier++) {
      const shift = side * (tier % 2 ? 2 : 0);
      const y = 104 + tier * 11;
      mesh(hair, `side_curl_${side}_${tier}`, sweep([
        [[side * 31, y - 12, 10 - tier * 5], 5, 6],
        [[side * 40, y + 2, 11 - tier * 4], 10, 10],
        [[side * 47 + shift, y + 11, 12 - tier * 4], 8, 8],
        [[side * 46 + shift, y + 19, 11 - tier * 4], 5, 6],
        [[side * (tier ? 37 : 54) + shift, y + 24, 10 - tier * 4], 0.5, 1],
      ], { ripple: 0.08 }), locks[tier]);
    }
    mesh(hair, `inner_cheek_curl_${side}`, sweep([
      [[side * 35, 112, 22], 6, 6], [[side * 36, 124, 26], 7, 6],
      [[side * 31, 135, 27], 6, 5], [[side * 24, 140, 27], 0.4, 0.6],
    ]), ginger);
  }
  for (let i = 0; i < 9; i++) {
    const phi = (i / 8 - 0.5) * Math.PI;
    const x = Math.sin(phi) * 40;
    const z = -Math.cos(phi) * 34 - 4;
    const wave = i % 2 ? 1 : -1;
    mesh(hair, `rear_wave_${i}`, sweep([
      [[x * 0.44, 84 + 6 * Math.abs(Math.sin(phi)), z * 0.37], 4, 6],
      [[x * 0.86 + wave * 4, 105, z * 0.92], 10, 9],
      [[x - wave * 3, 128, z], 10, 8],
      [[x + wave * 5, 141, z * 0.91], 7, 7],
      [[x - wave * 3, 153 + (i % 3) * 2, z * 0.69], 0.5, 1],
    ], { ripple: 0.1 }), locks[i % locks.length]);
  }
  const arc: Point[] = Array.from({ length: 13 }, (_, i) => {
    const t = Math.PI * i / 12;
    return [-Math.cos(t) * 38, 114 - Math.sin(t) * 33, 17 - Math.sin(t) * 8];
  });
  line(hair, 'olive_headband', band, arc, 2.3);
}

export async function buildHead(root: Group, includeAppendages: boolean) {
  const head = part(root, 'head');
  const face = material('painted_face', '#ffffff', 0.74);
  face.map = await bakeFace();
  mesh(head, 'face', sectionGeometry(33, 48, headSurface), face);
  mesh(head, 'neck', sweep([
    [[0, 179, 2], 19, 17], [[0, 164, 3], 12, 12], [[0, 148, 8], 12, 12],
  ]), skin);
  buildHair(root);
  if (!includeAppendages) return;
  buildEar(root, 'ear_left', leftEar);
  buildEar(root, 'ear_right', rightEar);
}
