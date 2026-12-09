import { Color, DoubleSide, Group, MathUtils, Vector3 } from 'three';
import { add, at, bandAt, ellipsoid, finish, paint, part, sectionGeometry, sweep, type Band, type Point } from './ignatius.geometry';

const peltBase = finish('fur_undercut', '#392b21', 0.96);
peltBase.side = DoubleSide;
const locks = finish('tawny_fur', '#ffffff', 0.96);
locks.vertexColors = true;
const guard = finish('ochre_guard_hairs', '#62523b', 0.94);
const muzzle = finish('faded_sand_mask', '#a59773', 0.93);
const muzzleShade = finish('pelt_eye_patch', '#4b4333', 0.92);
const nostril = finish('dark_animal_nose', '#30302a', 0.61);

const mantel: Band[] = [
  [88, 52, 45, -19], [97, 112, 62, -31], [112, 154, 76, -43], [139, 151, 77, -48],
  [173, 130, 77, -63], [212, 103, 65, -81], [248, 61, 58, -99], [273, 5, 39, -100],
];

function mantleLocation(u: number, t: number): { point: Point; normal: Vector3 } {
  const [y, radius, depth, center] = bandAt(mantel, t);
  const aperture = 0.52 + t * 1.49;
  const theta = aperture + u * (Math.PI * 2 - 2 * aperture);
  const waves = Math.sin(theta * 13 + t * 8) * (0.02 + t * 0.04);
  const x = -radius * Math.sin(theta) * (1 + waves);
  const z = center + depth * Math.cos(theta) * (1 + waves);
  return {
    point: [x, y + (9 * t ** 2) * Math.sin(theta * 15), z],
    normal: new Vector3(-Math.sin(theta), 0.17, Math.cos(theta)).normalize(),
  };
}

function furLock(group: Group, options: { origin: Point; normal: Vector3; length: number; width: number; seed: number }) {
  const { origin: [x, y, z], normal, length, width, seed } = options;
  const skew = Math.sin(seed * 3.17) * width * 0.7;
  const outward = MathUtils.lerp(6, 12, 0.5 + 0.5 * Math.sin(seed * 4.65));
  const forms = sweep([
    [[x, y, z], width * 0.57, 2.8],
    [[x + skew * 0.15 + normal.x * outward, y + length * 0.29 - 3, z + normal.z * outward], width, 4.6],
    [[x + skew * 0.61 + normal.x * (outward + 4), y + length * 0.77, z + normal.z * (outward + 4)], width * 0.56, 3.2],
    [[x + skew + normal.x * outward, y + length, z + normal.z * outward], 0.55, 0.68],
  ], { sides: 7, segments: 7, flank: normal, folds: 0.11 });
  const root = new Color('#37291f');
  const face = new Color(seed % 4 === 0 ? '#6d573f' : '#5a4833');
  paint(forms, (_p, u, t) => root.clone().lerp(face,
    Math.min(1, (0.2 + 0.56 * Math.sin(t * Math.PI) + 0.14 * Math.sin(u * Math.PI * 2)) *
    (0.87 + 0.13 * Math.sin(seed * 2.84)))));
  add(group, `fur_lock_${seed}`, forms, locks);
}

function buildMantle(root: Group) {
  const cape = part(root, 'pelt_mantle');
  add(cape, 'mantle_shell', sectionGeometry(32, 52, (u, t) => at(mantleLocation(u, t).point)), peltBase);
  for (const side of [-1, 1]) {
    const shoulder = ellipsoid(cape, `pelt_shoulder_${side}`, peltBase, [side * 111, 130, -11], [58, 34, 49]);
    shoulder.rotation.z = side * -0.23;
    for (let i = 0; i < 10; i++) {
      const x = side * (64 + i * 8);
      const height = 114 + 0.15 * Math.abs(x - side * 111) + 6 * Math.sin(i * 2.6);
      const crossSection = Math.max(0.08, 1 - ((x - side * 111) / 58) ** 2 - ((height - 130) / 34) ** 2);
      const z = -11 + 49 * Math.sqrt(crossSection);
      furLock(cape, { origin: [x,height,z], normal: new Vector3(side * 0.33,0.06,0.94),
        length: 26 + 9 * Math.sin(i * 2) ** 2, width: 10, seed: 430 + i + 25 * (side + 1) });
    }
  }
  const rows = [0.12, 0.24, 0.37, 0.53, 0.68, 0.81, 0.91];
  for (const [layer, height] of rows.entries()) {
    const across = [14, 17, 20, 19, 17, 12, 7][layer];
    for (let i = 0; i < across; i++) {
      const u = (i + (layer % 2 ? 0.35 : 0.13)) / (across - 0.35);
      const location = mantleLocation(u, Math.min(0.98, height + Math.sin(i * 3.9 + layer) * 0.023));
      furLock(cape, {
        origin: location.point,
        normal: location.normal,
        length: 19 + 10 * Math.cos(i * 1.53 + layer) ** 2 + 12 * height,
        width: 10 + 4 * Math.abs(Math.sin(i * 0.7 + layer)),
        seed: layer * 29 + i,
      });
    }
  }
}

