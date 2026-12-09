import { Color, DoubleSide, Group, MathUtils, Vector3 } from 'three';
import { armCenter, torsoDepth } from './ignatius.body';
import { add, at, ellipsoid, finish, paint, part, plate, sectionGeometry, sweep, type Point, type Section } from './ignatius.geometry';

const iron = finish('worn_iron', '#ffffff', 0.63, 0.34);
iron.vertexColors = true;
const edge = finish('blackened_plate_edges', '#3e3a32', 0.73, 0.29);
const rivet = finish('iron_rivet', '#776e5c', 0.66, 0.46);
const leather = finish('worn_strap_leather', '#544030', 0.88);
const seam = finish('leather_binding', '#795b41', 0.87);
const dark = finish('dark_belt', '#393933', 0.87);
const wrap = finish('olive_bracer_wrap', '#4b5035', 0.93);
const claw = finish('weathered_claw', '#837766', 0.72, 0.24);
const tabard = finish('scorched_tabard', '#ffffff', 0.96);
tabard.vertexColors = true;
tabard.side = DoubleSide;
const overcloth = finish('hemp_tabard_flap', '#77654a', 0.95);
overcloth.side = DoubleSide;
const greenCloth = finish('old_moss_cloth', '#48533c', 0.95);
greenCloth.side = DoubleSide;

const chestShape = [[-46,-28],[-24,-51],[8,-44],[16,-20],[43,-17],[38,22],[10,37],[-20,18],[-40,19]] as const;
const topShape = [[-22,-27],[7,-29],[22,-18],[15,26],[-16,22]] as const;
const forearmShape = [[-42,-10],[-29,-21],[18,-22],[38,-14],[40,14],[18,26],[-27,24],[-41,10]] as const;
const kneeShape = [[-23,-16],[-10,-19],[-5,-10],[3,-19],[23,-16],[23,14],[13,22],[-13,21],[-23,13]] as const;
const shinShape = [[-29,-22],[29,-22],[22,14],[11,35],[-16,33],[-26,14]] as const;
const instepShape = [[-29,-12],[-19,-19],[22,-17],[28,-7],[25,15],[-25,15]] as const;
const toeShape = [[-21,-11],[13,-13],[21,13],[-22,16]] as const;

function oxidized(mesh: ReturnType<typeof plate>, seed: number) {
  const base = new Color('#656760');
  const oxide = new Color('#9a5533');
  const black = new Color('#393731');
  paint(mesh.geometry, ({ x, y, z }) => {
    const ox = MathUtils.smoothstep(Math.sin(x * 0.12 + seed) * Math.cos(y * 0.10 - z * 0.17), 0.04, 0.85);
    const heat = MathUtils.smoothstep(Math.sin(x * 0.037 - y * 0.05 + seed), 0.27, 0.88);
    return base.clone().lerp(black, 0.22 * heat).lerp(oxide, ox * (0.33 + 0.26 * heat));
  });
  return mesh;
}

function fastener(root: Group, name: string, point: Point, size = 3.2) {
  ellipsoid(root, name, edge, point, [size * 1.37, size * 1.37, size * 0.72]);
  ellipsoid(root, `${name}_head`, rivet, [point[0], point[1], point[2] + 1.2], [size, size, size * 0.69]);
}

function strap(root: Group, name: string, points: readonly Point[], width: number) {
  const rows: Section[] = points.map((point) => [point, width, 3.3]);
  add(root, name, sweep(rows, { sides: 8, segments: Math.max(12, rows.length * 3) }), leather);
}

