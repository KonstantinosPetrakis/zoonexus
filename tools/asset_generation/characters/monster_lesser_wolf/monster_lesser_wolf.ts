import { kettleHarness } from '../shared/burrow';
import type { PlantedLeg } from '../shared/monsterAnimation';
import { type DraftOptions, Sculpt, sideName, sides } from '../shared/sculpt';
import { animateBadger } from './badgerAnimation';

export function createBurrowBadgerModel(options: DraftOptions = {}) {
  const sculpt = new Sculpt('monster_lesser_wolf');
  const animated = options.variant !== 'base';
  const body = sculpt.joint(sculpt.root, 'body', [0, .446, -.057]);
  const head = sculpt.joint(body, 'head', [0, .555, .237]);
  const ears = [];
  const legs: PlantedLeg[] = [];
  const ash = '#615b55';
  const shadow = '#393637';
  const silver = '#d4c5ae';
  sculpt.mass(body, 'long-arched-torso', [0, .472, -.060], [.234, .257, .402], ash, { accent: '#78716b', segments: 19 });
  sculpt.mass(body, 'pale-belly', [0, .318, -.027], [.205, .130, .297], '#9e8e7e', { segments: 15 });
  sculpt.mass(head, 'badger-neck', [0, .533, .197], [.191, .204, .166], ash, { segments: 17 });
  sculpt.sweep(head, 'tapered-silver-skull', [
    [[0, .622, .188], .150, .187], [[0, .561, .299], .160, .146],
    [[0, .500, .426], .124, .096], [[0, .470, .515], .056, .050],
  ], silver, { accent: '#e7dac4', segments: 14, samples: 13, across: [0, 1, 0] });
  sculpt.mass(head, 'badger-nose', [0, .475, .525], [.053, .034, .029], '#372f2b', { finish: 'leather', segments: 11 });
  sculpt.cord(head, 'badger-mouth', [[-.064, .453, .484], [-.033, .440, .509], [0, .439, .524],
    [.033, .440, .509], [.064, .453, .484]], .0036, '#765f51');
  for (const side of sides) {
    const name = sideName(side);
    const ear = sculpt.joint(head, 'ear-' + name, [side * .137, .667, .238]);
    ears.push({ node: ear, side });
    sculpt.mass(ear, 'round-pale-ear', [side * .144, .699, .239], [.047, .061, .039], silver,
      { rotation: [-.20, side * .35, side * -.22], segments: 11 });
    sculpt.mass(ear, 'dark-inner-ear', [side * .147, .703, .268], [.031, .044, .016], shadow,
      { rotation: [-.2, side * .37, side * -.22], segments: 10 });
    sculpt.sweep(head, 'tapered-badger-eye-stripe', [
      [[side * .106, .708, .253], .048, .014], [[side * .107, .638, .340], .059, .022],
      [[side * .102, .554, .422], .043, .021], [[side * .059, .504, .486], .022, .014],
      [[side * .038, .485, .510], .001, .002],
    ], '#302d30', { accent: '#4b4140', segments: 10, samples: 11 });
    sculpt.mass(head, 'small-eye', [side * .101, .557, .439], [.020, .021, .011], '#231c1a',
      { rotation: [0, side * .59, 0], finish: 'gloss', segments: 8 });
    sculpt.mass(head, 'warm-eye-glint', [side * .102, .568, .450], [.006, .006, .003], '#d1bda7', { segments: 6 });
    for (let i = 0; i < 4; i++) {
      sculpt.leaf(head, 'pale-cheek-ruff', [side * (.095 + i * .013), .529 + i * .044, .291 + i * .013],
        [side * (.185 - .010 * (i % 2)), .445 + i * .059, .178 - i * .014], .047, .031,
        silver, i % 2 ? '#b6a691' : '#e5d5bd', [side * .020, -.016, 0], [1, 0, 0]);
    }
    for (const front of sides) {
      const x = side * .154;
      const z = front === 1 ? .210 : -.356;
      const prefix = (front === 1 ? 'front-' : 'rear-') + name;
      const leg = sculpt.joint(body, prefix + '-leg', [x, .419, z]);
      const kneePoint = [x * 1.10, .258, z - .036] as const;
      const knee = animated ? sculpt.joint(leg, prefix + '-knee', kneePoint) : leg;
      const ankle = sculpt.joint(knee, prefix + '-paw', [x * 1.11, .111, z + .021]);
      legs.push({ upper: leg, knee, foot: ankle, front, side });
      if (animated) {
        sculpt.sweep(leg, 'badger-upper-leg', [
          [[x, .469, z], .100, .106], [[x * 1.08, .331, z + front * .031], .097, .096],
          [kneePoint, .079, .083], [[x * 1.11, .212, z - .025], .066, .075],
        ], ash, { accent: '#494545', segments: 10, samples: 7 });
        sculpt.sweep(knee, 'badger-lower-leg', [
          [[x * 1.095, .289, z - .033], .073, .080], [kneePoint, .074, .080],
          [[x * 1.11, .197, z - .018], .065, .079], [[x * 1.11, .077, z + .055], .061, .064],
        ], '#59534f', { accent: '#494545', segments: 10, samples: 7 });
      } else {
        sculpt.sweep(leg, 'bent-badger-leg', [
          [[x, .469, z], .100, .106], [[x * 1.08, .331, z + front * .031], .097, .096],
          [[x * 1.11, .197, z - .018], .065, .079], [[x * 1.11, .077, z + .055], .061, .064],
        ], ash, { accent: '#494545', segments: 10, samples: 8 });
      }
      sculpt.mass(ankle, 'black-paw-pad', [x * 1.13, .045, z + .067], [.080, .065, .104], shadow, { segments: 11, floor: 0 });
      for (let digit = 0; digit < 4; digit++) {
        const dx = x * 1.13 + (digit - 1.5) * .038;
        sculpt.mass(ankle, 'paw-knuckle', [dx, .043, z + .114 - Math.abs(digit - 1.5) * .009],
          [.025, .034, .044], '#474040', { segments: 7, floor: 0 });
        sculpt.leaf(ankle, 'short-claw', [dx, .052, z + .126], [dx, .014, z + .178 - Math.abs(digit - 1.5) * .013],
          .013, .012, '#544c48', '#8d7f71', [0, .020, 0], [0, 1, 0]);
      }
    }
    for (let i = 0; i < 5; i++) {
      const z = -.323 + i * .111;
      sculpt.leaf(body, 'ragged-flank-fur', [side * .171, .496, z + .073],
        [side * .225, .348 + i * .009, z - .066], .052, .029, ash, '#6a625b', [side * .030, 0, 0], [1, 0, 0]);
    }
  }
  const tail = sculpt.joint(body, 'grizzled-tail', [0, .458, -.420]);
  sculpt.sweep(tail, 'stubby-tail', [
    [[0, .473, -.404], .078, .067], [[0, .460, -.487], .078, .063],
    [[0, .403, -.540], .054, .052], [[0, .378, -.570], .005, .011],
  ], ash, { accent: '#b3a798', segments: 10, samples: 8, across: [1, 0, 0] });
  const lid = kettleHarness(sculpt, body, false);
  const root = sculpt.complete(options, animated ? 'animated' : 'base');
  if (animated) animateBadger(root, { body, head, ears, legs, tail, lid });
  return root;
}
