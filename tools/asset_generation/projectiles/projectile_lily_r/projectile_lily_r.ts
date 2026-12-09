import { Group } from 'three';
import { createCarrot } from '../../characters/shared/lilyKitGeometry';

export function createProjectileLilyRModel() {
  const barrage = new Group();
  barrage.name = 'global_carrot_barrage';
  const carrot = createCarrot({ length: 2.25, radius: 0.42, greenLength: 0.72, radiant: true });
  carrot.rotation.x = -Math.PI / 2;
  barrage.add(carrot);
  return barrage;
}
