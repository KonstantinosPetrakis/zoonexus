import { makeKikichaProjectile } from '../shared/kikichaGeometry';
import spec from './projectile_kikicha_q.sculpt-spec.json';

export function createProjectileKikichaQModel() {
  return makeKikichaProjectile(spec);
}
