import { makeKikichaProjectile } from '../shared/kikichaGeometry';
import spec from './projectile_kikicha_auto.sculpt-spec.json';

export function createProjectileKikichaAutoModel() {
  return makeKikichaProjectile(spec);
}
