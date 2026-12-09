import { Group, IcosahedronGeometry } from 'three';
import { add, part } from '../../characters/ignatius/ignatius.geometry';
import { amber, coal, heatTongue, pulse } from '../../characters/shared/ignatiusFxGeometry';

export function createProjectileIgnatiusAutoModel() {
  const ember = new Group();
  ember.name = 'forge_cinder';
  const head = add(ember, 'incandescent_cinder', new IcosahedronGeometry(0.12, 1), coal);
  head.scale.set(0.9, 0.87, 1.35);
  head.position.z = 0.07;
  const core = add(ember, 'hot_front_core', new IcosahedronGeometry(0.081, 1), amber);
  core.position.z = 0.147;
  const nose = add(ember, 'ember_glint', new IcosahedronGeometry(0.031, 1), pulse);
  nose.position.z = 0.204;
  for (let i = 0; i < 4; i++) {
    const trail = part(ember, `ember_side_${i}`);
    trail.rotation.z = i * Math.PI / 2;
    heatTongue(trail, 'trailing_heat', i % 2 ? amber : pulse, {
      points: [[0.033,0,0.118],[0.103,0,0.016],[0.079,0,-0.092],[0.009,0,-0.24]],
      radius: 0.034 - i * 0.0025,
    });
  }
  return ember;
}
