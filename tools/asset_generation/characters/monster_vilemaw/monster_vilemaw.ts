import { type Group, Raycaster } from 'three';
import type { PlantedLeg } from '../shared/monsterAnimation';
import { type DraftOptions, type Point, Sculpt, sideName, sides } from '../shared/sculpt';
import { animateBramblehorn } from './bramblehornAnimation';

const iron = '#574c49';
const darkIron = '#382d2b';
const bronze = '#b48a5d';
const rust = '#864931';
const gold = '#d9ab5e';
const vine = '#69472e';

function cropGlyph(sculpt: Sculpt, parent: Group, center: Point, size: number, side = 0): void {
  const [x, y, z] = center;
  const armor = parent.children.slice();
  parent.updateWorldMatrix(true, true);
  const ray = new Raycaster();
  const onPlate = (u: number, v: number): Point => {
    if (side === 0) return [x + u, y + v, z - v * .34];
    const height = y + v - side * u * .15;
    const depth = z + side * u;
    ray.ray.origin.set(side * .70, height, depth);
    ray.ray.direction.set(-side, 0, 0);
    const contact = ray.intersectObjects(armor, false)[0];
    return [contact ? contact.point.x + side * .004 : x - side * v * .43, height, depth];
  };
  const stem = [-1, -.66, -.33, 0, .33, .66, 1].map((t) => onPlate(0, t * size));
  sculpt.cord(parent, 'gold-crop-stem', stem, size * .046, gold, 'matte', 5);
  for (let tier = 0; tier < 3; tier++) {
    const bottom = size * (-.58 + tier * .52);
    for (const mirror of sides) {
      sculpt.leaf(parent, 'gold-crop-grain', onPlate(0, bottom), onPlate(mirror * size * .44, bottom + size * .45),
        size * .12, size * .020, gold, '#f2cb84', [0, 0, 0], side === 0 ? [0, 0, 1] : [side, 0, 0]);
    }
  }
}

function briar(sculpt: Sculpt, parent: Group, path: readonly Point[], size: number, facing: number): void {
  sculpt.cord(parent, 'root-briar', path, size, vine, 'matte', 7);
  for (let i = 1; i < path.length - 1; i++) {
    const [x, y, z] = path[i];
    const s = i % 2 === 0 ? 1 : -1;
    const point: Point = [x + (facing || s) * size * 2.4, y + size * 2.4, z + s * size * 2.7];
    sculpt.leaf(parent, 'raised-thorn', [x, y, z], point, size * .70, size * .74, '#795336', '#a5774e');
    if (i % 3 === 0) {
      sculpt.leaf(parent, 'small-olive-leaf', point, [point[0] + facing * size * 2, y + size, z + s * size * 5],
        size * 1.15, size * .35, '#5f6237', '#8c8f48', [0, size, 0], [0, 1, 0]);
    }
  }
}

