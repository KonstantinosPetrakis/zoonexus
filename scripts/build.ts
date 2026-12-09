import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  ArchiveFileInput,
  PreparedZipEntry,
  prepareZipEntry,
  writeTarGzArchive,
  writeZipArchive,
  zipDirectory,
} from './shared/archives';
import { ensureNeutralinoBinaries } from './shared/neutralino';
import { buildServerSeaExecutables, ServerSeaPlatform } from './shared/node_sea';

type PlatformTarget = 'win' | 'linux' | 'mac' | 'all';

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function normalizePlatform(raw: string): PlatformTarget {
  const lower = raw.toLowerCase();
  if (lower === 'windows' || lower === 'win') return 'win';
  if (lower === 'darwin' || lower === 'mac') return 'mac';
  if (lower === 'linux') return 'linux';
  return 'all';
}

interface ParsedBuildCli {
  buildWeb: boolean;
  buildApp: boolean;
  appTarget: PlatformTarget;
  buildServer: boolean;
  serverTarget: ServerSeaPlatform;
  neuBuildArgs: string[];
}

function parseBuildArgs(rawArgs: readonly string[]): ParsedBuildCli {
  let buildWeb = false;
  let buildApp = false;
  let appTarget: PlatformTarget = 'all';
  let buildServer = false;
  let serverTarget: ServerSeaPlatform = 'all';
  const neuBuildArgs: string[] = [];

  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (!arg) continue;

    if (arg === '--all' || arg === 'all') {
      buildWeb = true;
      buildApp = true;
      appTarget = 'all';
      buildServer = true;
      serverTarget = 'all';
    } else if (arg === '--client') {
      buildWeb = true;
      buildApp = true;
      appTarget = 'all';
    } else if (arg === '--web') {
      buildWeb = true;
    } else if (arg === '--app') {
      buildApp = true;
      const nextArg = rawArgs[i + 1];
      if (nextArg && !nextArg.startsWith('-')) {
        appTarget = normalizePlatform(nextArg);
        i++;
      }
    } else if (arg.startsWith('--app=')) {
      buildApp = true;
      appTarget = normalizePlatform(arg.slice(6));
    } else if (arg === '--server') {
      buildServer = true;
      const nextArg = rawArgs[i + 1];
      if (nextArg && !nextArg.startsWith('-')) {
        serverTarget = normalizePlatform(nextArg);
        i++;
      }
    } else if (arg.startsWith('--server=')) {
      buildServer = true;
      serverTarget = normalizePlatform(arg.slice(9));
    } else if (['win', 'windows', 'linux', 'mac', 'darwin'].includes(arg.toLowerCase())) {
      buildApp = true;
      appTarget = normalizePlatform(arg);
    } else {
      neuBuildArgs.push(arg);
    }
  }

  if (!buildWeb && !buildApp && !buildServer) {
    buildWeb = true;
  }

  return { buildWeb, buildApp, appTarget, buildServer, serverTarget, neuBuildArgs };
}

