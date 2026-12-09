import fs from 'node:fs';
import path from 'node:path';

const IGNORED_DIRS = new Set(['node_modules', 'dist', '.git', '.pnpm-store', 'bin', '.tmp']);

function cleanDirectory(dir: string): void {
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) {
        cleanDirectory(path.join(dir, entry.name));
      }
    } else if (entry.isFile()) {
      const fileName = entry.name;
      const fullPath = path.join(dir, fileName);
      const isMapFile = fileName.endsWith('.map');
      const isCompiledJs = fileName.endsWith('.js') && !fileName.endsWith('.config.js');
      const isLegacyMjs = fileName.endsWith('.mjs');

      if (isMapFile || isCompiledJs || isLegacyMjs) {
        fs.unlinkSync(fullPath);
        console.log(`Removed stray artifact: ${fullPath}`);
      }
    }
  }
}

console.log('Cleaning stray compiled files outside dist/ ...');
cleanDirectory(process.cwd());

console.log('Clean complete.');
