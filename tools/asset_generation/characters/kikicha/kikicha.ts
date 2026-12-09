import { bakeKikichaAtlas } from './kikicha.bake';
import { assembleKikicha, createKikichaSurfaces } from './kikicha.geometry';
import spec from './kikicha.sculpt-spec.json';

export async function createKikichaModel({ mergeForExport = false }: { mergeForExport?: boolean } = {}) {
  const surfaces = createKikichaSurfaces();
  try {
    const atlas = await bakeKikichaAtlas(
      surfaces,
      (view) => new URL(spec.referenceCamera.views[view].file, import.meta.url).href,
    );
    return assembleKikicha(surfaces, atlas, mergeForExport);
  } finally {
    for (const surface of surfaces) surface.geometry.dispose();
  }
}