function makeHarness(root: Group) {
  const chest = part(root, 'chest_armor');
  for (const [i, [name, x, y, outline, clearance]] of ([
    ['underside_pauldron',43,230,chestShape,18],['top_pauldron',57,198,topShape,30],
  ] as const).entries()) {
    const panel = oxidized(plate(chest, name, iron, {
      center: [x,y,0], outline, thickness: 5.2, bevel: 3.4,
    }), 1.9 + i * 5.3);
    const positions = panel.geometry.getAttribute('position');
    const crown = torsoDepth(x, y);
    for (let vertex = 0; vertex < positions.count; vertex++) {
      const relief = torsoDepth(x + positions.getX(vertex), y - positions.getY(vertex));
      const fittedDepth = clearance + MathUtils.lerp(relief, crown, 0.53);
      positions.setZ(vertex, positions.getZ(vertex) + fittedDepth);
    }
    panel.geometry.computeVertexNormals();
  }
  for (const [i, [x, y]] of [[16,211],[33,245],[64,221],[71,184],[55,178],[74,246],[77,222]].entries()) {
    const [centerX, centerY, lift] = (i >= 2 && i <= 4) ? [57,198,39] : [43,230,27];
    fastener(chest, `chest_rivet_${i}`, [x, y, MathUtils.lerp(torsoDepth(x,y),torsoDepth(centerX,centerY),0.53)+lift], 2.8);
  }
  const harness = part(root, 'leather_harness');
  const fitted = (points: readonly Point[], side = 1): Point[] =>
    points.map(([x,y,d]) => [x,y,torsoDepth(x,y,side) + side*d]);
  strap(harness, 'right_shoulder_front', fitted([
    [-71,143,11],[-65,166,9],[-53,195,8],[-38,215,10],[-25,232,13],
  ]), 9.5);
  strap(harness, 'left_shoulder_front', fitted([
    [82,143,10],[74,169,12],[67,182,21],[59,193,35],
  ]), 9.5);
  strap(harness, 'diagonal_front', fitted([
    [-93,270,9],[-69,260,10],[-38,246,9],[-8,233,15],[3,226,24],
  ]), 10.1);
  strap(harness, 'short_front_tie', fitted([[67,228,25],[78,248,11],[83,271,10],[91,283,10]]), 9);
  strap(harness, 'cross_back_left', fitted([[88,152,8],[68,185,10],[22,239,10],[-53,264,10],[-91,279,9]], -1), 10);
  strap(harness, 'cross_back_right', fitted([[-88,152,8],[-68,185,10],[-22,239,10],[53,264,10],[91,279,9]], -1), 10);
  for (const [i, center] of fitted([[-8,231,23],[75,262,15],[-60,182,15],[68,173,18]]).entries()) {
    oxidized(plate(harness, `harness_buckle_${i}`, iron, {
      center,
      outline: [[-11,-9],[11,-9],[11,10],[-11,10]], thickness: 3, bevel: 2,
    }), i * 0.6);
    const side = i < 2 ? 2 : 1;
    ellipsoid(harness, `harness_pin_${i}`, leather, [center[0] + side, center[1], center[2] + 4], [6.8, 4.1, 2]);
  }
}

export function buildClothing(root: Group) {
  const cloth = part(root, 'burned_tabard');
  const skinBlack = new Color('#2b2924');
  const fabric = new Color('#5a5544');
  const burned = new Color('#9b4e29');
  const shell = sectionGeometry(24, 80, (u, t) => {
    const a = u * Math.PI * 2;
    const folds = 1 + 0.082 * Math.cos(a * 9 + t * 1.1) + 0.025 * Math.sin(a * 13);
    const tooth = Math.abs(Math.sin(a * 8 + 0.57 * Math.cos(a * 3))) ** 0.66;
    const bottom = 389 + 48 * tooth + 21 * Math.cos(a) ** 2 + 5.6 * Math.sin(a * 11);
    return at([-Math.sin(a) * (96 + 18 * t) * folds,
      MathUtils.lerp(327, bottom, t), Math.cos(a) * (61 + t * 14) * folds + 4]);
  });
  paint(shell, (_p,u,t) => {
    const smoke = MathUtils.smoothstep(t, 0.50, 0.99);
    const scorched = MathUtils.smoothstep(t, 0.72, 1) * MathUtils.smoothstep(Math.sin(u * 68 + t * 4.3), 0.01, 0.9);
    return fabric.clone().lerp(skinBlack, smoke * (0.64 + 0.2 * Math.cos(u * 62))).lerp(burned, scorched * 0.75);
  });
  add(cloth, 'ragged_ash_skirt', shell, tabard);
  for (const sign of [-1, 1]) {
    const panel = sectionGeometry(18, 19, (u, t) => {
      const x = (u - 0.5) * 112 * (1 - 0.96 * t);
      const height = 341 + t * (140 + 15 * Math.cos(u * 7) ** 2);
      const fold = 9 * Math.sin(u * 7.2 + t * 4) * Math.sin(t * Math.PI);
      return at([x - 3 + t * 6, height, sign * (65 + t * 10 + fold)]);
    });
    add(cloth, `green_split_panel_${sign}`, panel, greenCloth);
    const apron = sectionGeometry(18, 18, (u, t) => {
      const x = (u - 0.5) * 104 * (1 - 0.95 * t);
      const y = 343 + t * (103 + 15 * Math.sin(u * 11) ** 2);
      const z = sign * (70 + 11 * t + 5 * Math.cos(u * 7) * Math.sin(t * Math.PI));
      return at([x + 3 - t * 6, y, z]);
    });
    add(cloth, `sand_apron_${sign}`, apron, overcloth);
  }
  const belt = part(root, 'waist_belt');
  add(belt, 'heavy_waist_band', sweep([
    [[0, 332, 3], 101, 63], [[0, 340, 3], 106, 66], [[0, 354, 3], 104, 67], [[0, 360, 3], 98, 62],
  ], { segments: 12, sides: 40, folds: 0.02 }), dark);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    ellipsoid(belt, `wide_belt_loop_${i}`, leather, [Math.sin(a) * 104, 345, Math.cos(a) * 66 + 3], [6, 14, 6]);
  }
  oxidized(plate(belt, 'belt_buckle', iron, {
    center: [6, 350, 73], outline: [[-25,-11],[17,-12],[24,-7],[20,12],[-23,10]], thickness: 4.5, bevel: 2,
  }), 2.7);
  ellipsoid(belt, 'belt_buckle_insert', dark, [6, 349, 79], [15, 6, 2.4]);
}

