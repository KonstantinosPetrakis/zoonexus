import { Group } from 'three';
import { flightModel, lathe, mesh, node, paint, sweep, type FactoryOptions } from '../../shared/harvestGeometry';
import spec from './projectile_briar_crow_corn_seed.sculpt-spec.json';

export function createBriarCrowSeedModel(options: FactoryOptions = {}) {
  const root = new Group();
  root.name = spec.targetId;
  const kernel = paint('golden_corn', '#eaae3f', .53);
  const bark = paint('dark_purple_briar', '#4e3158');
  const thorn = paint('plum_thorn', '#76445d', .59);
  mesh(root, 'kernel', lathe([
    [0, -.36], [.127, -.32], [.209, -.20], [.206, -.048], [.154, .168], [.072, .389], [0, .525],
  ], 9, 'z'), kernel);
  const casing = node(root, 'briar_casing');
  mesh(casing, 'casing_cup', lathe([
    [0, -.465], [.101, -.442], [.200, -.364], [.235, -.235], [.219, -.102], [.207, -.060],
    [.185, -.062], [.137, -.287], [0, -.395],
  ], 10, 'z'), bark);
  const thorns = node(root, 'thorns');
  for (const [i, side] of [-1, 1].entries()) {
    const wrap = node(casing, 'strut_' + i);
    wrap.rotation.z = i * Math.PI + .42;
    mesh(wrap, 'swept_briar_fold_' + i, sweep([
      [.128, .017, -.366], [.174, .102, -.272], [.227, .012, -.146], [.192, -.077, .026],
      [.132, -.115, .179], [.101, -.1, .207],
    ], [.010, .047, .036, .008], 6, 12), bark);

    const base = node(thorns, 'thorn_' + i);
    base.rotation.z = i * Math.PI + .42;
    mesh(base, 'swept_tip_' + i, sweep([
      [.204, .012, -.177], [.257, .019, -.22], [.316, .026, -.295], [.357, side * .014, -.387],
    ], [.062, .049, .027, .002], 6, 8), thorn);
  }
  const [width, height, length] = spec.silhouette.dimensionsMeters;
  return flightModel(root, [width, height, length], options.mergeForExport);
}

