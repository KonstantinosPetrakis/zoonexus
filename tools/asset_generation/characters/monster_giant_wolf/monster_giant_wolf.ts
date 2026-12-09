import { kettleHarness } from '../shared/burrow';
import { type DraftOptions, type Point, Sculpt, sideName, sides } from '../shared/sculpt';
import { createBurrowBoarClips, type BoarLeg } from './boarAnimation';

export function createBurrowBoarModel(options: DraftOptions = {}) {
  const sculpt = new Sculpt('monster_giant_wolf');
  const body = sculpt.joint(sculpt.root, 'body', [0, .474, -.022]);
  const head = sculpt.joint(body, 'head', [0, .562, .240]);
  const legs: BoarLeg[] = [];
  const ears = [];
  const cocoa = '#79492f';
  const dark = '#55301d';
  const hide = '#a26747';
  sculpt.mass(body, 'heavy-barrel', [0, .486, -.071], [.265, .269, .397], cocoa, { accent: hide, segments: 19 });
  sculpt.mass(body, 'deep-belly', [0, .323, -.052], [.229, .132, .294], '#8e5537', { segments: 16 });
  sculpt.mass(head, 'strong-neck', [0, .558, .183], [.226, .207, .184], cocoa, { segments: 17 });
  sculpt.sweep(head, 'boar-wedge-skull', [
    [[0, .601, .137], .146, .188], [[0, .533, .271], .183, .170],
    [[0, .467, .431], .142, .107], [[0, .472, .497], .106, .070],
  ], cocoa, { accent: hide, segments: 14, samples: 11, across: [0, 1, 0] });
  sculpt.mass(head, 'lower-jowl', [0, .424, .340], [.149, .085, .132], dark, { accent: cocoa, segments: 15 });
  sculpt.panel(head, 'flush-pig-snout', [0, .474, .493], [[-.089, -.054], [-.111, -.016], [-.076, .059],
    [.076, .059], [.111, -.016], [.089, -.054]], .042, '#ae624b', { bevel: .018, accent: '#c77b61' });
  for (const side of sides) {
    const name = sideName(side);
    sculpt.mass(head, 'dark-nose-mark', [side * .038, .474, .532], [.021, .033, .004], '#613625',
      { rotation: [0, 0, side * .17], segments: 9 });
    const ear = sculpt.joint(head, 'ear-' + name, [side * .147, .635, .261]);
    ears.push({ node: ear, side });
    sculpt.leaf(ear, 'swept-boar-ear', [side * .135, .617, .279], [side * .245, .759, .213], .049, .028,
      cocoa, hide, [side * .024, .015, -.019]);
    sculpt.leaf(ear, 'pink-ear-inset', [side * .172, .648, .285], [side * .229, .730, .253], .027, .009,
      '#a7614d', '#c4876f', [side * .012, .002, -.007]);
    sculpt.mass(head, 'boar-eye-rim', [side * .137, .579, .357], [.044, .030, .020], '#422c26',
      { rotation: [0, side * .53, side * .31], segments: 10 });
    sculpt.mass(head, 'eye-white', [side * .140, .574, .367], [.032, .019, .013], '#f6e0b9',
      { rotation: [0, side * .53, side * .31], segments: 9 });
    sculpt.mass(head, 'boar-pupil', [side * .134, .573, .379], [.013, .015, .007], '#2d211b', { finish: 'gloss', segments: 8 });
    sculpt.leaf(head, 'heavy-fur-brow', [side * .075, .579, .390], [side * .194, .632, .325], .026, .023,
      dark, '#71462e', [side * .007, .013, .016]);
    sculpt.sweep(head, 'ivory-tusk-' + name, [
      [[side * .091, .438, .464], .039, .041], [[side * .130, .426, .472], .046, .041],
      [[side * .189, .440, .452], .039, .037], [[side * .212, .486, .420], .028, .028],
      [[side * .205, .549, .396], .002, .003],
    ], '#d1a675', { accent: '#f8dfab', segments: 11, samples: 11 });
    for (const front of sides) {
      const z = front === 1 ? .194 : -.336;
      const x = side * .163;
      const label = (front === 1 ? 'front-' : 'rear-') + name;
      const leg = sculpt.joint(body, 'thigh-' + label, [x, .429, z]);
      const shin = sculpt.joint(leg, 'shin-' + label, [x * 1.09, .178, z + front * .013]);
      const foot = sculpt.joint(shin, 'hoof-' + label, [x * 1.11, .080, z + .027]);
      legs.push({ thigh: leg, shin, foot, front, side });
      sculpt.sweep(leg, 'heavy-leg', [
        [[x, .464, z], .103, .117], [[x * 1.11, .359, z], .106, .108],
        [[x * 1.10, .247, z + front * .040], .076, .079], [[x * 1.09, .164, z + front * .018], .058, .060],
      ], cocoa, { accent: hide, segments: 11, samples: 7 });
      sculpt.sweep(shin, 'short-shin', [
        [[x * 1.10, .184, z + front * .018], .060, .063], [[x * 1.11, .094, z + .025], .056, .060],
        [[x * 1.11, .060, z + .031], .066, .071],
      ], cocoa, { segments: 9 });
      for (const split of sides) {
        sculpt.panel(foot, 'split-hoof-half', [x * 1.11 + split * .037, .037, z + .060],
          [[-.032, -.038], [.031, -.038], [.027, .018], [.017, .039], [-.023, .028]],
          .101, '#423734', { bevel: .005, rotation: [0, split * .11, 0], accent: '#5e524a' });
      }
    }
    sculpt.panel(body, 'riveted-shoulder-scrap', [side * .229, .579, .152], [[-.109, .010], [-.067, .070],
      [.063, .074], [.103, .021], [.072, -.077], [-.077, -.059]], .019, '#82766b',
    { rotation: [-.14, side * 1.06, side * .39], finish: 'metal', bevel: .010, accent: '#ad9581' });
    for (let i = 0; i < 3; i++) {
      sculpt.mass(body, 'shoulder-bolt', [side * (.265 + i * .006), .547 + i * .023, .101 + i * .060],
        [.013, .012, .012], '#b09b80', { finish: 'metal', segments: 7 });
    }
  }
  const mane = sculpt.joint(head, 'bristle-crest', [0, .680, .212]);
  for (let row = 0; row < 4; row++) {
    for (let i = -2; i <= 2; i++) {
      const x = i * (.043 + row * .003);
      sculpt.leaf(mane, 'swept-boar-bristle', [x, .620 + row * .043, .279 - row * .071],
        [x * 1.37, .900 - row * .004 - Math.abs(i) * .049, .131 - row * .064],
        .049, .037, i % 2 ? '#442c22' : '#4c3023', '#553626', [x * .15, .012, .041], [0, 0, 1]);
    }
  }
  const tail = sculpt.joint(body, 'curled-tail', [0, .537, -.425]);
  const curl: Point[] = [[0, .529, -.424], [0, .526, -.477], [0, .556, -.534]];
  for (let i = 0; i <= 14; i++) {
    const t = i * .39;
    const r = .059 - i * .0028;
    curl.push([Math.sin(t * .75) * .026, .608 - Math.cos(t) * r, -.524 - Math.sin(t) * r]);
  }
  sculpt.sweep(tail, 'short-curled-tail', curl.map((p, i) => [p, .031 - i * .0012, .030 - i * .0012]), cocoa,
    { samples: 22, segments: 8, across: [1, 0, 0], accent: hide });
  const kettle = kettleHarness(sculpt, body, true);
  const animated = options.variant !== 'base';
  const root = sculpt.complete(options, animated ? 'animated' : 'base');
  if (animated) {
    root.animations = createBurrowBoarClips(root, { body, head, legs, ears, mane, tail, kettle });
    root.userData.sculptRuntime.pose = 'articulated clips';
  }
  return root;
}
