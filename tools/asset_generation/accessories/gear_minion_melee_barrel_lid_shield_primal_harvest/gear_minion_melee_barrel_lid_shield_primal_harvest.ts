import { barrelLid } from '../shared/barrelLid';
import spec from './gear_minion_melee_barrel_lid_shield_primal_harvest.sculpt-spec.json';

export function createPrimalHarvestBarrelLidShieldModel() {
  return barrelLid(true, spec.silhouette.dimensionsMeters[0]);
}