function makeBracer(root: Group, sign: number) {
  const side = sign > 0 ? 'left' : 'right';
  const gauntlet = part(root, `gauntlet_${side}`);
  const row = (x: number, y: number, z: number, width: number, depth: number): Section =>
    [armCenter(sign, x, y, z), width, depth];
  add(gauntlet, 'olive_bracer_body', sweep([
    row(217, 207, 0, 36, 34), row(231, 210, 0, 36, 34), row(262, 216, 0, 34, 32),
    row(296, 224, 0, 29, 29), row(316, 229, 1, 25, 28),
  ], { sides: 24, folds: 0.086 }), wrap);
  for (const [i, [x,y,w]] of [[225,206,38],[257,213,36],[295,224,31],[318,232,28]].entries()) {
    add(gauntlet, `bracer_cuff_${i}`, sweep([
      row(x-5,y-1,0,w-2,w*0.92),row(x-3,y,0,w,w*0.98),row(x+5,y+1,0,w,w*0.96),row(x+7,y+1,0,w-2,w*0.89),
    ], { sides: 20, segments: 10 }), i % 2 ? seam : leather);
  }
  const panel = oxidized(plate(gauntlet, 'wide_forearm_iron', iron, {
    center: armCenter(sign, 257, 192, 28),
    outline: forearmShape.map(([x, y]) => [sign * x, y]),
    thickness: 7.1, bevel: 3.0,
  }), sign * 2.5);
  panel.rotation.z = sign * -0.37;
  for (const [i, [x,y]] of [[232,183],[275,189],[246,211],[286,212]].entries()) {
    fastener(gauntlet, `forearm_rivet_${i}`, armCenter(sign,x,y,39));
  }
  const knuckle = oxidized(plate(gauntlet, 'claw_shoe', iron, {
    center: armCenter(sign, 329, 226, 28), outline: [[-19,-12],[7,-14],[23,-5],[18,12],[-17,14]],
    thickness: 7.1, bevel: 3.3,
  }), sign * 6.5);
  knuckle.rotation.z = sign * -0.4;
  add(gauntlet, 'curved_claw', sweep([
    row(342,226,29,9.3,10), row(354,233,32,12.4,8.5), row(367,241,35,11,7.3),
    row(380,254,36,7.4,4.6), row(388,269,35,1,1.3),
  ], { sides: 15, segments: 22 }), claw);
  const mount = part(gauntlet, side === 'left' ? 'grasp_origin' : 'right_claw_origin');
  mount.position.copy(at(armCenter(sign, 380, 254, 36)));
}

function makeBootPlates(root: Group, sign: number) {
  const leg = part(root, sign > 0 ? 'boot_plates_left' : 'boot_plates_right');
  const parts: [string, Point, typeof shinShape | typeof kneeShape | typeof instepShape | typeof toeShape][] = [
    ['kneecap',[sign * 75,489,48],kneeShape],['greave',[sign * 77,534,35],shinShape],
    ['instep_plate',[sign * 82,570,54],instepShape],['toe_plate',[sign * 99,600,77],toeShape],
  ];
  for (const [i, [name, center, outline]] of parts.entries()) {
    const armor = oxidized(plate(leg, name, iron, { center, outline, thickness: 5.5, bevel: 3.2 }), i * 2.66 + sign);
    armor.rotation.z = sign * -0.049 * (i + 1);
    const [x,y,z] = center;
    fastener(leg, `${name}_rivet_a`, [x - 13, y - 7, z + 7.6], 2.7);
    fastener(leg, `${name}_rivet_b`, [x + 14, y - 6, z + 7.6], 2.7);
  }
  for (const [i, [y, radius]] of [[518,40],[545,36],[570,32]].entries()) {
    const a = [sign * 78,y,0] as const;
    const b = [sign * 79,y+8,0] as const;
    add(leg, `calf_gear_band_${i}`, sweep([[a, radius, radius],[b,radius - 1,radius - 0.5]],
      { sides: 28, flank: new Vector3(0,0,1) }), leather);
  }
}

export function buildArmor(root: Group) {
  makeHarness(root);
  for (const sign of [-1, 1]) {
    makeBracer(root, sign);
    makeBootPlates(root, sign);
  }
}
