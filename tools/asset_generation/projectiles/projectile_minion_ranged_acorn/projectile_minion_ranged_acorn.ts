import { Group, IcosahedronGeometry } from 'three';
import { flightModel, hoop, lathe, mesh, node, paint, sweep, type FactoryOptions } from '../../shared/harvestGeometry';
import spec from './projectile_minion_ranged_acorn.sculpt-spec.json';

export function createAcornProjectileModel(options: FactoryOptions = {}) {
  const root = new Group();
  root.name = spec.targetId;
  const nut = paint('chestnut_shell', '#ac622a', .56);
  const cap = paint('brown_acorn_cap', '#67402a');
  const markings = paint('acorn_dark_relief', '#935b31');
  const tint = paint('team_tint', '#f1dfae', .62, 0, .10);
  mesh(root, 'nut', lathe([
    [0, -.23], [.25, -.19], [.339, -.03], [.312, .17], [.213, .34], [.07, .472], [0, .498],
  ], 14, 'z'), nut);
  const capGroup = node(root, 'cap');
  mesh(capGroup, 'cap_cup', lathe([
    [0, -.42], [.17, -.402], [.28, -.352], [.35, -.268], [.366, -.147], [.341, -.056], [0, -.057],
  ], 13, 'z'), cap);
  const scales = new IcosahedronGeometry(1, 0);
  for (const [ring, [r, z, count]] of [[.269, -.342, 8], [.335, -.249, 10], [.348, -.147, 12]].entries()) {
    for (let index = 0; index < count; index++) {
      const a = (index + ring * .4) * Math.PI * 2 / count;
      const detail = mesh(capGroup, 'cap_scale_' + ring + '_' + index, scales, index % 4 ? cap : markings,
        [r * Math.cos(a), r * Math.sin(a), z]);
      detail.scale.set(.040, .089, .076);
      detail.rotation.z = a;
    }
  }
  mesh(capGroup, 'rear_stem', lathe([[0, -.517], [.064, -.515], [.057, -.451], [.055, -.399], [0, -.399]], 8, 'z'), markings);
  mesh(root, 'rune_band', hoop(.350, .126, .024, 14, 'z'), tint, [0, 0, .012]);
  const relief = node(root, 'rune_relief');
  for (let i = 0; i < 5; i++) {
    const glyph = node(relief, 'rune_' + i);
    glyph.rotation.z = i * Math.PI * 2 / 5;
    mesh(glyph, 'stamped_rhombus_' + i, sweep([
      [0, .351, -.032], [.035, .349, .010], [0, .351, .049], [-.035, .349, .010], [0, .351, -.032],
    ], [.0065, .0065], 4, 7), markings);
  }
  const [width, height, length] = spec.silhouette.dimensionsMeters;
  return flightModel(root, [width, height, length], options.mergeForExport);
}