export function createBramblehornModel(options: DraftOptions = {}) {
  const sculpt = new Sculpt('monster_vilemaw');
  const animated = options.variant !== 'base';
  const chassis = sculpt.joint(sculpt.root, 'rigid-torso', [0, .550, -.045]);
  const head = sculpt.joint(chassis, 'bull-head', [0, .659, .314]);
  const jaw = sculpt.joint(head, 'hinged-jaw', [0, .576, .410]);
  const legs: PlantedLeg[] = [];
  const plows = [];
  const tail = [];
  if (animated) sculpt.joint(head, 'projectile_origin', [0, .526, .652]);
  const core = sculpt.joint(chassis, 'pumpkin-crystal-core', [0, .558, -.046]);
  sculpt.mass(core, 'faceted-crystal-barrel', [0, .556, -.080], [.240, .232, .384], '#f07719',
    { facets: true, finish: 'ember', accent: '#ffbd39' });
  sculpt.mass(chassis, 'armored-front-yoke', [0, .620, .217], [.259, .208, .160], darkIron, { finish: 'metal', facets: true });
  for (const z of [.149, -.007, -.172, -.309]) {
    const path: Point[] = Array.from({ length: 23 }, (_, i) => {
      const a = i * Math.PI * 2 / 22;
      const r = z < -.25 ? .90 : 1;
      return [.247 * r * Math.sin(a), .554 + .240 * r * Math.cos(a), z + Math.cos(a) * .025];
    });
    sculpt.sweep(chassis, 'cast-rib-band', path.map((p) => [p, .016, .023]), darkIron,
      { samples: 24, segments: 8, finish: 'metal', across: [0, 0, 1], accent: '#79604e' });
    for (const i of [1, 5, 9, 13, 17, 21]) {
      const [x, y, zz] = path[i];
      sculpt.mass(chassis, 'cage-rivet', [x * 1.058, .554 + (y - .554) * 1.045, zz],
        [.014, .013, .014], bronze, { finish: 'metal', segments: 7 });
    }
  }
  sculpt.sweep(head, 'forged-wedge-skull', [
    [[0, .705, .248], .135, .122], [[0, .677, .381], .142, .111],
    [[0, .605, .513], .102, .068], [[0, .570, .607], .084, .047],
  ], iron, { finish: 'metal', accent: '#765d50', segments: 8, samples: 7, across: [0, 1, 0] });
  sculpt.panel(head, 'muzzle-end-cap', [0, .562, .604], [[-.072, -.040], [.071, -.040], [.084, .013],
    [.059, .043], [-.052, .043], [-.082, .012]], .025, '#886553', { finish: 'metal', bevel: .008, rotation: [.28, 0, 0] });
  sculpt.sweep(jaw, 'lower-jaw-casting', [
    [[0, .569, .376], .133, .073], [[0, .536, .425], .127, .050],
    [[0, .493, .524], .094, .035], [[0, .492, .600], .083, .024],
  ], darkIron, { finish: 'metal', accent: '#806155', segments: 8, samples: 7, across: [0, 1, 0] });
  sculpt.panel(head, 'bronze-forehead-shield', [0, .735, .443], [[0, .114], [.084, .063], [.068, -.007],
    [.037, -.075], [0, -.106], [-.037, -.075], [-.068, -.007], [-.084, .063]], .019, bronze,
  { finish: 'metal', rotation: [-.48, 0, 0], bevel: .007 });
  sculpt.panel(head, 'dark-green-forehead-inlay', [0, .737, .454], [[0, .094], [.065, .049], [.052, -.003],
    [.029, -.061], [0, -.087], [-.029, -.061], [-.052, -.003], [-.065, .049]], .010, '#3e5145',
  { finish: 'metal', rotation: [-.48, 0, 0], bevel: .003 });
  cropGlyph(sculpt, head, [0, .741, .473], .062);
  for (const side of sides) {
    const name = sideName(side);
    sculpt.mass(chassis, 'rear-leg-yoke-' + name, [side * .213, .492, -.314], [.104, .139, .150], iron,
      { finish: 'metal', facets: true, accent: '#746153' });
    sculpt.sweep(chassis, 'rear-core-arch-' + name, [
      [[0, .757, -.347], .036, .044], [[side * .157, .703, -.377], .032, .036],
      [[side * .204, .590, -.393], .044, .049], [[side * .201, .455, -.364], .036, .038],
      [[side * .112, .372, -.333], .025, .030],
    ], iron, { finish: 'metal', accent: '#8a6854', segments: 9, samples: 10 });
    const horn = sculpt.joint(head, 'forged-horn-' + name, [side * .097, .741, .379]);
    const hornPath: readonly Point[] = [[side * .103, .744, .346], [side * .187, .729, .365],
      [side * .278, .742, .378], [side * .338, .807, .385], [side * .330, .899, .382],
      [side * .278, .953, .378], [side * .210, .971, .370], [side * .164, .964, .365]];
    const radii = [.079, .085, .074, .065, .049, .034, .018, .001];
    sculpt.sweep(horn, 'wide-curled-iron-horn', hornPath.map((p, i) => [p, radii[i], radii[i] * .88]),
      '#62514c', { finish: 'metal', accent: '#51403b', samples: 16, segments: 10 });
    for (let i = 1; i < hornPath.length - 2; i++) {
      const [x, y, z] = hornPath[i];
      const [nx, ny, nz] = hornPath[i + 1];
      const angle = Math.atan2(ny - y, nx - x);
      sculpt.ring(horn, 'segmented-horn-line', [x, y, (z + nz) * .5], radii[i] * .92, .006,
        '#897266', [0, Math.PI / 2, angle]);
      sculpt.mass(horn, 'horn-stud', [x, y + Math.sin(angle) * .021, z + radii[i] * .87], [.012, .009, .006],
        '#9d7b63', { finish: 'metal', segments: 6 });
    }
    sculpt.mass(head, 'lit-bull-eye', [side * .110, .644, .458], [.043, .022, .018], '#ff9a25',
      { finish: 'ember', rotation: [0, side * .59, side * .29], segments: 9 });
    sculpt.panel(head, 'sloped-brow-plate', [side * .115, .669, .455], [[-.047, .020], [.050, .018],
      [.042, -.010], [-.044, -.015]], .019, '#62493e', { finish: 'metal', rotation: [0, side * .67, side * .30] });
    sculpt.mass(head, 'black-muzzle-vent', [side * .040, .568, .628], [.022, .013, .005], '#302421', { segments: 8 });
    sculpt.bar(jaw, 'jaw-hinge-pin', [side * .115, .554, .422], [side * .154, .554, .422], .032, .033, bronze, 'metal', 10);
    for (let tooth = 0; tooth < 3; tooth++) {
      const z = .500 + tooth * .031;
      sculpt.bar(jaw, 'cast-jaw-tooth', [side * (.094 - tooth * .006), .512, z],
        [side * (.094 - tooth * .006), .537 - tooth * .006, z], .014, .006, '#a88a74', 'metal', 6);
    }
    for (const front of sides) {
      const z = front === 1 ? .231 : -.291;
      const x = side * .214;
      const shoulderY = front === 1 ? .492 : .449;
      const kneeZ = z - front * .060;
      const prefix = (front === 1 ? 'front-' : 'rear-') + name;
      const upper = sculpt.joint(chassis, prefix + '-upper-leg', [x, shoulderY, z]);
      const knee = sculpt.joint(upper, prefix + '-piston-knee', [x, .247, kneeZ]);
      const foot = sculpt.joint(knee, prefix + '-split-hoof', [x, .098, z + .026]);
      legs.push({ upper, knee, foot, front, side });
      if (animated && front === 1) sculpt.joint(foot, 'shockwave_contact_' + name, [x, 0, z + .049]);
      sculpt.bar(upper, 'upper-piston-housing', [x, shoulderY, z], [x, .281, kneeZ], .079, .060, iron, 'metal', 9);
      sculpt.bar(upper, 'bronze-piston-shaft', [x + side * .050, shoulderY - .038, z + .011],
        [x + side * .050, .252, kneeZ + .014], .026, .024, bronze, 'metal', 9);
      sculpt.bar(upper, 'shoulder-disc', [x - side * .058, shoulderY, z], [x + side * .085, shoulderY, z],
        .080, .070, '#6c554b', 'metal', 12);
      sculpt.bar(upper, 'bronze-shoulder-bolt', [x + side * .085, shoulderY, z], [x + side * .100, shoulderY, z],
        .047, .041, bronze, 'metal', 10);
      sculpt.bar(knee, 'knee-joint-disc', [x - side * .076, .247, kneeZ], [x + side * .083, .247, kneeZ],
        .067, .067, '#5a4842', 'metal', 11);
      sculpt.bar(knee, 'knee-fastener', [x + side * .080, .247, kneeZ], [x + side * .098, .247, kneeZ],
        .043, .037, bronze, 'metal', 9);
      sculpt.sweep(knee, 'lower-cast-leg', [
        [[x, .244, kneeZ], .050, .056], [[x, .182, (kneeZ + z) / 2], .057, .055],
        [[x, .097, z + .020], .068, .061],
      ], iron, { finish: 'metal', segments: 8 });
      sculpt.bar(knee, 'lower-hoof-collar', [x, .090, z + .012], [x, .122, z + .012], .078, .075, '#856451', 'metal', 9);
      for (const toe of sides) {
        sculpt.panel(foot, 'split-cast-iron-hoof', [x + toe * .048, .042, z + .049],
          [[-.041, -.042], [.041, -.042], [.033, .020], [.017, .043], [-.032, .032]], .122, iron,
        { finish: 'metal', bevel: .006, rotation: [0, toe * .082, 0], accent: '#7d6f66' });
      }
    }
    const plow = sculpt.joint(chassis, 'plowshare-' + name, [side * .202, .657, .198]);
    plows.push({ node: plow, side });
    sculpt.sweep(plow, 'rusted-plowshare-armor', [
      [[side * .083, .793, .169], .128, .024], [[side * .183, .753, .179], .162, .029],
      [[side * .272, .650, .182], .169, .027], [[side * .310, .524, .185], .147, .022],
      [[side * .323, .462, .190], .087, .010],
    ], rust, { finish: 'metal', accent: '#aa6141', samples: 10, segments: 10, across: [1, -.30, 0] });
    cropGlyph(sculpt, plow, [side * .339, .620, .205], .084, side);
    const rim: Point[] = [[side * .103, .790, .295], [side * .195, .753, .333],
      [side * .266, .660, .343], [side * .316, .543, .327], [side * .325, .467, .272]];
    sculpt.cord(plow, 'plowshare-wrought-rim', rim, .011, '#b07856', 'metal');
    for (const [x, y, z] of rim) {
      sculpt.mass(plow, 'plowshare-rivet', [x + side * .007, y + .005, z + .012], [.013, .015, .011],
        bronze, { finish: 'metal', segments: 6 });
    }
    briar(sculpt, chassis, [[side * .084, .793, .273], [side * .139, .826, .232],
      [side * .203, .802, .134], [side * .246, .753, .050], [side * .258, .732, -.074],
      [side * .160, .766, -.191], [side * .138, .742, -.260], [side * .245, .689, -.346],
      [side * .265, .617, -.399]], .014, side);
  }
  const anchors: readonly Point[] = [[0, .641, -.407], [0, .601, -.487], [0, .525, -.527],
    [0, .409, -.554], [0, .328, -.592], [0, .261, -.574]];
  let parent = chassis;
  for (let i = 0; i < anchors.length - 1; i++) {
    const p = anchors[i];
    const next = anchors[i + 1];
    const segment = sculpt.joint(parent, 'tail-link-' + (i + 1), p);
    tail.push(segment);
    sculpt.bar(segment, 'articulated-tail-iron', p, next, .028 - i * .002, .025 - i * .002, iron, 'metal');
    sculpt.mass(segment, 'tail-pin', p, [.039 - i * .003, .029 - i * .002, .032 - i * .002], bronze,
      { finish: 'metal', segments: 8 });
    const wrap: Point[] = Array.from({ length: 9 }, (_, j) => {
      const t = j / 8;
      return [Math.sin(t * Math.PI * 3) * .031, p[1] + (next[1] - p[1]) * t,
        p[2] + (next[2] - p[2]) * t + Math.cos(t * Math.PI * 3) * .030];
    });
    briar(sculpt, segment, wrap, .007, 0);
    parent = segment;
  }
  const tip = anchors[anchors.length - 1];
  sculpt.leaf(parent, 'rusted-tail-spade', tip, [.005, .162, -.598], .045, .030, rust, '#b4744f', [0, 0, -.017]);
  const root = sculpt.complete(options, animated ? 'animated' : 'base');
  if (animated) animateBramblehorn(root, { chassis, head, jaw, legs, plows, tail });
  return root;
}
