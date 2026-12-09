import { Group } from 'three';
import { buildCostume } from './lily.costume';
import { consolidate } from './lily.geometry';
import { buildHead } from './lily.head';
import spec from './lily.sculpt-spec.json';

export async function createLilyModel({ variant = 'default', mergeForExport = false } = {}) {
  const lily = new Group();
  lily.name = 'lily';
  const includeAppendages = variant !== 'mixamo';
  await buildHead(lily, includeAppendages);
  buildCostume(lily, includeAppendages);
  if (mergeForExport) {
    for (const region of lily.children) {
      if (region instanceof Group) consolidate(region);
    }
  }
  const { standingHeight, ground, uprightEarTip } = spec.proportionGuide;
  lily.scale.setScalar(standingHeight / (ground - uprightEarTip));
  return lily;
}
