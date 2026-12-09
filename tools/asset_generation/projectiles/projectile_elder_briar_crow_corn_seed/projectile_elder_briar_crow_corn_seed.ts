import { Group } from 'three';
import { flightModel, lathe, mesh, node, paint, sweep, type FactoryOptions } from '../../shared/harvestGeometry';
import spec from './projectile_elder_briar_crow_corn_seed.sculpt-spec.json';

export function createElderBriarCrowSeedModel(options: FactoryOptions = {}) {
  const root = new Group();
  root.name = spec.targetId;
  const amber = paint('dark_amber_corn', '#c27726', .48);
  const bark = paint('plum_briar_cage', '#62314c');
  const thorn = paint('red_plum_thorn', '#873d57', .58);
  const gold = paint('gold_keratin_tip', '#e6a743', .45);

  mesh(root, 'kernel', lathe([
    [0, -.348], [.199, -.319], [.301, -.197], [.316, -.056], [.257, .115], [.180, .241], [.080, .374], [0, .456],
  ], 9, 'z', .15), amber);
  mesh(root, 'exposed_point', lathe([
    [0, .322], [.115, .323], [.077, .386], [.044, .443], [0, .499],
  ], 9, 'z', .15), gold);
  const cage = node(root, 'briar_cage');
  const thorns = node(root, 'thorns');
  mesh(cage, 'rear_collar', lathe([
    [.142, -.387], [.227, -.351], [.316, -.259], [.306, -.219], [.263, -.226], [.139, -.369], [.142, -.387],
  ], 12, 'z', .15), bark);
  for (let i = 0; i < 3; i++) {
    const turn = Math.PI / 2 + i * Math.PI * 2 / 3;
    const strut = node(cage, 'cage_strut_' + i);
    strut.rotation.z = turn;
    mesh(strut, 'plum_strut_' + i, sweep([
      [.207, -.08, -.354], [.289, -.053, -.268], [.328, .001, -.15],
      [.304, .087, -.007], [.206, .106, .109], [.121, .125, .225], [.09, .037, .351],
    ], [.031, .064, .057, .009], 7, 14), bark);

    const tip = node(thorns, 'thorn_' + i);
    tip.rotation.z = turn;
    const aft = i === 0 ? -.44 : -.406;
    mesh(tip, 'swept_tip_' + i, sweep([
      [.309, .023, -.151], [.370, .006, -.196], [.419, -.02, -.285], [.441, -.07, aft],
    ], [.083, .071, .045, .002], 7, 10), thorn);
  }
  const [width, height, length] = spec.silhouette.dimensionsMeters;
  return flightModel(root, [width, height, length], options.mergeForExport);
}

