import { Group, MathUtils, Mesh } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

export interface ExportJob {
  modulePath: string;
  variant: string;
  filename: string;
}

type ModelFactory = (options: { variant: string; mergeForExport: boolean }) => unknown;

function isModelFactory(entry: [string, unknown]): entry is [string, ModelFactory] {
  return /^create[A-Z]\w*Model$/.test(entry[0]) && typeof entry[1] === 'function';
}

async function exportBinary(job: ExportJob): Promise<ArrayBuffer> {
  const module: Record<string, unknown> = await import(/* @vite-ignore */ job.modulePath);
  const factories = Object.entries(module).filter(isModelFactory);
  if (factories.length !== 1) throw new Error(`Expected one create…Model export in ${job.modulePath}`);
  const model = await factories[0][1]({ variant: job.variant, mergeForExport: true });
  if (!(model instanceof Group)) throw new Error(`Expected a Three.js Group from ${job.modulePath}`);
  model.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const colors = object.geometry.getAttribute('color');
    if (!colors) return;
    // Procedural highlights can exceed one, which glTF disallows for vertex colors.
    for (let vertex = 0; vertex < colors.count; vertex++) {
      for (let channel = 0; channel < colors.itemSize; channel++) {
        colors.setComponent(vertex, channel, MathUtils.clamp(colors.getComponent(vertex, channel), 0, 1));
      }
    }
  });
  model.updateMatrixWorld(true);
  const glb = await new GLTFExporter().parseAsync(model, {
    binary: true,
    animations: model.animations,
  });
  if (!(glb instanceof ArrayBuffer)) throw new Error(`Expected binary glTF for ${job.filename}`);
  return glb;
}

export async function exportModel(job: ExportJob): Promise<string> {
  const binary = await exportBinary(job);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result;
      if (typeof url !== 'string') {
        reject(new Error(`Could not transfer ${job.filename}`));
        return;
      }
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([binary], { type: 'model/gltf-binary' }));
  });
}
