import { amberBrooch, buckle, eyes, harvestLeaves, kerchief, pouch, teamClothMaterial } from '../shared/minionDetails';
import { type DraftOptions, ellipse, type Point, Sculpt, sideName, sides } from '../shared/sculpt';

export function createSeedcartEngineerModel(options: DraftOptions = {}) {
  const sculpt = new Sculpt('minion_siege');
  const primal = options.variant === 'primal_harvest';
  const body = sculpt.joint(sculpt.root, 'body', [0, .399, 0]);
  const head = sculpt.joint(body, 'head', [0, .632, .016]);
  const cream = '#efd0a4';
  const tan = '#b67947';
  const trousers = '#754934';
  const canvas = '#47436b';
  sculpt.mass(body, 'torso', [0, .466, 0], [.133, .151, .101], cream, { segments: 16 });
  sculpt.mass(body, 'trouser-seat', [0, .253, -.012], [.147, .094, .108], trousers, { segments: 14 });
  sculpt.mass(head, 'rabbit-skull', [0, .723, .030], [.151, .115, .118], tan, { segments: 18 });
  sculpt.mass(head, 'cream-lower-face', [0, .680, .081], [.140, .070, .105], cream, { accent: '#f9ddba', segments: 17 });
  sculpt.mass(head, 'coral-nose', [0, .701, .181], [.022, .014, .014], '#b8745a', { finish: 'leather', segments: 8 });
  sculpt.cord(head, 'rabbit-mouth', [[-.045, .667, .173], [-.020, .655, .177], [0, .671, .183], [.021, .655, .176], [.043, .669, .173]], .0031, '#825b44');
  eyes(sculpt, head, [0, .733, .133], .053, .028, .035, '#774e2a', '#644029');
  sculpt.sweep(head, 'leather-goggle-strap', ellipse(0, .790, .020, .134, .101, 20).map((p) => [p, .012, .022]),
    '#5c351f', { finish: 'leather', segments: 7, across: [0, 1, 0], samples: 22 });
  const goggles = sculpt.joint(head, 'brow-goggles', [0, .824, .097]);
  sculpt.bar(goggles, 'goggle-bridge', [-.030, .818, .120], [.030, .818, .120], .014, .014, '#ad7033', 'metal');
  for (const side of sides) {
    const name = sideName(side);
    const ear = sculpt.joint(head, 'ear-' + name, [side * .077, .800, .004]);
    sculpt.mass(ear, 'rounded-rabbit-ear', [side * .102, .897, -.008], [.062, .107, .041], tan,
      { accent: '#a56a3e', rotation: [-.22, 0, -side * .33], segments: 13 });
    sculpt.mass(ear, 'pale-ear-rim', [side * .102, .887, .012], [.047, .082, .029], cream,
      { rotation: [-.22, 0, -side * .33], segments: 12 });
    sculpt.mass(ear, 'salmon-ear-inset', [side * .109, .898, .037], [.031, .055, .013], '#d88c76',
      { rotation: [-.22, 0, -side * .33], segments: 10 });
    sculpt.mass(head, 'incisor', [side * .009, .650, .172], [.011, .018, .012], '#fbe5c8', { segments: 8 });
    for (let tuft = 0; tuft < 2; tuft++) {
      sculpt.leaf(head, 'rabbit-cheek-tuft', [side * .083, .687 - tuft * .025, .079],
        [side * (.181 - tuft * .015), .681 - tuft * .024, .070], .021, .021, cream, '#fbe0b5');
    }
    const lens: Point = [side * .068, .827, .130];
    const tilt: Point = [-.45, side * .22, 0];
    sculpt.mass(goggles, 'lens-cup', [lens[0], .819, .116], [.050, .045, .024], '#593b2d', { rotation: tilt, finish: 'leather' });
    sculpt.mass(goggles, 'smoked-lens', lens, [.035, .034, .014], '#34434a', { rotation: tilt, finish: 'gloss' });
    sculpt.ring(goggles, 'brass-goggle-rim', lens, .036, .009, '#d7a354', tilt);
    sculpt.mass(head, 'goggle-strap-rivet', [side * .102, .790, -.054], [.019, .020, .012], '#bb8846', { finish: 'metal', segments: 7 });

    const arm = sculpt.joint(body, 'upper-arm-' + name, [side * .130, .542, 0]);
    const forearm = sculpt.joint(arm, 'forearm-' + name, [side * .282, .539, 0]);
    const hand = sculpt.joint(forearm, 'paw-' + name, [side * .382, .541, .010]);
    sculpt.sweep(arm, 'rabbit-upper-arm', [
      [[side * .104, .538, 0], .051, .053], [[side * .172, .545, 0], .056, .068],
      [[side * .284, .541, .005], .037, .046],
    ], cream, { segments: 10 });
    sculpt.mass(arm, 'toast-arm-patch', [side * .218, .579, .015], [.053, .018, .038], tan, { segments: 10 });
    sculpt.sweep(forearm, 'bare-forearm', [
      [[side * .266, .540, .004], .036, .045], [[side * .332, .544, .009], .036, .036],
      [[side * .395, .541, .013], .020, .031],
    ], cream, { segments: 9 });
    sculpt.mass(hand, 'rabbit-paw', [side * .410, .534, .014], [.049, .025, .039], cream, { segments: 10 });
    for (let digit = 0; digit < 3; digit++) {
      sculpt.mass(hand, 'paw-digit', [side * (.441 + digit * .005), .529, -.010 + digit * .022],
        [.027, .015, .015], cream, { segments: 7 });
    }
    const leg = sculpt.joint(body, 'thigh-' + name, [side * .097, .252, 0]);
    const foot = sculpt.joint(leg, 'foot-' + name, [side * .131, .086, .001]);
    sculpt.mass(leg, 'puffed-trouser-leg', [side * .105, .184, 0], [.082, .115, .100], trousers,
      { rotation: [0, 0, .18 * side], accent: '#925e3e' });
    sculpt.bar(leg, 'rolled-ankle-cuff', [side * .127, .085, -.003], [side * .127, .124, -.003], .063, .072, '#a66d4a', 'matte', 12);
    sculpt.mass(foot, 'wide-foot', [side * .130, .031, .043], [.075, .048, .097], cream, { segments: 13, floor: 0 });
    for (let digit = -1; digit <= 1; digit++) {
      sculpt.mass(foot, 'foot-toe', [side * .132 + digit * .042, .024, .100 - .007 * Math.abs(digit)],
        [.025, .032, .044], cream, { segments: 7, floor: 0 });
    }
    sculpt.panel(body, 'vest-front-panel', [side * .074, .463, .098], [[-.056, -.095], [.050, -.088], [.051, .038],
      [.030, .119], [-.022, .105], [-.046, .038]], .031, canvas, { rotation: [0, side * .36, side * .12], bevel: .007 });
    sculpt.panel(body, 'vest-pocket', [side * .075, .405, .122], [[-.037, -.030], [.033, -.027], [.034, .031], [-.036, .028]],
      .006, '#56547f', { rotation: [0, side * .26, side * .08] });
    sculpt.cord(body, 'vest-honey-stitch', [[side * .045, .541, .104], [side * .030, .463, .120], [side * .024, .381, .117]], .0033, '#bb9060');
    pouch(sculpt, body, [side * .133, .277, .082], .068, -side * .17);
  }
  const vestBack = [[-.121, -.105], [.121, -.105], [.141, -.073], [.139, .087], [.083, .128],
    [-.086, .128], [-.130, .096], [-.144, -.071]] as const;
  sculpt.panel(body, 'indigo-vest-back', [0, .467, -.090], vestBack, .053, canvas,
    { bevel: .010, rotation: [0, Math.PI, 0], accent: '#55547b' });
  sculpt.sweep(body, 'waist-belt', ellipse(0, .323, 0, .137, .108, 18).map((p) => [p, .010, .021]),
    '#51331f', { across: [0, 1, 0], segments: 7, samples: 20, finish: 'leather' });
  buckle(sculpt, body, [0, .323, .130], .063, .049, '#c18b42');
  kerchief(sculpt, body, .638, .133, .111, .111, '#29879b', '#4eb1c2', true);
  const tail = sculpt.joint(body, 'pom-tail', [0, .293, -.109]);
  sculpt.mass(tail, 'rabbit-pom-tail', [0, .286, -.132], [.068, .072, .067], cream, { segments: 12, accent: '#f6dcba' });
  for (const side of sides) {
    sculpt.mass(tail, 'pom-tuft', [side * .029, .293, -.165], [.035, .045, .038], cream, { segments: 9 });
  }
  if (primal) {
    const overlay = sculpt.joint(body, 'primal-leaf-vest', [0, .520, 0]);
    harvestLeaves(sculpt, overlay, .586, .140, .115, .089, 3, 11);
    amberBrooch(sculpt, overlay, [0, .505, .154], .029);
  }
  teamClothMaterial(body, 'team_trim', ['vest-front-panel', 'vest-pocket', 'indigo-vest-back']);
  teamClothMaterial(body, 'team_accent', ['scarf-wrap', 'scarf-bib', 'scarf-knot', 'scarf-knot-upper', 'scarf-knot-lower']);
  return sculpt.complete(options, primal ? 'primal_harvest' : 'base');
}
