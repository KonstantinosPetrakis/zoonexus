import { amberBrooch, eyes, harvestLeaves, kerchief, pouch, teamClothMaterial } from '../shared/minionDetails';
import { type DraftOptions, ellipse, Sculpt, sideName, sides } from '../shared/sculpt';

export function createAcornSlingerModel(options: DraftOptions = {}) {
  const sculpt = new Sculpt('minion_ranged');
  const primal = options.variant === 'primal_harvest';
  const body = sculpt.joint(sculpt.root, 'body', [0, .41, 0]);
  const head = sculpt.joint(body, 'head', [0, .652, .018]);
  const coat = '#ad542d';
  const warm = '#cb7540';
  const cream = '#e9ba87';
  const pale = '#f7d6a4';
  const vest = '#716342';
  sculpt.mass(body, 'russet-torso', [0, .448, -.006], [.117, .210, .096], coat, { segments: 16 });
  sculpt.mass(body, 'ivory-belly', [0, .419, .073], [.069, .137, .037], cream, { accent: pale });
  sculpt.mass(head, 'squirrel-cranium', [0, .746, .030], [.132, .116, .121], coat, { accent: warm, segments: 16 });
  sculpt.mass(head, 'pale-muzzle', [0, .697, .126], [.113, .049, .056], cream, { accent: pale, segments: 14 });
  sculpt.mass(head, 'nose', [0, .720, .182], [.028, .015, .018], '#432920', { finish: 'gloss', segments: 9 });
  sculpt.cord(head, 'smile', [[-.066, .692, .156], [-.027, .681, .175], [0, .684, .183], [.032, .681, .176], [.063, .693, .154]], .003, '#815136');
  eyes(sculpt, head, [0, .754, .139], .056, .032, .040, '#794221', '#ae592d');
  for (const side of sides) {
    const name = sideName(side);
    const ear = sculpt.joint(head, 'ear-' + name, [side * .097, .818, .019]);
    sculpt.sweep(ear, 'tufted-ear', [
      [[side * .091, .807, .030], .029, .023], [[side * .112, .879, .015], .046, .024],
      [[side * .105, .938, .006], .029, .018], [[side * .106, .981, .002], .006, .004],
    ], coat, { accent: '#934123', segments: 9, samples: 8 });
    sculpt.leaf(ear, 'pale-ear-inner', [side * .135, .935, .024], [side * .102, .824, .050],
      .023, .008, '#db9b6a', '#efbe90', [side * -.017, 0, .009]);
    sculpt.leaf(ear, 'ear-tip', [side * .105, .950, .009], [side * .143, .985, -.001], .011, .008,
      coat, '#904623', [0, .012, 0]);
    sculpt.mass(head, 'incisor', [side * .010, .665, .171], [.012, .019, .009], '#fff0d0', { segments: 7 });
    for (let tuft = 0; tuft < 3; tuft++) {
      sculpt.leaf(head, 'cream-cheek-tuft', [side * .064, .718 - tuft * .021, .131],
        [side * (.160 - tuft * .012), .707 - tuft * .017, .105 - tuft * .015], .021, .018, cream, pale, [0, .012, .008]);
    }
    const arm = sculpt.joint(body, 'upper-arm-' + name, [side * .104, .587, 0]);
    const forearm = sculpt.joint(arm, 'forearm-' + name, [side * .261, .589, 0]);
    const hand = sculpt.joint(forearm, 'paw-' + name, [side * .419, .589, .006]);
    sculpt.mass(arm, 'oat-sleeve', [side * .147, .588, 0], [.080, .055, .062], '#d7b68a');
    sculpt.bar(arm, 'rolled-sleeve-cuff', [side * .174, .588, 0], [side * .221, .588, 0], .057, .051, '#ecd0a8', 'matte', 11);
    sculpt.sweep(forearm, 'russet-forearm', [
      [[side * .199, .590, 0], .040, .037], [[side * .289, .588, .005], .029, .034],
      [[side * .402, .587, .010], .019, .026], [[side * .429, .587, .010], .015, .025],
    ], coat, { accent: warm, segments: 8, samples: 6 });
    sculpt.mass(hand, 'bare-paw', [side * .431, .587, .011], [.046, .019, .034], coat, { segments: 9 });
    for (let digit = 0; digit < 3; digit++) {
      sculpt.mass(hand, 'digit', [side * (.461 + digit * .005), .587, -.010 + digit * .016], [.023, .010, .010], warm, { segments: 6 });
    }
    const leg = sculpt.joint(body, 'thigh-' + name, [side * .079, .371, -.008]);
    const shin = sculpt.joint(leg, 'shin-' + name, [side * .138, .160, -.014]);
    sculpt.sweep(leg, 'haunch', [
      [[side * .074, .348, -.011], .054, .061], [[side * .101, .278, .018], .077, .085],
      [[side * .125, .174, -.013], .044, .057], [[side * .141, .149, -.024], .033, .033],
    ], coat, { segments: 10 });
    sculpt.sweep(shin, 'bent-hock', [
      [[side * .134, .164, -.019], .034, .041], [[side * .145, .090, -.006], .029, .032],
      [[side * .158, .037, .028], .039, .042],
    ], coat, { segments: 8 });
    sculpt.mass(shin, 'squirrel-foot', [side * .163, .025, .066], [.060, .039, .076], coat, { segments: 10, floor: 0 });
    for (let digit = -1; digit <= 1; digit++) {
      sculpt.mass(shin, 'pale-toe', [side * .164 + digit * .032, .021, .119 - Math.abs(digit) * .009],
        [.018, .026, .030], cream, { segments: 7, floor: 0 });
    }
    sculpt.panel(body, 'vest-lapel', [side * .079, .479, .087], [[-.043, .067], [-.033, .120], [.048, .113],
      [.046, -.047], [.019, -.098], [-.021, -.092]], .036, vest,
    { rotation: [0, side * .41, side * -.16], accent: '#8e7d53', bevel: .01 });
  }
  for (let i = 0; i < 4; i++) {
    sculpt.leaf(head, 'forelock', [i * .029 - .029, .847, -.035], [i * .015 - .038, .804 + i * .010, .139],
      .023, .025, coat, '#b6602c', [0, .026, .016], [0, 1, 0]);
  }
  sculpt.bar(body, 'close-fitting-vest-back', [0, .415, -.011], [0, .605, -.025], .103, .114, vest, 'matte', 12);
  sculpt.cord(body, 'hip-belt', ellipse(0, .374, -.003, .113, .100), .014, '#5f3b28', 'leather');
  pouch(sculpt, body, [ .106, .319, .090], .091, .26);
  kerchief(sculpt, body, .647, .111, .106, .117, '#41497b', '#36a5bd');

  const tail = sculpt.joint(body, 'tail-root', [0, .329, -.092]);
  sculpt.sweep(tail, 'upright-curled-tail', [
    [[0, .339, -.080], .044, .045], [[.006, .344, -.177], .071, .079],
    [[.041, .405, -.265], .096, .098], [[.104, .536, -.337], .114, .107],
    [[.160, .689, -.357], .132, .132], [[.192, .767, -.409], .151, .137],
    [[.220, .750, -.537], .119, .113], [[.213, .663, -.558], .077, .076],
    [[.185, .628, -.504], .023, .026],
  ], '#9b471f', { accent: '#e69553', across: [1, 0, 0], segments: 15, samples: 22 });
  if (primal) {
    const overlay = sculpt.joint(body, 'primal-vest-armor', [0, .52, 0]);
    harvestLeaves(sculpt, overlay, .623, .121, .102, .081, 1, 10);
    for (const side of sides) {
      for (const y of [.54, .455]) {
        sculpt.panel(overlay, 'bark-vest-plate', [side * .074, y, .108], [[-.047, .038], [.041, .036],
          [.052, -.023], [.021, -.038], [-.040, -.027]], .024, '#795638', { bevel: .009, rotation: [0, side * .28, side * -.16] });
        amberBrooch(sculpt, overlay, [side * .076, y + .005, .135], .015);
      }
    }
  }
  teamClothMaterial(body, 'team_trim', ['scarf-wrap']);
  teamClothMaterial(body, 'team_accent', ['scarf-bib']);
  return sculpt.complete(options, primal ? 'primal_harvest' : 'base');
}
