import { CanvasTexture, Color, Group, MathUtils, SRGBColorSpace } from 'three';
import {
  add, at, bandAt, ellipsoid, finish, paint, part, sectionGeometry, sweep, yGround,
  type Band, type Point, type Section,
} from './ignatius.geometry';
import { bakeIgnatiusSkin, type SkinSurface } from './ignatius.skin';

const skin = finish('warm_skin', '#a37055', 0.79);
const beard = finish('charcoal_beard', '#4b352a', 0.88);
const hair = finish('hair_stubble', '#453328', 0.91);
const canvasGlove = finish('olive_glove', '#454833', 0.91);
const pants = finish('scorched_cloth', '#ffffff', 0.93);
pants.vertexColors = true;
const bootLeather = finish('olive_boot_leather', '#413c2d', 0.83);
const sole = finish('charcoal_sole', '#292521', 0.97);
const heel = finish('boot_heel_seam', '#564436', 0.87);
const waist = finish('waist_leather', '#3e3328', 0.86);

const headProfile: Band[] = [
  [52, 1, 7, 0], [57, 25, 30, -5], [65, 36, 44, -3],
  [78, 40, 46, 1], [92, 40, 44, 4], [103, 37, 43, 7], [113, 34, 39, 9],
  [123, 30, 36, 10], [133, 24, 31, 12], [141, 13, 22, 14], [146, 1, 7, 13],
];

function humanFace(u: number, t: number) {
  const [y, rx, depth, center] = bandAt(headProfile, t);
  const phi = u * Math.PI * 2;
  const x = -rx * Math.sin(phi);
  const forward = Math.max(0, Math.cos(phi));
  const nose = 11 * Math.exp(-((x / 8.5) ** 2) - (((y - 97) / 8) ** 2)) * forward;
  const z = center + Math.cos(phi) * depth + nose;
  return at([x, y, z]);
}

