import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function ensureNeutralinoBinaries(): void {
  const binDir = path.resolve(process.cwd(), 'bin');
  const hasBinaries =
    fs.existsSync(binDir) &&
    fs.readdirSync(binDir).some((entry) => entry.startsWith('neutralino-'));
  if (hasBinaries) return;

  console.log('Neutralino binaries not found in bin/. Fetching via "neu update"...');
  const update = spawnSync('pnpm', ['exec', 'neu', 'update'], {
    stdio: 'inherit',
    shell: true,
  });
  if (update.status !== 0) {
    process.exit(update.status ?? 1);
  }
}
