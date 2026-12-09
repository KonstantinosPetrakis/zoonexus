import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { assetDirectory, assetGroups, listAssetFolders } from './asset_folders';

const assetRoot = path.resolve(assetDirectory);

interface ReferenceSpec {
  sourceImage?: string;
  preSpecAssessment?: { sourceImage?: string };
  referenceGeneration?: { alignedMaterialReference?: string; proportionAlignedImage?: string };
  referenceCamera?: { views?: Record<string, { file: string }> };
  assetVerification?: { reviewReference?: string };
}

interface ReferenceFile {
  png: string;
  jpg: string;
  spec: string;
  reference: string;
  replacement: string;
}

async function readIfPresent(file: string): Promise<Buffer | undefined> {
  try {
    return await fs.readFile(file);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }
}

async function findReferences(): Promise<ReferenceFile[]> {
  const assets = (await Promise.all(assetGroups.map(listAssetFolders))).flat();
  const references: ReferenceFile[] = [];
  for (const { id, folder } of assets) {
    const spec = path.join(folder, `${id}.sculpt-spec.json`);
    const contents = await readIfPresent(spec);
    if (contents === undefined) continue;

    const data = JSON.parse(contents.toString('utf8')) as ReferenceSpec;
    const candidates = new Set([
      data.sourceImage,
      data.preSpecAssessment?.sourceImage,
      data.referenceGeneration?.alignedMaterialReference,
      data.referenceGeneration?.proportionAlignedImage,
      data.assetVerification?.reviewReference,
      ...Object.values(data.referenceCamera?.views ?? {}).map((view) => view.file),
    ]);
    for (const reference of candidates) {
      if (!reference || !reference.startsWith('./') || !/\.png$/i.test(reference)) continue;
      const png = path.resolve(folder, reference);
      if (path.dirname(png) !== folder || /(?:^|[_-])mask(?:[_.-]|$)/i.test(path.basename(png))) continue;
      const jpg = png.replace(/\.png$/i, '.jpg');
      references.push({ png, jpg, spec, reference, replacement: reference.replace(/\.png$/i, '.jpg') });
    }
  }
  return references;
}

async function prepareImages(references: ReferenceFile[]) {
  const images = new Map<string, { jpg: string; buffer: Buffer }>();
  for (const { png, jpg } of references) {
    if (images.has(png)) continue;
    const source = sharp(png);
    const { format, width, height, channels, space, hasAlpha } = await source.metadata();
    if (format !== 'png' || hasAlpha || channels !== 3 || space !== 'srgb') continue;

    const buffer = await source.jpeg({ quality: 70 }).toBuffer();
    const result = await sharp(buffer).metadata();
    if (result.format !== 'jpeg' || result.width !== width || result.height !== height) {
      throw new Error(`JPEG dimensions differ from ${png}`);
    }
    const existing = await readIfPresent(jpg);
    if (existing && !existing.equals(buffer)) throw new Error(`JPEG already exists at ${jpg}`);
    images.set(png, { jpg, buffer });
  }
  return images;
}

async function replaceSpec(spec: string, contents: string): Promise<void> {
  const temporary = `${spec}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, contents, { flag: 'wx' });
    await fs.rename(temporary, spec);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function main() {
  const references = await findReferences();
  const images = await prepareImages(references);
  const specs = new Map<string, string>();
  for (const { png, spec, reference, replacement } of references) {
    if (!images.has(png)) continue;
    const contents = specs.get(spec) ?? await fs.readFile(spec, 'utf8');
    const updated = contents.replaceAll(JSON.stringify(reference), JSON.stringify(replacement));
    specs.set(spec, updated);
  }
  for (const [png, { jpg, buffer }] of images) {
    try {
      await fs.writeFile(jpg, buffer, { flag: 'wx' });
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
      if (!(await fs.readFile(jpg)).equals(buffer)) throw error;
    }
    console.log(`${path.relative(assetRoot, png)} → ${path.relative(assetRoot, jpg)}`);
  }
  for (const [spec, contents] of specs) await replaceSpec(spec, contents);
  for (const png of images.keys()) await fs.unlink(png);
  console.log(`Replaced ${images.size} model reference PNGs.`);
}

void main();