async function bakeFace() {
  const image = new Image();
  image.src = new URL('./ignatius_face_albedo.png', import.meta.url).href;
  await image.decode();
  const source = document.createElement('canvas');
  source.width = image.naturalWidth;
  source.height = image.naturalHeight;
  const ctx = source.getContext('2d');
  if (!ctx) throw new Error('Ignatius face projection requires a 2D canvas');
  ctx.drawImage(image, 0, 0);
  const reference = ctx.getImageData(0, 0, source.width, source.height).data;
  const bake = document.createElement('canvas');
  bake.width = 512;
  bake.height = 256;
  const out = bake.getContext('2d');
  if (!out) throw new Error('Ignatius face bake requires a 2D canvas');
  const albedo = out.createImageData(bake.width, bake.height);
  const base = [172, 123, 96];
  for (let row = 0; row < bake.height; row++) {
    const t = 1 - row / (bake.height - 1);
    for (let col = 0; col < bake.width; col++) {
      const u = col / (bake.width - 1);
      const point = humanFace(u, t);
      const y = yGround - point.y;
      const x = point.x;
      const xSample = Math.floor((x + 425 - 383) / 84 * source.width);
      const ySample = Math.floor((y - 58) / 90 * source.height);
      const index = (ySample * source.width + xSample) * 4;
      const pixel = (row * bake.width + col) * 4;
      const valid = xSample >= 0 && xSample < source.width && ySample >= 0 && ySample < source.height;
      const coverage = MathUtils.smoothstep(Math.cos(u * Math.PI * 2), 0.57, 0.86) *
        MathUtils.smoothstep(y, 65, 75) * (1 - MathUtils.smoothstep(y, 138, 146));
      for (let channel = 0; channel < 3; channel++) {
        albedo.data[pixel + channel] = MathUtils.lerp(base[channel], reference[index + channel] ?? base[channel], valid ? coverage : 0);
      }
      albedo.data[pixel + 3] = 255;
    }
  }
  out.putImageData(albedo, 0, 0);
  const texture = new CanvasTexture(bake);
  texture.name = 'ignatius_face_albedo';
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

async function buildHead(root: Group) {
  const head = part(root, 'head');
  const face = finish('painted_face', '#ffffff', 0.79);
  face.map = await bakeFace();
  add(head, 'face', sectionGeometry(36, 48, humanFace), face);
  ellipsoid(head, 'short_hair_crown', hair, [0, 63, -12], [35, 18, 38]);
  // The beard wraps underneath the jaw. The front texture carries the moustache and mouth.
  add(head, 'beard_rim', sweep([
    [[-33, 108, 25], 3, 5], [[-27, 128, 34], 9, 6], [[-14, 139, 37], 8, 6],
    [[0, 142, 41], 7, 6], [[14, 139, 37], 8, 6], [[27, 128, 34], 9, 6], [[33, 108, 25], 3, 5],
  ], { folds: 0.18 }), beard);
  for (const sign of [-1, 1]) {
    ellipsoid(head, `human_ear_${sign}`, skin, [sign * 36, 97, 3], [8, 13, 10]);
  }
  add(head, 'thick_neck', sweep([
    [[0, 178, 7], 47, 42], [[0, 154, 7], 29, 34], [[0, 130, 9], 29, 35],
  ], { sides: 22 }), skin);
}

const torsoProfile: Band[] = [
    [125, 22, 30, 4], [140, 62, 49, 3], [152, 108, 57, 4], [170, 139, 52, 8],
    [193, 128, 70, 9], [220, 118, 76, 8], [249, 112, 73, 7],
    [273, 99, 69, 6], [302, 99, 65, 8], [324, 101, 57, 7], [348, 97, 56, 1],
];

const relief = (x: number, y: number, targetX: number, targetY: number, scaleX: number, scaleY: number) =>
  Math.exp(-(((Math.abs(x) - targetX) / scaleX) ** 2) - (((y - targetY) / scaleY) ** 2));

function torsoRelief(x: number, y: number, c: number) {
  const front = Math.max(0, c);
  const back = Math.max(0, -c);
  const chest = 22 * relief(x, y, 58, 210, 41, 22) - 7 * relief(x, y, 0, 221, 12, 31) -
    5 * relief(x, y, 59, 237, 34, 8);
  const lowerAbdomen = 13 * relief(x, y, 24, 261, 20, 12) + 15 * relief(x, y, 25, 282, 20, 13) +
    11 * relief(x, y, 19, 303, 22, 12) - 5 * relief(x, y, 0, 311, 7, 5);
  const oblique = 10 * relief(x, y, 74, 287, 26, 34) - 4 * relief(x, y - 0.31 * Math.abs(x), 55, 274, 10, 23);
  const lowerBack = 14 * relief(x, y, 65, 228, 35, 40) +
    8 * relief(x, y, 25, 292, 22, 31) - 5 * relief(x, y, 0, 254, 9, 58);
  return front * (chest + lowerAbdomen + oblique) - back * lowerBack;
}

export function torsoDepth(x: number, y: number, side = 1) {
  const right = torsoProfile.findIndex(([height]) => height >= y);
  const next = Math.max(1, right === -1 ? torsoProfile.length - 1 : right);
  const prior = torsoProfile[next - 1];
  const target = torsoProfile[next];
  const t = MathUtils.clamp((y - prior[0]) / (target[0] - prior[0]), 0, 1);
  const [radius, depth, center] = [1, 2, 3].map((i) => MathUtils.lerp(prior[i], target[i], t));
  const c = side * Math.sqrt(1 - Math.min(0.99, Math.abs(x) / radius) ** 2);
  return center + depth * c + torsoRelief(x, y, c);
}

function buildTorso(root: Group, material: typeof skin): SkinSurface {
  const body = part(root, 'torso');
  const rows = 48;
  const columns = 64;
  const torso = sectionGeometry(rows, columns, (u, t) => {
    const [y, rx, depth, center] = bandAt(torsoProfile, t);
    const a = u * Math.PI * 2;
    const x = -rx * Math.sin(a);
    return at([x, y, center + depth * Math.cos(a) + torsoRelief(x, y, Math.cos(a))]);
  });
  add(body, 'continuous_muscular_torso', torso, material);
  add(body, 'hip_base', sweep([
    [[0, 318, 2], 96, 59], [[0, 349, 1], 106, 60], [[0, 388, 1], 90, 50],
  ], { sides: 28 }), bootLeather);
  add(body, 'waist_wrap', sweep([
    [[0, 319, 3], 97, 59], [[0, 333, 2], 101, 63], [[0, 351, 2], 102, 62],
  ], { sides: 30, folds: 0.045 }), waist);
  return { geometry: torso, rows, columns, kind: 'torso' };
}

export function armCenter(sign: number, x: number, y: number, z: number): Point {
  return [x * sign, y, z];
}

function buildArm(root: Group, sign: number, material: typeof skin): SkinSurface {
  const arm = part(root, sign > 0 ? 'arm_left' : 'arm_right');
  const row = (x: number, y: number, z: number, width: number, depth: number): Section =>
    [armCenter(sign, x, y, z), width, depth];
  const rows = 44;
  const columns = 24;
  const upperArm = sweep([
    row(102, 166, 2, 32, 38), row(135, 174, 3, 42, 42), row(170, 187, 2, 40, 40),
    row(197, 200, 1, 32, 34), row(224, 207, 0, 27, 27), row(252, 216, 1, 26, 29),
    row(281, 222, 2, 23, 26), row(312, 230, 2, 16, 21),
  ], { sides: columns, segments: rows, folds: 0.054 });
  const positions = upperArm.getAttribute('position');
  const uv = upperArm.getAttribute('uv');
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = yGround - positions.getY(i);
    const front = Math.sin(uv.getX(i) * Math.PI * 2);
    const shoulder = 12 * relief(x, y, 140, 164, 29, 21);
    const bicep = 13 * relief(x, y, 177, 201, 31, 25) - 7 * relief(x, y, 151, 185, 13, 8);
    const elbow = -5 * relief(x, y, 211, 205, 9, 18);
    const triceps = 11 * relief(x, y, 170, 192, 34, 17) + 9 * relief(x, y, 188, 219, 26, 13);
    const change = Math.max(0, front) * (shoulder + bicep + elbow) -
      Math.max(0, -front) * (0.72 * shoulder + triceps + elbow);
    positions.setZ(i, positions.getZ(i) + change);
  }
  upperArm.computeVertexNormals();
  add(arm, 'upper_arm', upperArm, material);
  add(arm, 'gloved_palm', sweep([
    row(302, 228, 1, 19, 24), row(328, 236, 3, 19, 23), row(353, 247, 2, 15, 20),
  ], { sides: 18 }), canvasGlove);
  const fingers = [
    { root: [331, 245, 16], tip: [307, 283, 32], size: 8.5 },
    { root: [350, 248, 15], tip: [373, 282, 20], size: 7 },
    { root: [353, 247, 3], tip: [384, 280, 5], size: 7.7 },
    { root: [351, 245, -9], tip: [381, 273, -12], size: 6.7 },
    { root: [348, 243, -18], tip: [370, 265, -24], size: 5.2 },
  ];
  for (const [i, { root: [x, y, z], tip: [endX, endY, endZ], size }] of fingers.entries()) {
    add(arm, `finger_${i}`, sweep([
      row(x, y, z, size, size), row((x + endX) / 2, (y + endY) / 2 - 3, (z + endZ) / 2, size, size * 0.97),
      row(endX, endY, endZ, 1.6, 1.7),
    ], { sides: 12 }), skin);
  }
  return { geometry: upperArm, rows, columns, kind: 'arm' };
}