const hoodProfile: Band[] = [
  [24, 0.6, 11, -7], [29, 22, 23, -10], [39, 38, 38, -7], [52, 47, 49, -6],
  [66, 49, 53, -5], [84, 52, 53, -4], [105, 53, 48, -5], [126, 53, 45, -6],
  [146, 50, 39, 0], [166, 35, 38, 8], [178, 17, 27, 11],
];

function hoodLocation(u: number, t: number) {
  const [y, rx, depth, center] = bandAt(hoodProfile, t);
  const aperture = 0.03 + 0.82 * MathUtils.smoothstep(y, 48, 73);
  const angle = aperture + u * (Math.PI * 2 - 2 * aperture);
  const f = 1 + 0.024 * Math.sin(angle * 19 + t * 8);
  return {
    point: [-rx * Math.sin(angle) * f, y, center + depth * Math.cos(angle) * f] as Point,
    normal: new Vector3(-Math.sin(angle), 0.08, Math.cos(angle)),
  };
}

function buildHood(root: Group) {
  const hood = part(root, 'pelt_hood');
  add(hood, 'hood_shell', sectionGeometry(29, 42, (u, t) => at(hoodLocation(u, t).point)), peltBase);
  for (const [row, height] of [0.22, 0.38, 0.54, 0.70, 0.83].entries()) {
    for (let i = 0; i < 10; i++) {
      const location = hoodLocation((i + (row % 2 ? 0.25 : 0.05)) / 9.3,
        height + 0.022 * Math.sin(i * 3.1));
      furLock(hood, { origin: location.point, normal: location.normal,
        length: 14 + (i % 3) * 4, width: 5.3 + i % 3, seed: 230 + i + row * 10 });
    }
  }
  for (const sign of [-1, 1]) {
    const eyebrow = ellipsoid(hood, `pelt_mask_${sign}`, muzzle, [sign * 18, 54, 35], [24, 14, 13]);
    eyebrow.rotation.z = sign * 0.37;
    const eyelid = ellipsoid(hood, `pelt_eye_patch_${sign}`, muzzleShade, [sign * 24, 56, 46], [14, 6, 6]);
    eyelid.rotation.z = sign * 0.44;
    const inner = ellipsoid(hood, `pelt_eye_${sign}`, nostril, [sign * 19, 56, 50], [6.8, 3.4, 3]);
    inner.rotation.z = sign * 0.28;
    add(hood, `hood_face_border_${sign}`, sweep([
      [[sign * 11, 61, 44], 4.5, 5], [[sign * 29, 71, 41], 7, 7],
      [[sign * 39, 91, 30], 7, 7], [[sign * 43, 122, 23], 7, 8],
      [[sign * 35, 149, 24], 9, 7], [[sign * 15, 170, 34], 3, 5],
    ], { folds: 0.13 }), guard);
  }
  ellipsoid(hood, 'animal_snoot', muzzle, [0, 60, 49], [21, 12, 12]);
  ellipsoid(hood, 'animal_nose', nostril, [0, 56, 60], [12, 6, 6.5]);
  add(hood, 'crown_cowlick', sweep([
    [[-9, 32, -4], 10, 7], [[-2, 28, -7], 10, 7], [[8, 23, -9], 7, 6], [[14, 21, -11], 0.5, 1],
  ]), guard);
}

export function buildPelt(root: Group) {
  buildMantle(root);
  buildHood(root);
}
