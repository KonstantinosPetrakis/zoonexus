import { amberBrooch, buckle, eyes, harvestLeaves, teamClothMaterial } from '../shared/minionDetails';
import { type DraftOptions, ellipse, type Point, Sculpt, sideName, sides } from '../shared/sculpt';

export function createBarrelshieldModel(options: DraftOptions = {}) {
  const sculpt = new Sculpt('minion_melee');
  const primal = options.variant === 'primal_harvest';
  const body = sculpt.joint(sculpt.root, 'body', [0, .46, 0]);
  const head = sculpt.joint(body, 'head', [0, .65, .025]);
  const fur = '#995831';
  const lighterFur = '#b77545';
  const wood = ['#885027', '#a06736', '#925d35', '#ad723f'];
  const blue = '#393d71';
  const cyan = '#3399b6';
  sculpt.mass(body, 'barrel-torso', [0, .48, 0], [.194, .20, .142], fur, { segments: 16 });
  sculpt.mass(head, 'skull', [0, .758, .028], [.147, .133, .142], fur, { segments: 18 });
  sculpt.mass(head, 'muzzle', [0, .706, .154], [.104, .070, .075], '#cf9863', { accent: '#e0ad77', segments: 16 });
  sculpt.mass(head, 'nose', [0, .738, .224], [.038, .023, .024], '#38231e', { finish: 'leather', segments: 12 });
  sculpt.cord(head, 'smile', [[-.063, .704, .208], [-.033, .690, .221], [0, .688, .230], [.039, .688, .217], [.060, .701, .211]], .0033, '#654029');
  eyes(sculpt, head, [0, .778, .146], .058, .029, .026, '#774823', '#4a2a1f');

  for (const side of sides) {
    const name = sideName(side);
    sculpt.mass(head, 'rounded-ear-' + name, [side * .134, .822, .065], [.042, .042, .027], lighterFur);
    sculpt.mass(head, 'inner-ear-' + name, [side * .140, .825, .084], [.027, .027, .012], '#824a35', { segments: 9 });
    const arm = sculpt.joint(body, 'upper-arm-' + name, [side * .163, .608, .004]);
    const elbow = sculpt.joint(arm, 'forearm-' + name, [side * .346, .604, .012]);
    const hand = sculpt.joint(elbow, 'paw-' + name, [side * .507, .602, .019]);
    sculpt.sweep(arm, 'muscular-upper-arm', [
      [[side * .139, .602, .003], .053, .049], [[side * .221, .613, .004], .081, .069],
      [[side * .361, .604, .012], .053, .048],
    ], fur, { accent: lighterFur, samples: 6, segments: 10 });
    sculpt.sweep(elbow, 'bare-forearm', [
      [[side * .325, .604, .011], .056, .045], [[side * .403, .609, .014], .065, .056],
      [[side * .514, .600, .019], .026, .039],
    ], fur, { accent: lighterFur, samples: 5, segments: 10 });
    sculpt.mass(hand, 'paw-palm', [side * .529, .599, .022], [.049, .026, .044], lighterFur, { segments: 10 });
    for (let digit = 0; digit < 3; digit++) {
      sculpt.mass(hand, 'paw-digit', [side * (.561 + digit * .006), .596, .054 - digit * .026],
        [.028, .012, .016], fur, { segments: 7 });
    }
    const thigh = sculpt.joint(body, 'thigh-' + name, [side * .112, .314, .011]);
    const foot = sculpt.joint(thigh, 'foot-' + name, [side * .167, .121, .028]);
    sculpt.mass(thigh, 'haunch', [side * .130, .239, 0], [.103, .133, .110], fur, { rotation: [0, 0, -side * .17] });
    sculpt.mass(foot, 'plantigrade-paw', [side * .166, .053, .056], [.096, .073, .115], fur, { segments: 12, floor: .005 });
    for (let toe = -1; toe <= 1; toe++) {
      sculpt.mass(foot, 'dark-claw', [side * .168 + toe * .047, .024, .146], [.025, .024, .031], '#5e3928', { segments: 7, floor: .005 });
    }
    const binding: Point[] = Array.from({ length: 14 }, (_, i) => {
      const a = Math.PI * i * 2 / 13;
      return [side * (.192 + .021 * Math.cos(a)), .597 + Math.sin(a) * .085, Math.cos(a) * .071];
    });
    sculpt.cord(body, 'cyan-shoulder-binding', binding, .010, cyan);
  }

  const mantle = sculpt.joint(head, 'quill-mantle', [0, .80, -.050]);
  for (let row = 0; row < 4; row++) {
    const y = .603 + row * .087;
    const count = row === 3 ? 7 : 9;
    for (let i = 0; i < count; i++) {
      const angle = -1.74 + 3.48 * i / (count - 1) + (row % 2 ? .10 : 0);
      const x = Math.sin(angle) * (.157 - row * .011);
      const z = -.014 - Math.cos(angle) * (.137 - row * .009);
      const start: Point = [x * .67, y + (3 - row) * .028, z * .55 + .012];
      const end: Point = [x * (row === 3 ? 1.70 : 1.44),
        y + (row === 3 ? .125 - Math.abs(Math.sin(angle)) * .049 : -.018 + row * .013), z - .113 + row * .011];
      sculpt.leaf(mantle, 'cream-tipped-quill', start, end, .036 + row * .003, .034,
        i % 2 ? '#764023' : '#874823', '#f5ddab', [x * .14, .032, -.015], [Math.sin(angle), .24, -Math.cos(angle)]);
    }
  }

  const armor = sculpt.joint(body, 'barrel-armor', [0, .50, 0]);
  for (let i = 0; i < 18; i++) {
    const angle = 2 * Math.PI * i / 18;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const tall = .122 + .016 * Math.abs(cos);
    sculpt.panel(armor, 'fitted-oak-slat', [sin * .174, .483, cos * .137],
      [[-.025, -tall], [-.029, tall - .015], [-.017, tall], [.019, tall], [.029, tall - .009], [.024, -tall]],
      .032, wood[i % wood.length], { bevel: .005, rotation: [0, angle, 0], accent: '#b17a49' });
  }
  for (const y of [.424, .551]) {
    const belt = ellipse(0, y, 0, .190, .158, 20);
    sculpt.sweep(armor, 'iron-barrel-band', belt.map((p) => [p, .010, .021]), '#504341',
      { finish: 'leather', across: [0, 1, 0], samples: 22, segments: 7 });
    sculpt.panel(armor, 'buckle-leather-seat', [0, y, .168], [[-.056, -.022], [.056, -.022], [.056, .022], [-.056, .022]],
      .015, '#594440', { finish: 'leather' });
    buckle(sculpt, armor, [0, y, .177], .089, .056, '#8b8176');
    for (let i = 1; i < belt.length - 1; i++) {
      const [x, yy, z] = belt[i];
      if (Math.abs(x) < .068 && z > 0) continue;
      sculpt.mass(armor, 'hammered-rivet', [x * 1.052, yy, z * 1.070], [.009, .009, .009], '#857568', { finish: 'metal', segments: 6 });
    }
  }
  for (const end of sides) {
    const rotation: Point = [end * .23, end < 0 ? Math.PI : 0, 0];
    sculpt.panel(body, 'indigo-tabard', [0, .330, end * .150], [[-.125, .044], [.125, .044], [.107, -.083],
      [0, -.132], [-.107, -.083]], .017, blue, { rotation, accent: '#56588c' });
    sculpt.cord(body, 'tabard-hem', [[-.096, .345, end * .166], [-.083, .259, end * .182], [0, .223, end * .192],
      [.083, .259, end * .182], [.096, .345, end * .166]], .008, '#6e81b4');
  }
  sculpt.cord(body, 'cyan-waist-cord', ellipse(0, .369, 0, .174, .150), .012, cyan);
  for (const side of sides) {
    sculpt.cord(body, 'cyan-tie-end', [[side * .150, .376, .090], [side * .183, .355, .069], [side * .194, .324, .082]], .008, cyan);
  }
  if (primal) {
    const overlay = sculpt.joint(armor, 'primal-leaf-armor', [0, .53, 0]);
    harvestLeaves(sculpt, overlay, .623, .185, .162, .093, 3, 12);
    amberBrooch(sculpt, overlay, [0, .625, .179], .032);
    for (const side of sides) {
      sculpt.leaf(overlay, 'root-waist-plate', [side * .173, .368, .074], [side * .016, .313, .197], .029, .016,
        '#765039', '#9d7150', [0, .024, .024]);
    }
  }
  teamClothMaterial(body, 'team_trim', ['indigo-tabard']);
  teamClothMaterial(body, 'team_accent', ['tabard-hem', 'cyan-shoulder-binding', 'cyan-waist-cord', 'cyan-tie-end']);
  return sculpt.complete(options, primal ? 'primal_harvest' : 'base');
}