function buildLeg(root: Group, sign: number) {
  const leg = part(root, sign > 0 ? 'leg_left' : 'leg_right');
  const row = (x: number, y: number, z: number, width: number, depth: number): Section =>
    [[sign * x, y, z], width, depth];
  const trousers = sweep([
    row(55, 351, 2, 51, 56), row(60, 381, 3, 56, 58), row(65, 411, 0, 50, 54),
    row(69, 452, 0, 44, 51), row(74, 477, 0, 47, 48), row(76, 501, -2, 36, 33),
  ], { sides: 26, segments: 33, folds: 0.113 });
  const cloth = new Color('#343128');
  const warm = new Color('#a74e27');
  const fold = new Color('#584230');
  paint(trousers, (_p, u, t) => {
    const wave = Math.sin(u * 102 + t * 10) * Math.sin(t * 19 - u * 11);
    const warmth = MathUtils.smoothstep(wave, 0.47, 0.93) * MathUtils.smoothstep(t, 0.32, 0.71);
    return cloth.clone().lerp(fold, 0.22 + 0.23 * Math.cos(u * 31 + t * 13)).lerp(warm, warmth * 0.75);
  });
  add(leg, 'ember_scorched_trousers', trousers, pants);
  add(leg, 'boot_shaft', sweep([
    row(76, 498, -2, 41, 38), row(77, 520, -3, 41, 38), row(79, 549, -3, 34, 34),
    row(81, 575, 1, 36, 37), row(82, 605, 11, 42, 38),
  ], { sides: 24 }), bootLeather);
  ellipsoid(leg, 'rounded_box_toe', bootLeather, [sign * 84, 590, 36], [48, 27, 53]);
  ellipsoid(leg, 'sole_welt', heel, [sign * 84, 609, 29], [48, 9, 61]);
  ellipsoid(leg, 'weighted_sole', sole, [sign * 84, 613, 29], [51, 7, 61]);
  for (let i = 0; i < 5; i++) {
    ellipsoid(leg, `sole_lug_${i}`, sole, [sign * (47 + i * 18), 615, 48 + i * 5], [8, 4, 17]);
  }
}

export async function buildBody(root: Group) {
  const head = buildHead(root);
  const material = finish('projected_body_skin', '#ffffff', 0.79);
  const torso = buildTorso(root, material);
  const rightArm = buildArm(root, -1, material);
  const leftArm = buildArm(root, 1, material);
  buildLeg(root, -1);
  buildLeg(root, 1);
  const [, texture] = await Promise.all([head, bakeIgnatiusSkin([torso, rightArm, leftArm])]);
  material.map = texture;
}
