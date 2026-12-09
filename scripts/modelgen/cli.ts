import fs from 'node:fs/promises';
import path from 'node:path';
import { validateBytes } from 'gltf-validator';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { assetDirectory, assetGroups, listAssetFolders, type AssetGroup } from '../asset_folders';
import type { ExportJob } from './browser';

const outputDirectories: Partial<Record<AssetGroup, string>> = {
  props: path.resolve('tools/map_generation/harvest_valley'),
  projectiles: path.resolve('packages/client/public/models/projectiles'),
};

const CLIENT_VFX_ACCESSORIES = new Set([
  'fx_ignatius_spell_shapes',
  'gear_lily_burrow_trap',
  'gear_lily_harvest_carrot',
]);

interface ModelExport {
  variant: string;
  file: string;
}

type ModelJob = ExportJob & { destination: string };

function isModelExport(entry: unknown): entry is ModelExport {
  return typeof entry === 'object' && entry !== null
    && 'variant' in entry && typeof entry.variant === 'string' && entry.variant.trim() !== ''
    && 'file' in entry && typeof entry.file === 'string';
}

async function readModelExports(file: string): Promise<ModelExport[]> {
  const { glbExports } = JSON.parse(await fs.readFile(file, 'utf8')) as { glbExports?: unknown };
  if (glbExports === undefined && path.basename(file) !== 'model-exports.json') return [];
  if (!Array.isArray(glbExports) || glbExports.length === 0 || !glbExports.every(isModelExport)) {
    throw new Error(`Expected a nonempty glbExports list with a variant and file in ${file}`);
  }
  return glbExports;
}

async function getModelJobs(
  groups: readonly AssetGroup[],
  assetId?: string,
  vfxOnly: boolean = false
): Promise<ModelJob[]> {
  const jobs: ModelJob[] = [];
  const destinations = new Set<string>();
  const assets = (await Promise.all(groups.map(listAssetFolders))).flat();
  for (const { id, folder, group } of assets) {
    if (assetId !== undefined && assetId !== id) continue;
    if (vfxOnly && group === 'accessories' && !CLIENT_VFX_ACCESSORIES.has(id)) continue;
    const files = (await fs.readdir(folder, { withFileTypes: true }))
      .filter((file) => file.isFile())
      .map((file) => file.name);
    const spec = `${id}.sculpt-spec.json`;
    const sidecar = 'model-exports.json';
    const exports = files.includes(spec) ? await readModelExports(path.join(folder, spec)) : [];
    if (files.includes(sidecar)) {
      if (exports.length > 0) throw new Error(`Duplicate GLB export lists in ${folder}`);
      exports.push(...await readModelExports(path.join(folder, sidecar)));
    }
    if (exports.length === 0) continue;

    // Asset folder IDs use snake_case. Their matching factory modules may use camelCase.
    const factories = files.filter((file) =>
      file.endsWith('.ts') && file.slice(0, -3).toLowerCase().replaceAll('_', '') === id.toLowerCase().replaceAll('_', ''),
    );
    if (factories.length !== 1) throw new Error(`Expected exactly one TypeScript factory matching ${id} in ${folder}`);
    const modulePath = `/${assetDirectory}/${group}/${encodeURIComponent(id)}/${encodeURIComponent(factories[0])}`;
    const output =
      group === 'accessories' && CLIENT_VFX_ACCESSORIES.has(id)
        ? path.resolve('packages/client/public/models/vfx')
        : (outputDirectories[group] ?? folder);

    for (const entry of exports) {
      const filename = path.basename(entry.file);
      const destination = path.join(output, filename);
      if (!/^[a-z0-9_]+\.glb$/.test(filename) || destinations.has(destination)) {
        throw new Error(`Invalid or duplicate GLB filename: ${filename}`);
      }
      destinations.add(destination);
      jobs.push({ modulePath, variant: entry.variant, filename, destination });
    }
  }
  if (jobs.length === 0) {
    throw new Error(`No GLB exports found in ${groups.join(', ')}${assetId ? ` for ${assetId}` : ''}`);
  }
  return jobs;
}

async function renderJobs(jobs: ExportJob[], stage: string) {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [{
      name: 'modelgen-entry',
      configureServer(vite) {
        vite.middlewares.use('/__modelgen', (_request, response) => {
          response.setHeader('Content-Type', 'text/html; charset=utf-8');
          response.end('<!doctype html><title>Zoonexus model exporter</title>');
        });
      },
    }],
  });
  try {
    await server.listen();
    const url = server.resolvedUrls?.local[0];
    if (!url) throw new Error('Could not start the model exporter');
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader'] });
    try {
      const page = await browser.newPage();
      await page.goto(new URL('/__modelgen', url).href);
      for (const [index, job] of jobs.entries()) {
        const encoded = await page.evaluate(async ({ entry, request }) => {
          const module: typeof import('./browser') = await import(entry);
          return await module.exportModel(request);
        }, { entry: '/scripts/modelgen/browser.ts', request: job });
        const binary = Buffer.from(encoded, 'base64');
        const report = await validateBytes(binary, { uri: job.filename });
        const errors = report.issues.messages.filter((issue) => issue.severity === 0);
        const triangles = report.info?.totalTriangleCount ?? 0;
        if (report.issues.numErrors || triangles === 0) {
          throw new Error(`Invalid GLB ${job.filename}: ${JSON.stringify(errors.slice(0, 4))}`);
        }
        await fs.writeFile(path.join(stage, `${index}.glb`), binary);
        console.log(`${job.filename} (${triangles.toLocaleString()} triangles)`);
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}

async function publish(jobs: ModelJob[]) {
  const temporary = path.resolve('.tmp');
  await fs.mkdir(temporary, { recursive: true });
  const stage = await fs.mkdtemp(path.join(temporary, 'modelgen-'));
  try {
    await renderJobs(jobs, stage);
    for (const [index, { destination }] of jobs.entries()) {
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.rename(path.join(stage, `${index}.glb`), destination);
    }
    const folders = new Set(jobs.map(({ destination }) => path.relative(process.cwd(), path.dirname(destination))));
    console.log(`Exported ${jobs.length} GLBs to ${[...folders].join(', ')}`);
  } finally {
    for (const [index] of jobs.entries()) await fs.rm(path.join(stage, `${index}.glb`), { force: true });
    await fs.rmdir(stage);
  }
}

async function main() {
  const [category, assetId, ...rest] = process.argv.slice(2);
  const vfxOnly = category === 'vfx';
  const groups = category === 'models'
    ? ['props', 'projectiles', 'accessories'] as const
    : vfxOnly
      ? ['projectiles', 'accessories'] as const
      : assetGroups.filter((name) => name === category);
  if (groups.length === 0 || rest.length > 0) {
    throw new Error('Use pnpm modelgen [asset-id], tsx scripts/modelgen/cli.ts vfx, or pnpm championgen [asset-id]');
  }
  await publish(await getModelJobs(groups, assetId, vfxOnly));
}

void main();
