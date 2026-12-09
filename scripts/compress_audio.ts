import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

const DEFAULT_AUDIO_DIR = 'packages/client/public/audio';

const AUDIO_EXTENSIONS = new Set([
  '.wav',
  '.wave',
  '.flac',
  '.aiff',
  '.aif',
  '.aifc',
  '.ogg',
  '.oga',
  '.opus',
  '.m4a',
  '.mp4',
  '.aac',
  '.wma',
  '.alac',
  '.ape',
  '.wv',
  '.caf',
  '.au',
  '.snd',
  '.mp2',
  '.mka',
  '.ac3',
  '.dts',
  '.amr',
  '.3gp',
  '.webm',
]);

const HELP = `Usage: pnpm compress:audio [options]

Recursively converts audio files under packages/client/public/audio to MP3 via ffmpeg.

Options:
  --dir <path>      Target directory (default: ${DEFAULT_AUDIO_DIR})
  --quality <0-9>   LAME VBR quality 0 (best) to 9 (smallest) (default: 2)
  --bitrate <rate>  Use fixed/ABR bitrate instead of VBR (e.g. 192k, 160k)
  --reencode-mp3    Also re-encode existing .mp3 files
  --keep            Keep original source files after converting
  --force           Overwrite existing .mp3 files when converting non-MP3 sources
  --dry-run         List files that would be converted without modifying anything
  -h, --help        Show this help`;

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        reject(new Error('ffmpeg was not found on PATH. Install ffmpeg and retry.'));
        return;
      }
      reject(error);
    });
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`ffmpeg exited with code ${code ?? 'unknown'}: ${stderr.trim()}`));
    });
  });
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function collectFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

function buildEncodeArgs(quality: number, bitrate: string | undefined): string[] {
  if (bitrate) return ['-b:a', bitrate];
  return ['-q:a', String(quality)];
}

async function compressFile(
  sourcePath: string,
  targetPath: string,
  encodeArgs: string[],
  keepOriginal: boolean,
): Promise<{ before: number; after: number }> {
  const before = (await fs.stat(sourcePath)).size;
  const tempPath = `${targetPath}.${randomUUID()}.tmp.mp3`;
  try {
    await runFfmpeg([
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      sourcePath,
      '-vn',
      '-map_metadata',
      '0',
      '-c:a',
      'libmp3lame',
      ...encodeArgs,
      tempPath,
    ]);
    const after = (await fs.stat(tempPath)).size;
    if (after === 0) {
      throw new Error(`ffmpeg produced an empty file for ${sourcePath}`);
    }
    await fs.rename(tempPath, targetPath);
    if (!keepOriginal && sourcePath !== targetPath) {
      await fs.unlink(sourcePath);
    }
    return { before, after };
  } finally {
    await fs.rm(tempPath, { force: true });
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string', default: DEFAULT_AUDIO_DIR },
      quality: { type: 'string', default: '2' },
      bitrate: { type: 'string' },
      'reencode-mp3': { type: 'boolean', default: false },
      keep: { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help) {
    console.log(HELP);
    return;
  }

  const quality = Number(values.quality);
  if (!Number.isInteger(quality) || quality < 0 || quality > 9) {
    throw new Error('--quality must be an integer between 0 and 9.');
  }
  if (values.bitrate && !/^\d+(?:\.\d+)?[kKmM]?$/.test(values.bitrate)) {
    throw new Error('--bitrate must look like 192k, 128k, or 320000.');
  }

  const rootDir = path.resolve(values.dir);
  if (!(await exists(rootDir))) {
    throw new Error(`Audio directory not found: ${rootDir}`);
  }

  if (!values['dry-run']) {
    await runFfmpeg(['-version']);
  }

  const encodeArgs = buildEncodeArgs(quality, values.bitrate);
  const allFiles = await collectFiles(rootDir);

  let converted = 0;
  let skippedMp3 = 0;
  let skippedConflicts = 0;
  let totalBefore = 0;
  let totalAfter = 0;

  for (const sourcePath of allFiles) {
    const ext = path.extname(sourcePath).toLowerCase();
    const relSource = path.relative(rootDir, sourcePath);

    if (ext === '.mp3' && !values['reencode-mp3']) {
      skippedMp3++;
      continue;
    }
    if (ext !== '.mp3' && !AUDIO_EXTENSIONS.has(ext)) {
      continue;
    }

    const targetPath = ext === '.mp3'
      ? sourcePath
      : path.join(path.dirname(sourcePath), `${path.basename(sourcePath, path.extname(sourcePath))}.mp3`);
    const relTarget = path.relative(rootDir, targetPath);

    if (ext !== '.mp3' && !values.force && await exists(targetPath)) {
      console.warn(`Skipped ${relSource} (${relTarget} already exists; pass --force to overwrite)`);
      skippedConflicts++;
      continue;
    }

    if (values['dry-run']) {
      console.log(`[dry-run] ${relSource} -> ${relTarget}`);
      converted++;
      continue;
    }

    const { before, after } = await compressFile(sourcePath, targetPath, encodeArgs, values.keep);
    const deltaPct = before > 0 ? (((after - before) / before) * 100).toFixed(1) : '0.0';
    console.log(`${relSource} -> ${relTarget} (${formatBytes(before)} -> ${formatBytes(after)}, ${deltaPct}%)`);
    converted++;
    totalBefore += before;
    totalAfter += after;
  }

  if (values['dry-run']) {
    console.log(`Dry run complete: ${converted} file(s) would be converted (${skippedMp3} .mp3 skipped, ${skippedConflicts} conflict(s)).`);
    return;
  }

  const saved = totalBefore - totalAfter;
  const savedLabel = totalBefore > 0 ? ` (${formatBytes(totalBefore)} -> ${formatBytes(totalAfter)}, saved ${formatBytes(saved)})` : '';
  console.log(`Compressed ${converted} audio file(s)${savedLabel}; skipped ${skippedMp3} existing .mp3 file(s), ${skippedConflicts} conflict(s).`);
}

void (async () => {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
})();
