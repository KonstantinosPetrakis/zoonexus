import { Group } from 'three';
import { buildArmor, buildClothing } from './ignatius.armor';
import { buildBody } from './ignatius.body';
import { assetScale, batch } from './ignatius.geometry';
import { buildPelt } from './ignatius.pelt';

export async function createIgnatiusModel({ variant = 'default', mergeForExport = false } = {}) {
  const ignatius = new Group();
  ignatius.name = `ignatius_${variant}`;
  if (variant !== 'wearables') {
    await buildBody(ignatius);
    buildClothing(ignatius);
  }
  if (variant !== 'mixamo') {
    buildPelt(ignatius);
    buildArmor(ignatius);
  }
  if (mergeForExport) batch(ignatius);
  ignatius.scale.setScalar(assetScale);
  return ignatius;
}
