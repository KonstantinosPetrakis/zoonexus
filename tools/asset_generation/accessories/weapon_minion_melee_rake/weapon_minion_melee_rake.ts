import { Group } from 'three';
import { lathe, mesh, node, paint, sweep } from '../../shared/harvestGeometry';
import { wrappedGrip } from '../shared/gearDetails';

export function createPorcupineRakeModel() {
  const root = new Group();
  root.name = 'weapon_minion_melee_rake';
  const ash = paint('ash_wood', '#aa6c36');
  const iron = paint('forged_iron', '#555a65', 0.62, .48);
  const cloth = paint('team_trim', '#40386c');
  const thread = paint('team_accent', '#57b8c9');
  mesh(root, 'shaft', lathe([
    [0, -.10], [.019, -.10], [.025, -.085], [.024, .029], [.022, .14], [.027, .17], [0, .17],
  ], 10), ash);
  const grip = wrappedGrip(root, 0, .139, .030, cloth);
  node(root, 'grip_anchor');
  for (let stitch = 0; stitch < 4; stitch++) {
    const y = -.051 + stitch * .032;
    for (const sign of [-1, 1]) {
      mesh(grip, 'cyan_stitch_' + stitch + '_' + sign, sweep(
        [[-.010, y - sign * .009, .030], [0, y, .034], [.010, y + sign * .009, .030]],
        [.0032, .0032], 5, 3,
      ), thread);
    }
  }
  mesh(root, 'ferrule', lathe([
    [0, -.016], [.032, -.016], [.037, -.010], [.034, .012], [.031, .018], [0, .018],
  ], 10), iron, [0, .153, 0]);
  const head = node(root, 'rake_head');
  mesh(head, 'forged_crossbar', sweep([[-.071, .205, 0], [-.047, .181, 0], [0, .168, 0], [.047, .181, 0], [.071, .205, 0]],
    [.018, .022, .018], 8, 12), iron);
  for (const side of [-1, 0, 1]) {
    mesh(head, 'curved_tine_' + side, sweep([
      [side * .063, side ? .199 : .174, 0],
      [side * .073, .252, .004],
      [side * .076, .308, .024],
      [side * .076, .330, .052],
    ], [.0185, .017, .014, .010], 7, 11), iron);
  }
  return root;
}

