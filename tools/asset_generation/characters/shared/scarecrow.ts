import type { Group } from 'three';
import { buckle, kerchief } from './minionDetails';
import { type DraftOptions, ellipse, type Point, Sculpt, sideName, sides } from './sculpt';

const wood = '#674529';
const straw = '#c9923c';
const sack = '#bd965b';
const binding = '#b29a70';
const rust = '#954f37';

function strawTuft(sculpt: Sculpt, parent: Group, center: Point, length: number, direction: number): void {
  const [x, y, z] = center;
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3;
    const ry = Math.sin(angle) * length;
    const rz = Math.cos(angle) * length * .68;
    sculpt.leaf(parent, 'split-straw', [x, y + ry * .38, z + rz * .52],
      [x + direction * length * (.42 + i % 3 * .13), y + ry, z + rz],
      length * .13, length * .074, straw, '#e9bd67', [0, ry * .08, rz * .15], [1, 0, 0]);
  }
}

function patch(sculpt: Sculpt, parent: Group, point: Point, size: number, angle: number, color: string): void {
  const [x, y, z] = point;
  sculpt.panel(parent, 'sewn-patch', point, [[-size, -size * .7], [size * .93, -size * .8],
    [size, size * .78], [-size * .77, size]], .004, color, { bevel: .0015, rotation: [0, 0, angle] });
  for (const side of sides) {
    for (let i = -1; i <= 1; i++) {
      const offsetX = side * size * .82 - angle * i * size * .45;
      const offsetY = i * size * .50 + angle * side * size * .82;
      sculpt.bar(parent, 'patch-stitch', [x + offsetX - size * .13, y + offsetY - size * .12, z + .004],
        [x + offsetX + size * .13, y + offsetY + size * .12, z + .004], .0018, .0018, '#6c4d30', 'matte', 5);
    }
  }
}

