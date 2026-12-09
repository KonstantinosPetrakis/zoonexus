import { Group, SphereGeometry } from 'three';
import { lathe, mesh, node, paint, sweep, type FactoryOptions } from '../../shared/harvestGeometry';
import { wrappedGrip } from '../shared/gearDetails';

export function createBanditPitchforkModel(options: FactoryOptions = {}) {
  const root = new Group();
  root.name = 'weapon_scarecrow_bandit_pitchfork';
  const small = options.variant === 'small';
  const hilt = small ? -.40 : -.55;
  const ferruleHeight = small ? .21 : .32;
  const support = small ? .032 : .12;
  const ash = paint('weathered_ash', '#8c6945');
  const rust = paint('patinated_iron', '#706458', .82, .25);
  const copper = paint('iron_oxide', '#926348', .63, .30);
  const cloth = paint('russet_cloth', '#904d36');

  mesh(root, 'shaft', lathe([
    [0, hilt], [.025, hilt], [.030, hilt + .022], [.027, -.10], [.030, support],
    [.028, ferruleHeight + .028], [0, ferruleHeight + .028],
  ], 10), ash);
  wrappedGrip(root, 0, .12, .032, cloth);
  const rear = wrappedGrip(root, hilt + .115, .121, .034, cloth);
  rear.name = 'rear_binding';
  node(root, 'grip_anchor');
  node(root, 'support_grip_anchor', [0, support, 0]);
  mesh(root, 'ferrule', lathe([
    [0, -.055], [.039, -.055], [.037, -.042], [.031, -.014],
    [.036, .034], [.052, .055], [0, .055],
  ], 10), rust, [0, ferruleHeight, 0]);
  for (let index = 0; index < 2; index++) {
    mesh(root, 'ferrule_rivet_' + index, new SphereGeometry(.009, 7, 4), copper, [0, ferruleHeight - .021 + .040 * index, .032]);
  }

  const head = node(root, 'pitchfork_head', [0, ferruleHeight + .049, 0]);
  for (const side of [-1, 1]) {
    mesh(head, 'tine_' + side, sweep([
      [0, 0, 0], [side * .073, .022, 0], [side * .097, .083, .004],
      [side * .094, .162, .013], [side * .077, .254, .035],
    ], [.033, .028, .024, .017, .005], 7, 14), rust);
  }
  return root;
}

