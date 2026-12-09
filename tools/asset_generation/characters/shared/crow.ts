import { animateCrow, type CrowSide } from './crowAnimation';
import { buckle, kerchief, pouch } from './minionDetails';
import { type DraftOptions, ellipse, type Point, Sculpt, sideName, sides } from './sculpt';

export function crow(elder: boolean, options: DraftOptions) {
  const sculpt = new Sculpt(elder ? 'monster_big_wraith' : 'monster_lesser_wraith');
  const animated = options.variant !== 'base';
  const body = sculpt.joint(sculpt.root, 'body', [0, .435, 0]);
  const head = sculpt.joint(body, 'head', [0, .675, .028]);
  const crest = animated ? sculpt.joint(head, 'crest', [-.017, .804, .100]) : head;
  const tail = sculpt.joint(body, 'tail-fan', [0, .382, -.100]);
  const rigSides: CrowSide[] = [];
  const dark = elder ? '#292d50' : '#32343c';
  const wing = elder ? '#333961' : '#2f3b53';
  const feather = elder ? '#4b5287' : '#42454e';
  const highlight = elder ? '#646da0' : '#596477';
  const throat = elder ? '#353a64' : '#67717c';
  const talon = elder ? '#514d3b' : '#37363c';
  sculpt.mass(body, 'pear-shaped-breast', [0, .423, .012], [.161, .244, .166], dark, { accent: feather, segments: 19 });
  sculpt.mass(body, 'neck', [0, .637, .049], [.108, .143, .109], dark, { segments: 15 });
  sculpt.mass(head, 'crow-skull', [0, .761, .057], [elder ? .111 : .122, .111, .112], dark,
    { accent: feather, segments: 17 });
  sculpt.sweep(head, 'upper-bill', [
    [[0, .741, .126], .068, .037], [[0, .733, .188], .066, .040],
    [[0, elder ? .721 : .715, .239], .047, .030],
    [[0, elder ? .682 : .709, elder ? .284 : .255], .004, .003],
  ], elder ? '#252832' : '#313d4e', { accent: '#20232b', segments: 10, samples: 8, across: [0, 1, 0] });
  const jaw = sculpt.joint(head, 'lower-mandible', [0, .690, .141]);
  sculpt.sweep(jaw, 'lower-bill', [
    [[0, .698, .135], .054, .023], [[0, .690, .175], .050, .013],
    [[0, .692, .217], .028, .008], [[0, elder ? .683 : .700, elder ? .273 : .252], .003, .003],
  ], '#1d2229', { segments: 9, samples: 6, across: [0, 1, 0] });
  if (animated) sculpt.joint(head, 'projectile_origin', [0, elder ? .687 : .705, elder ? .294 : .265]);
  const crestCount = elder ? 3 : 1;
  for (let i = 0; i < crestCount; i++) {
    sculpt.leaf(crest, 'swept-crest', [i * .018 - .017, .804 + i * .013, .100 - i * .031],
      [-.043 + i * .041, (elder ? .981 : .947) - i * .015, -.111 - .048 * i],
      .051 - i * .008, .025 - i * .003, feather, wing, [-.028, .017, -.020], [1, 0, 0]);
  }
  for (const side of sides) {
    const name = sideName(side);
    const eyeX = side * .079;
    const eyeY = elder ? .767 : .751;
    const tilt: Point = [0, side * .68, side * .13];
    sculpt.mass(head, 'dark-eye-rim', [eyeX, eyeY, .128], [.043, .041, .027], '#21232a', { rotation: tilt, segments: 10 });
    sculpt.mass(head, 'amber-iris', [eyeX + side * .012, eyeY, .149], [.029, .031, .013], elder ? '#e5ac42' : '#ecb656',
      { rotation: tilt, finish: 'gloss', segments: 10 });
    sculpt.mass(head, 'pupil', [eyeX + side * .018, eyeY + .001, .158], [.014, .022, .008], '#1c1917', { rotation: tilt, finish: 'gloss', segments: 9 });
    sculpt.mass(head, 'iris-catchlight', [eyeX + side * .021 - .005, eyeY + .013, .164], [.006, .006, .003], '#fff1bb', { segments: 7 });
    sculpt.leaf(head, 'sculpted-brow', [side * .041, eyeY + .017, .145], [side * .124, eyeY + (elder ? .044 : .018), .078],
      .022, .016, feather, dark, [0, .021, .011]);
    for (let i = 0; i < 3; i++) {
      sculpt.leaf(head, 'cheek-feather', [side * (.071 + i * .007), .721 - i * .028, .104],
        [side * (.130 - i * .004), .683 - i * .024, .036 - i * .023], .024, .015, i === 0 ? feather : throat,
        highlight, [side * .011, .016, 0], [1, 0, 0]);
    }
    const shoulder = sculpt.joint(body, 'wing-inner-' + name, [side * .115, .580, -.023]);
    const elbow = sculpt.joint(shoulder, 'wing-outer-' + name, [side * .354, .578, -.041]);
    if (animated) {
      sculpt.sweep(shoulder, 'wing-leading-edge', [
        [[side * .097, .565, -.009], .061, .057], [[side * .227, .584, -.026], .060, .064],
        [[side * .365, .580, -.043], .039, .057],
      ], wing, { segments: 9 });
      sculpt.sweep(elbow, 'wing-tip-leading-edge', [
        [[side * .331, .580, -.040], .045, .058], [[side * .376, .580, -.046], .036, .056],
        [[side * .495, .575, -.057], .018, .031],
      ], wing, { segments: 9 });
    } else {
      sculpt.sweep(shoulder, 'wing-leading-edge', [
        [[side * .097, .565, -.009], .061, .057], [[side * .227, .584, -.026], .060, .064],
        [[side * .376, .580, -.046], .036, .056], [[side * .495, .575, -.057], .018, .031],
      ], wing, { segments: 9 });
    }
    for (let i = 0; i < 9; i++) {
      const base = .126 + i * .048;
      const outer = i >= 4;
      const reach = .026 + i * .028;
      const drop = .227 - i * i * .00368;
      sculpt.leaf(outer ? elbow : shoulder, 'overlapping-flight-feather',
        [side * base, .578 - i * .001, -.043 - i * .005],
        [side * (base + reach), .578 - drop, -.062 - i * .013],
        .057 - i * .0007, .018 - i * .00085, i % 3 ? wing : dark, wing,
        [-side * .018, -.031 + i * .002, -.009], [0, 0, 1], true);
    }
    for (const facing of sides) {
      for (let row = 0; row < 2; row++) {
        for (let i = 0; i < 7 - row; i++) {
          const x = .130 + i * .056 + row * .025;
          const z = -.045 + facing * (.063 - i * .005);
          const y = .613 - row * .051 - i * .0022;
          sculpt.leaf(i >= 4 ? elbow : shoulder, 'wing-covert', [side * x, y, z],
            [side * (x + .105 - row * .022), y - .074 + i * .0032, z + facing * .012 - .034],
            .037 - row * .004, .014, i % 3 ? feather : wing, highlight, [0, -.009, facing * .015]);
        }
      }
    }
    const thigh = sculpt.joint(body, 'thigh-' + name, [side * .076, .280, -.004]);
    const foot = sculpt.joint(thigh, 'foot-' + name, [side * .085, .075, .022]);
    rigSides.push({ side, shoulder, elbow, thigh, foot });
    sculpt.mass(thigh, 'feathered-hock', [side * .077, .253, -.005], [.070, .096, .070], dark, { accent: feather, segments: 12 });
    sculpt.sweep(thigh, 'scaled-leg', [
      [[side * .077, .225, -.009], .029, .029], [[side * .079, .143, .008], .023, .025],
      [[side * .089, .058, .039], .035, .030],
    ], talon, { segments: 10 });
    for (let scale = 0; scale < 4; scale++) {
      const y = .082 + scale * .029;
      sculpt.cord(thigh, 'tarsus-scale', [[side * .085 - .019, y, .033], [side * .085, y + .003, .047 - scale * .004],
        [side * .085 + .019, y, .034 - scale * .004]], .0045, '#676050');
    }
    for (let digit = -1; digit <= 1; digit++) {
      const x = side * .088 + digit * .041;
      sculpt.sweep(foot, 'splayed-toe', [
        [[side * .087 + digit * .018, .052, .050], .020, .018],
        [[x, .043, .087], .022, .018], [[x + digit * .008, .029, .120 - Math.abs(digit) * .013], .013, .015],
      ], talon, { segments: 7 });
      sculpt.leaf(foot, 'dark-talon', [x + digit * .008, .037, .117 - Math.abs(digit) * .013],
        [x + digit * .011, .007, .155 - Math.abs(digit) * .012], .014, .014, '#222321', '#353533', [0, .012, 0]);
    }
    sculpt.cord(foot, 'rear-toe', [[side * .088, .047, .039], [side * .109, .029, -.011],
      [side * .124, .016, -.046]], .014, talon);
  }
  for (let i = -2; i <= 2; i++) {
    const spread = elder ? .070 : .058;
    sculpt.leaf(tail, 'tail-rectrix', [i * .027, .402 + Math.abs(i) * .006, -.121],
      [i * spread, .119 + Math.abs(i) * .017, (elder ? -.423 : -.368) + Math.abs(i) * .027],
      .065, .029, i % 2 ? wing : feather, wing, [0, -.048, -.016], [0, 1, -.40], true);
  }
  const breastSurface = (x: number, y: number, facing: number) => .012 + facing * (
    .166 * Math.sqrt(Math.max(.03, 1 - (x / .161) ** 2 - ((y - .423) / .244) ** 2)));
  for (const facing of sides) {
    for (let row = 0; row < 4; row++) {
      const count = row % 2 === 0 ? 4 : 5;
      for (let i = 0; i < count; i++) {
        const u = 2 * i / (count - 1) - 1;
        const y = .342 + row * .084;
        const x = u * (row === 0 ? .089 : .116);
        const low = y - .120;
        sculpt.leaf(body, 'layered-breast-feather', [x, y, breastSurface(x, y, facing) - facing * .009],
          [x * .90, low, breastSurface(x * .9, low, facing) + facing * .015],
          .043 - Math.abs(u) * .008, .017, row === 3 && !elder ? throat : feather,
          i % 2 ? highlight : wing, [u * .007, 0, facing * .028]);
      }
    }
  }
  if (elder) {
    const collar = sculpt.joint(body, 'dry-briar-collar', [0, .641, .026]);
    const loop = ellipse(0, .640, .030, .135, .126, 24).map(([x, y, z], i): Point => [x, y + Math.sin(i * 1.25) * .020, z]);
    sculpt.cord(collar, 'twisted-wood-collar', loop, .014, '#896646');
    for (let i = 1; i < loop.length; i += 3) {
      const [x, y, z] = loop[i];
      sculpt.leaf(collar, 'collar-thorn', [x, y, z], [x * 1.15, y + .036 + i % 2 * .024, z * 1.13],
        .014, .011, '#977348', '#c8985d');
    }
  } else {
    kerchief(sculpt, body, .661, .126, .122, .151, '#ad482c', '#bf5b38', true);
    sculpt.sweep(body, 'diagonal-pouch-strap', [
      [[-.095, .595, -.123], .012, .020], [[-.103, .602, .111], .012, .020],
      [[-.021, .461, .175], .009, .024], [[.111, .357, .134], .010, .022],
    ], '#885334', { finish: 'leather', samples: 11, segments: 7, across: [1, 0, 0] });
    buckle(sculpt, body, [-.024, .452, .194], .053, .043, '#bb9359');
    pouch(sculpt, body, [.119, .330, .135], .090, -.14);
  }
  const root = sculpt.complete(options, animated ? 'animated' : 'base');
  if (animated) animateCrow(root, elder, { body, head, jaw, crest, tail, sides: rigSides });
  return root;
}