export function scarecrow(captain: boolean, options: DraftOptions) {
  const sculpt = new Sculpt(captain ? 'monster_big_golem' : 'monster_small_golem');
  const body = sculpt.joint(sculpt.root, 'body', [0, .408, 0]);
  const head = sculpt.joint(body, 'burlap-head', [0, .728, .008]);
  const hat = sculpt.joint(head, 'straw-hat', [0, .835, .002]);
  const chestWidth = captain ? .167 : .108;
  const faceRadius = captain ? .112 : .124;
  const shoulderX = captain ? .175 : .114;
  const shoulderY = captain ? .680 : .610;
  const waistY = captain ? .474 : .435;
  const jawY = captain ? .733 : .703;
  sculpt.sweep(body, 'burlap-torso', [
    [[0, waistY - .029, 0], chestWidth * .72, .081], [[0, waistY + .051, .005], chestWidth * .71, .097],
    [[0, shoulderY - .026, .004], chestWidth, .101], [[0, shoulderY + .036, .003], .062, .064],
  ], sack, { accent: '#d8af69', segments: 13 });
  sculpt.mass(head, 'burlap-sack', [0, jawY + .047, .014], [faceRadius, captain ? .088 : .105, .093], sack,
    { accent: '#d7ae70', segments: 16 });
  sculpt.mass(head, 'stuffed-neck', [0, jawY - .042, .006], [.054, .064, .055], '#91683d');
  const seam: Point[] = Array.from({ length: 11 }, (_, i) => {
    const a = -1.0 + i * .204;
    return [0, jawY + .046 + .094 * Math.sin(a), .013 - .094 * Math.cos(a)];
  });
  sculpt.cord(head, 'back-sack-seam', seam, .0024, '#845f39');
  for (let i = 1; i < seam.length - 1; i++) {
    const [, y, z] = seam[i];
    sculpt.bar(head, 'sack-stitch', [-.010, y - .004, z - .001], [.011, y + .003, z - .003], .0017, .0017, '#765030', 'matte', 5);
  }
  for (const side of sides) {
    const x = side * (captain ? .044 : .062);
    if (captain) {
      sculpt.panel(head, 'stitched-angry-eye', [x, .794, .102], [[-.030, .014], [.027, .014], [.016, -.016], [-.014, -.013]],
        .012, '#492e22', { rotation: [0, side * .32, side * .34], bevel: .006 });
      sculpt.mass(head, 'amber-eye', [x, .789, .114], [.017, .010, .007], '#e5b54f', { rotation: [0, side * .32, side * .32], segments: 9 });
    } else {
      sculpt.mass(head, 'button-eye', [x, .770, .098], [.032, .033, .017], '#4d3628', { rotation: [0, side * .32, 0], finish: 'leather' });
      for (const diagonal of sides) {
        sculpt.bar(head, 'button-cross-stitch', [x - .010, .772 - diagonal * .010, .114],
          [x + .011, .772 + diagonal * .010, .115], .0031, .0031, '#c79d64', 'matte', 5);
      }
    }
  }
  const grin: Point[] = Array.from({ length: 11 }, (_, i) => {
    const u = (i - 5) / 5;
    return [u * (captain ? .067 : .074), jawY + .001 + .022 * u * u, .101 - .018 * u * u];
  });
  sculpt.cord(head, 'stitched-grin', grin, .0039, '#4d3024');
  for (const [i, [x, y, z]] of grin.entries()) {
    sculpt.bar(head, 'grin-cross-stitch', [x - .004, y - .010, z + .002], [x + .004, y + .011 + (i % 2) * .004, z + .003],
      .0024, .0024, '#4d3024', 'matte', 5);
  }

  const brimY = captain ? .847 : .823;
  const brimX = captain ? .215 : .151;
  sculpt.sweep(hat, 'distorted-straw-brim', [
    [[0, brimY - .024, .004], brimX * .75, .112], [[0, brimY - .009, -.006], brimX, .145],
    [[0, brimY + .009, -.013], brimX * .97, .145], [[0, brimY + .024, -.012], .092, .082],
  ], captain ? '#a76e36' : '#b78a3c', { accent: '#d4a858', samples: 4, segments: 19 });
  for (let i = 0; i < 19; i++) {
    const angle = i * 2 * Math.PI / 19;
    const x = Math.sin(angle) * brimX;
    const z = Math.cos(angle) * .147;
    const tilt = .021 * Math.sin(angle * 2 + .9) - .007 * (i % 3);
    sculpt.leaf(hat, 'frayed-straw-brim', [x * .47, brimY + .012, z * .44],
      [x * (1.01 + i % 4 * .042), brimY - .024 + tilt, z * 1.05],
      .025, .007, i % 2 ? '#b6833b' : '#c59443', '#dfb455', [0, .009, 0], [0, 1, 0]);
  }
  sculpt.sweep(hat, 'crooked-hat-crown', [
    [[0, brimY + .009, -.018], .102, .092], [[.012, brimY + .052, -.020], .095, .081],
    [[.023, brimY + .101, -.037], .064, .067], [[.069, brimY + .132, -.055], .040, .044],
    [[.113, brimY + .089, -.069], .023, .024], [[.158, brimY + .075, -.076], .012, .014],
    [[.175, brimY + .055, -.085], .002, .004],
  ], captain ? '#a46937' : '#ab7f34', { accent: '#d9a952', segments: 11, samples: 13 });
  const hatBand = ellipse(.007, brimY + .040, -.019, .096, .086, 19);
  if (captain) {
    sculpt.sweep(hat, 'hat-band', hatBand.map((p) => [p, .009, .021]), '#5b3426', { across: [0, 1, 0], finish: 'leather' });
    buckle(sculpt, hat, [-.023, brimY + .043, .078], .060, .050, '#aa8263');
    strawTuft(sculpt, hat, [-.092, brimY + .029, .026], .071, -1);
  } else {
    sculpt.cord(hat, 'straw-hat-rope', hatBand, .013, '#a58048');
    patch(sculpt, head, [-.091, .737, .058], .023, -.25, '#8b492e');
  }

  const hipOffset = captain ? .086 : .062;
  for (const side of sides) {
    const name = sideName(side);
    const thigh = sculpt.joint(body, 'thigh-' + name, [side * hipOffset, waistY - .026, 0]);
    const kneeY = captain ? .238 : .195;
    const knee = sculpt.joint(thigh, 'knee-' + name, [side * (hipOffset + .021), kneeY, -.007]);
    const foot = sculpt.joint(knee, 'foot-' + name, [side * (hipOffset + .033), .064, .014]);
    sculpt.mass(thigh, 'wooden-thigh', [side * hipOffset, waistY - .130, -.010],
      [captain ? .072 : .044, captain ? .099 : .103, captain ? .078 : .051], wood, { segments: 10 });
    sculpt.mass(knee, 'wooden-knee-knuckle', [side * (hipOffset + .018), kneeY, -.006], [.045, .044, .051], '#795234', { segments: 9 });
    sculpt.bar(knee, 'wooden-shin', [side * (hipOffset + .032), .055, .017], [side * (hipOffset + .018), kneeY, -.005],
      .034, .039, '#745032', 'matte', 9);
    for (let wrap = 0; wrap < (captain ? 5 : 3); wrap++) {
      const y = captain ? .087 + wrap * .024 : .150 + wrap * .018;
      sculpt.ring(knee, 'linen-shin-wrap', [side * (hipOffset + .030 - wrap * .003), y, .003], .035,
        .014, wrap % 2 ? binding : '#cfb689', [Math.PI / 2, side * .19, 0], 'matte');
    }
    strawTuft(sculpt, knee, [side * (hipOffset + .030), captain ? .191 : .095, .004], .051, side);
    sculpt.panel(foot, 'splayed-boot', [side * (hipOffset + .040), .035, .038],
      [[-.060, -.035], [.060, -.035], [.052, .024], [.030, .044], [-.041, .041]], .102,
      captain ? '#855937' : '#ad916a', { bevel: .006, rotation: [0, side * .09, 0] });
    const arm = sculpt.joint(body, 'upper-arm-' + name, [side * shoulderX, shoulderY, .005]);
    const elbowX = captain ? .329 : .274;
    const elbow = sculpt.joint(arm, 'forearm-' + name, [side * elbowX, shoulderY, .005]);
    const handX = captain ? .461 : .434;
    const hand = sculpt.joint(elbow, 'wooden-hand-' + name, [side * handX, shoulderY, .005]);
    const sleeve = captain ? rust : sack;
    sculpt.bar(arm, 'rolled-cloth-sleeve', [side * (shoulderX - .038), shoulderY, .005],
      [side * (shoulderX + .079), shoulderY, .005], captain ? .083 : .059, captain ? .062 : .048, sleeve, 'matte', 11);
    sculpt.bar(arm, 'raised-sleeve-cuff', [side * (shoulderX + .052), shoulderY, .005],
      [side * (shoulderX + .092), shoulderY, .005], .060, .058, captain ? '#a96a45' : '#c09b65', 'matte', 11);
    sculpt.bar(elbow, 'exposed-dowel', [side * (shoulderX + .074), shoulderY, .005], [side * handX, shoulderY, .005], .033, .026, wood);
    sculpt.mass(elbow, 'dowel-knuckle', [side * elbowX, shoulderY, .008], [.047, .039, .040], '#765033');
    for (let wrap = 0; wrap < 3; wrap++) {
      sculpt.ring(elbow, 'linen-wrist-wrap', [side * (handX - .032 - wrap * .017), shoulderY, .005], .031,
        .012, wrap % 2 ? binding : '#c6ac80', [0, Math.PI / 2, .12 * side], 'matte');
    }
    strawTuft(sculpt, elbow, [side * (handX - .020), shoulderY, .005], .062, side);
    sculpt.mass(hand, 'carved-palm', [side * (handX + .030), shoulderY, .008], [.053, .029, .039], wood, { segments: 10 });
    for (let digit = 0; digit < 3; digit++) {
      sculpt.mass(hand, 'carved-finger', [side * (handX + .069 + digit * .006), shoulderY - .001, -.009 + digit * .019],
        [.034, .012, .012], '#855b35', { segments: 7 });
    }
    sculpt.panel(body, 'coat-skirt', [side * (captain ? .080 : .056), waistY - .087, .076],
      [[-.050, .088], [.056, .086], [.067, -.073], [.030, -.089], [.015, -.072], [-.020, -.090], [-.063, -.056]],
      .027, rust, { rotation: [0, side * .31, side * -.12], accent: '#a56241' });
    sculpt.panel(body, 'split-coat-back', [side * (captain ? .075 : .052), waistY - .083, -.073],
      [[-.061, .087], [.058, .085], [.075, -.082], [.033, -.089], [-.006, -.070], [-.040, -.086]], .024,
      '#82442e', { rotation: [0, Math.PI + side * .26, side * .13] });
    patch(sculpt, body, [side * .103, waistY - .090 + side * .019, .099], .026, side * .25, '#b27d45');
    if (captain) {
      sculpt.panel(body, 'broad-coat-lapel', [side * .116, waistY + .118, .089], [[-.050, .092], [.069, .076],
        [.037, -.102], [-.046, -.098], [-.069, .022]], .032, rust, { rotation: [0, side * .41, side * .14], accent: '#b46947' });
      sculpt.mass(arm, 'leather-pauldron', [side * .179, shoulderY + .043, .008], [.078, .054, .079], '#88604a', { finish: 'leather' });
      for (const y of [waistY + .046, waistY + .106, waistY + .169]) {
        sculpt.mass(body, 'coat-rivet', [side * .098, y, .115], [.012, .012, .006], '#a88154', { finish: 'metal', segments: 7 });
      }
    } else {
      sculpt.bar(body, 'overall-strap', [side * .056, waistY + .081, .099], [side * .073, shoulderY + .030, .087], .015, .014, rust);
      sculpt.mass(body, 'strap-button', [side * .063, waistY + .115, .116], [.016, .017, .010], '#624431', { segments: 8 });
    }
  }
  if (captain) {
    kerchief(sculpt, body, .725, .118, .100, .109, '#86452d', '#a75d3e');
    sculpt.panel(body, 'coat-back', [0, .586, -.094], [[-.122, -.107], [.122, -.105], [.172, .075],
      [.089, .109], [-.088, .110], [-.169, .068]], .032, '#874831', { rotation: [0, Math.PI, 0], bevel: .009 });
    for (const y of [.552, .596, .640]) {
      for (const mirror of sides) {
        sculpt.bar(body, 'crossed-lacing', [-.028, y + mirror * .015, .104], [.028, y - mirror * .015, .105],
          .006, .006, '#663e28', 'matte', 5);
      }
    }
    for (const side of sides) {
      sculpt.leaf(body, 'rear-scarf-tail', [side * .042, .722, -.097], [side * .075, .520 + side * .033, -.126],
        .046, .011, '#8c4830', '#a55b3c', [side * .015, 0, -.016]);
    }
  } else {
    sculpt.panel(body, 'faded-bib', [0, waistY + .090, .102], [[-.086, .051], [.087, .052], [.075, -.065],
      [-.063, -.067]], .017, rust, { bevel: .011 });
    sculpt.panel(body, 'back-bib', [0, waistY + .095, -.081], [[-.079, -.075], [.079, -.075],
      [.067, .077], [.049, .107], [-.047, .107], [-.069, .075]], .034, rust, { rotation: [0, Math.PI, 0], bevel: .010 });
    patch(sculpt, body, [.028, waistY + .070, .114], .029, -.13, '#a6915b');
  }
  const rope = sculpt.joint(body, 'twisted-rope-belt', [0, waistY, 0]);
  const radius = captain ? .134 : .095;
  for (let strand = 0; strand < 3; strand++) {
    const path: Point[] = Array.from({ length: 61 }, (_, i) => {
      const a = 2 * Math.PI * i / 60;
      const coil = a * 17 + strand * Math.PI * 2 / 3;
      return [(radius + .009 * Math.cos(coil)) * Math.sin(a), waistY + .010 * Math.sin(coil),
        (.104 + .009 * Math.cos(coil)) * Math.cos(a)];
    });
    sculpt.cord(rope, 'rope-strand', path, .010, strand === 1 ? '#b79862' : '#cbaa72', 'matte', 5);
  }
  sculpt.mass(rope, 'large-belt-knot', [.042, waistY - .008, .119], [.029, .027, .028], '#c6a36b');
  for (const side of sides) {
    sculpt.cord(rope, 'belt-knot-tail', [[.039, waistY - .016, .122], [.046 + side * .015, waistY - .066, .133],
      [.056 + side * .032, waistY - .119 - side * .017, .128]], .012, '#b99660');
  }
  return sculpt.complete(options);
}
