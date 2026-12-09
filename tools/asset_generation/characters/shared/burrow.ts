import type { Group } from 'three';
import { buckle } from './minionDetails';
import { type Point, type Sculpt, sides } from './sculpt';

export function kettleHarness(sculpt: Sculpt, body: Group, boar: boolean): Group {
  const centerY = boar ? .608 : .623;
  const rz = boar ? .290 : .299;
  const rx = boar ? .255 : .251;
  const rise = boar ? .202 : .095;
  const iron = boar ? '#756e66' : '#7e6958';
  const armor = sculpt.joint(body, boar ? 'kettle-shell' : 'pot-lid', [0, centerY, -.112]);
  sculpt.sweep(armor, 'iron-shell', [
    [[0, centerY, -.112], rx * .99, rz], [[0, centerY + .015, -.113], rx, rz],
    [[0, centerY + rise * .58, -.127], rx * .87, rz * .88],
    [[0, centerY + rise * .93, -.134], rx * .68, rz * .68],
    [[0, centerY + rise, -.136], rx * .49, rz * .49],
  ], iron, { accent: '#8e8175', finish: 'metal', segments: 17, samples: 9 });
  const edge: Point[] = Array.from({ length: 25 }, (_, i) => {
    const a = 2 * Math.PI * i / 24;
    return [rx * Math.sin(a), centerY + .008 + Math.sin(a * 4) * .004, rz * Math.cos(a) - .112];
  });
  sculpt.cord(armor, 'rolled-scrap-edge', edge, .012, '#9b8a77', 'metal');
  sculpt.sweep(armor, 'kettle-loop-handle', [
    [[-.101, centerY + rise - .001, -.14], .024, .023], [[-.095, centerY + rise + .070, -.14], .019, .019],
    [[-.051, centerY + rise + .094, -.14], .020, .020], [[.052, centerY + rise + .094, -.14], .020, .020],
    [[.094, centerY + rise + .063, -.14], .020, .020], [[.101, centerY + rise - .001, -.14], .025, .023],
  ], '#52413a', { accent: '#716058', finish: 'metal', segments: 8, samples: 13 });
  for (const side of sides) {
    sculpt.mass(armor, 'handle-foot', [side * .102, centerY + rise - .006, -.14], [.041, .021, .047], '#8a7a6c',
      { finish: 'metal', segments: 9 });
    for (const z of [-.288, .057]) {
      sculpt.sweep(body, 'wide-leather-harness', [
        [[side * .114, centerY + .063, z - .026], .015, .031],
        [[side * .224, centerY + .008, z - .020], .011, .033],
        [[side * (boar ? .261 : .231), .523, z], .012, .033],
        [[side * (boar ? .244 : .219), .385, z + .057], .013, .034],
        [[side * .155, .291, z + .077], .016, .026],
      ], '#814d2d', { finish: 'leather', accent: '#a56741', samples: 10, segments: 8, across: [0, 0, 1] });
      const clip = sculpt.joint(body, 'harness-buckle', [side * (boar ? .255 : .226), .504, z + .016]);
      // Model the frame directly in the outer flank plane.
      const x = side * (boar ? .274 : .248);
      const cy = .508;
      const cz = z + .011;
      const frame: Point[] = [[x, cy - .037, cz - .033], [x, cy + .037, cz - .033],
        [x, cy + .037, cz + .033], [x, cy - .037, cz + .033], [x, cy - .037, cz - .033]];
      sculpt.cord(clip, 'brass-flank-frame', frame, .008, '#ae8b53', 'metal');
      sculpt.bar(clip, 'buckle-tongue', [x + side * .002, cy - .032, cz], [x + side * .002, cy + .009, cz],
        .005, .004, '#b69454', 'metal', 6);
      sculpt.mass(armor, 'rim-rivet', [side * .188, centerY + .038, z + .020], [.014, .012, .015], '#b49876',
        { finish: 'metal', segments: 7 });
    }
    sculpt.sweep(body, 'breast-strap', [
      [[side * .153, .623, .101], .012, .027], [[side * .190, .497, .216], .012, .032],
      [[side * .117, .386, .268], .010, .025], [[0, .369, .273], .011, .025],
    ], '#745035', { across: [0, 0, 1], finish: 'leather', segments: 8 });
  }
  buckle(sculpt, body, [0, .369, .288], .093, .051, '#a98554');
  for (let i = 0; i < 6; i++) {
    const x = Math.sin(i * 2.3) * .156;
    const z = -.132 + Math.cos(i * 2.3) * .142;
    sculpt.leaf(armor, 'rust-flake', [x - .031, centerY + rise * .88, z],
      [x + .022, centerY + rise * .80, z + .044], .018, .005, '#92634a', '#ae8062', [0, .006, 0], [0, 1, 0]);
  }
  return armor;
}
