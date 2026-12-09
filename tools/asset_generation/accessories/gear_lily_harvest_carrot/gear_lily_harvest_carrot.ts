import { createCarrot } from '../../characters/shared/lilyKitGeometry';

export function createGearLilyHarvestCarrotModel() {
  const carrot = createCarrot({ length: 0.85, radius: 0.19, greenLength: 0.36, radiant: true });
  carrot.name = 'lily_harvest_carrot';
  return carrot;
}