async function packageDesktopReleaseArchives(
  movedFiles: readonly string[],
  rootDistDir: string
): Promise<string[]> {
  if (!movedFiles.includes('resources.neu')) {
    return [];
  }

  const resourcesPath = path.join(rootDistDir, 'resources.neu');
  const winDlls = movedFiles.filter((file) => file.endsWith('.dll'));
  const zipTargets = movedFiles.filter((file) => {
    const isWin = file.includes('-win_') && file.endsWith('.exe');
    const isMac = file.includes('-mac_') && !file.endsWith('.zip') && !file.endsWith('.app');
    return (isWin || isMac) && fs.statSync(path.join(rootDistDir, file)).isFile();
  });
  const tarTargets = movedFiles.filter(
    (file) =>
      file.includes('-linux_') &&
      !file.endsWith('.tar.gz') &&
      fs.statSync(path.join(rootDistDir, file)).isFile()
  );

  if (zipTargets.length === 0 && tarTargets.length === 0) {
    return [];
  }

  const tempDir = path.resolve(process.cwd(), '.tmp', 'release-archives');
  const createdArchives: string[] = [];

  try {
    if (zipTargets.length > 0) {
      console.log('Compressing resources.neu for desktop ZIP archives...');
      const preparedResources = await prepareZipEntry(
        { sourcePath: resourcesPath, archiveName: 'resources.neu', unixMode: 0o644 },
        tempDir
      );
      const preparedDlls: PreparedZipEntry[] = [];
      for (const dll of winDlls) {
        preparedDlls.push(
          await prepareZipEntry(
            { sourcePath: path.join(rootDistDir, dll), archiveName: dll, unixMode: 0o644 },
            tempDir
          )
        );
      }

      for (const binaryFile of zipTargets) {
        const isWin = binaryFile.endsWith('.exe');
        const archiveName = isWin ? `${binaryFile.slice(0, -4)}.zip` : `${binaryFile}.zip`;
        const preparedBinary = await prepareZipEntry(
          {
            sourcePath: path.join(rootDistDir, binaryFile),
            archiveName: binaryFile,
            unixMode: 0o755,
          },
          tempDir
        );
        const entries = isWin
          ? [preparedBinary, preparedResources, ...preparedDlls]
          : [preparedBinary, preparedResources];

        console.log(`Packaging ${archiveName}...`);
        await writeZipArchive(path.join(rootDistDir, archiveName), entries);
        createdArchives.push(archiveName);
      }
    }

    for (const binaryFile of tarTargets) {
      const archiveName = `${binaryFile}.tar.gz`;
      const entries: ArchiveFileInput[] = [
        {
          sourcePath: path.join(rootDistDir, binaryFile),
          archiveName: binaryFile,
          unixMode: 0o755,
        },
        {
          sourcePath: resourcesPath,
          archiveName: 'resources.neu',
          unixMode: 0o644,
        },
      ];

      console.log(`Packaging ${archiveName}...`);
      await writeTarGzArchive(path.join(rootDistDir, archiveName), entries);
      createdArchives.push(archiveName);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  return createdArchives;
}

async function packageDesktopApps(
  appTarget: PlatformTarget,
  neuBuildArgs: string[],
  rootDistDir: string
): Promise<string[]> {
  console.log(`--- Desktop App Packaging (target: ${appTarget}) ---`);
  ensureNeutralinoBinaries();

  const neuBuild = spawnSync('pnpm', ['exec', 'neu', 'build', ...neuBuildArgs], {
    stdio: 'inherit',
    shell: true,
  });
  if (neuBuild.status !== 0) {
    process.exit(neuBuild.status ?? 1);
  }

  const neuSubDir = path.resolve(rootDistDir, 'zoonexus');
  const filterFn = (file: string): boolean => {
    if (file.endsWith('.neu')) return true;
    if (appTarget === 'win') {
      return file.includes('-win_') || file.endsWith('.dll') || file.endsWith('.exe');
    }
    if (appTarget === 'linux') {
      return file.includes('-linux_');
    }
    if (appTarget === 'mac') {
      return file.includes('-mac_') || file.endsWith('.app');
    }
    return true;
  };

  const movedFiles: string[] = [];
  if (fs.existsSync(neuSubDir)) {
    const files = fs.readdirSync(neuSubDir);
    for (const file of files.filter(filterFn)) {
      const src = path.join(neuSubDir, file);
      const dest = path.join(rootDistDir, file);
      fs.copyFileSync(src, dest);
      movedFiles.push(file);
    }
    fs.rmSync(neuSubDir, { recursive: true, force: true });
  }

  const archiveFiles = await packageDesktopReleaseArchives(movedFiles, rootDistDir);
  for (const rawFile of movedFiles) {
    fs.rmSync(path.join(rootDistDir, rawFile), { recursive: true, force: true });
  }
  return archiveFiles;
}

async function packageWebZip(rootDistDir: string): Promise<string | null> {
  const webDir = path.join(rootDistDir, 'web');
  if (!fs.existsSync(webDir)) {
    return null;
  }

  const archiveName = 'zoonexus-web.zip';
  console.log(`Packaging ${archiveName}...`);
  await zipDirectory(webDir, path.join(rootDistDir, archiveName));
  fs.rmSync(webDir, { recursive: true, force: true });
  return archiveName;
}

async function run(): Promise<void> {
  const parsed = parseBuildArgs(process.argv.slice(2));
  const rootDistDir = path.resolve(process.cwd(), 'dist');

  console.log('--- Step 1: Typecheck (tsc -b) ---');
  const tsc = spawnSync('npx', ['tsc', '-b'], { stdio: 'inherit', shell: true });
  if (tsc.status !== 0) {
    process.exit(tsc.status ?? 1);
  }

  const createdFiles: string[] = [];

  if (parsed.buildApp) {
    createdFiles.push(
      ...(await packageDesktopApps(parsed.appTarget, [...parsed.neuBuildArgs], rootDistDir))
    );
  } else if (parsed.buildWeb) {
    console.log('--- Client Web Bundle (Vite) ---');
    const clientBuild = spawnSync('pnpm', ['--filter', '@zoonexus/client', 'build'], {
      stdio: 'inherit',
      shell: true,
    });
    if (clientBuild.status !== 0) {
      process.exit(clientBuild.status ?? 1);
    }
  }

  if (parsed.buildWeb || parsed.buildApp) {
    const webZip = await packageWebZip(rootDistDir);
    if (webZip) {
      createdFiles.unshift(webZip);
    }
  }

  if (parsed.buildServer) {
    console.log(`--- Server Node SEA Packaging (target: ${parsed.serverTarget}) ---`);
    createdFiles.push(...(await buildServerSeaExecutables(parsed.serverTarget)));
  }

  console.log(`\nArtifacts created in: ${rootDistDir}`);

  for (const file of createdFiles) {
    const filePath = path.join(rootDistDir, file);
    if (fs.existsSync(filePath)) {
      const stat = fs.statSync(filePath);
      console.log(`  - ${file.padEnd(30)} (${formatSize(stat.size)})`);
    }
  }

  console.log('\nBuild completed successfully.');
}

void run().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
