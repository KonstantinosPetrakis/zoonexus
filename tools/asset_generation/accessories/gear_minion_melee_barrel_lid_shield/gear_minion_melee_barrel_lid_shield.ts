import { barrelLid } from '../shared/barrelLid';
import spec from './gear_minion_melee_barrel_lid_shield.sculpt-spec.json';

export function createBarrelLidShieldModel() {
  return barrelLid(false, spec.silhouette.dimensionsMeters[0]);
}

