import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import zlib from 'node:zlib';
import * as esbuild from 'esbuild';
import { NtExecutable, NtExecutableResource } from 'pe-library';
import * as png2icons from 'png2icons';
import { inject } from 'postject';
import { Data, Resource } from 'resedit';

export type ServerSeaPlatform = 'win' | 'linux' | 'mac' | 'all';

interface SeaTargetSpec {
  id: string;
  platform: 'win' | 'linux' | 'mac';
  archiveName: (version: string) => string;
  archiveType: 'zip' | 'tar.gz';
  binaryPathInArchive: string;
  outputFileName: string;
  hostPlatform: NodeJS.Platform;
  hostArch: string;
  isMac: boolean;
}

const NODE_SEA_SENTINEL_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const WINDOWS_EXE_ICON_PATH = path.join('packages', 'client', 'public', 'hud', 'zoonexus.png');
const WINDOWS_LANG_EN_US = 1033;

const SERVER_SEA_TARGETS: readonly SeaTargetSpec[] = [
  {
    id: 'win-x64',
    platform: 'win',
    archiveName: (version) => `node-${version}-win-x64.zip`,
    archiveType: 'zip',
    binaryPathInArchive: 'node.exe',
    outputFileName: 'zoonexus-server-win_x64.exe',
    hostPlatform: 'win32',
    hostArch: 'x64',
    isMac: false,
  },
  {
    id: 'linux-x64',
    platform: 'linux',
    archiveName: (version) => `node-${version}-linux-x64.tar.gz`,
    archiveType: 'tar.gz',
    binaryPathInArchive: 'bin/node',
    outputFileName: 'zoonexus-server-linux_x64',
    hostPlatform: 'linux',
    hostArch: 'x64',
    isMac: false,
  },
  {
    id: 'linux-arm64',
    platform: 'linux',
    archiveName: (version) => `node-${version}-linux-arm64.tar.gz`,
    archiveType: 'tar.gz',
    binaryPathInArchive: 'bin/node',
    outputFileName: 'zoonexus-server-linux_arm64',
    hostPlatform: 'linux',
    hostArch: 'arm64',
    isMac: false,
  },
  {
    id: 'mac-arm64',
    platform: 'mac',
    archiveName: (version) => `node-${version}-darwin-arm64.tar.gz`,
    archiveType: 'tar.gz',
    binaryPathInArchive: 'bin/node',
    outputFileName: 'zoonexus-server-mac_arm64',
    hostPlatform: 'darwin',
    hostArch: 'arm64',
    isMac: true,
  },
  {
    id: 'mac-x64',
    platform: 'mac',
    archiveName: (version) => `node-${version}-darwin-x64.tar.gz`,
    archiveType: 'tar.gz',
    binaryPathInArchive: 'bin/node',
    outputFileName: 'zoonexus-server-mac_x64',
    hostPlatform: 'darwin',
    hostArch: 'x64',
    isMac: true,
  },
];

function extractBinaryFromTarGz(archiveBuffer: Buffer, suffix: string): Buffer {
  const tar = zlib.gunzipSync(archiveBuffer);
  const normalizedSuffix = `/${suffix}`;
  let offset = 0;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;

    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const fullName = prefix ? `${prefix}/${name}` : name;
    const sizeOctal = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = sizeOctal ? parseInt(sizeOctal, 8) : 0;
    const typeFlag = String.fromCharCode(header[156] ?? 0);
    const dataStart = offset + 512;

    if ((typeFlag === '0' || typeFlag === '\0') && fullName.endsWith(normalizedSuffix)) {
      return Buffer.from(tar.subarray(dataStart, dataStart + size));
    }

    offset = dataStart + Math.ceil(size / 512) * 512;
  }

  throw new Error(`Could not find "${suffix}" inside tar.gz archive.`);
}

function extractBinaryFromZip(archiveBuffer: Buffer, suffix: string): Buffer {
  const normalizedSuffix = `/${suffix}`;
  const minEocdOffset = Math.max(0, archiveBuffer.length - 65557);
  let eocdOffset = -1;

  for (let i = archiveBuffer.length - 22; i >= minEocdOffset; i--) {
    if (archiveBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory record not found.');
  }

  const totalEntries = archiveBuffer.readUInt16LE(eocdOffset + 10);
  let offset = archiveBuffer.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < totalEntries; i++) {
    if (archiveBuffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('Invalid ZIP central directory entry.');
    }
    const compressionMethod = archiveBuffer.readUInt16LE(offset + 10);
    const compressedSize = archiveBuffer.readUInt32LE(offset + 20);
    const nameLen = archiveBuffer.readUInt16LE(offset + 28);
    const extraLen = archiveBuffer.readUInt16LE(offset + 30);
    const commentLen = archiveBuffer.readUInt16LE(offset + 32);
    const localHeaderOffset = archiveBuffer.readUInt32LE(offset + 42);
    const entryName = archiveBuffer.toString('utf8', offset + 46, offset + 46 + nameLen);

    if (entryName.endsWith(normalizedSuffix)) {
      if (archiveBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
        throw new Error('Invalid ZIP local file header.');
      }
      const localNameLen = archiveBuffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = archiveBuffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressed = archiveBuffer.subarray(dataStart, dataStart + compressedSize);

      if (compressionMethod === 0) return Buffer.from(compressed);
      if (compressionMethod === 8) return zlib.inflateRawSync(compressed);
      throw new Error(`Unsupported ZIP compression method ${compressionMethod} for ${entryName}.`);
    }

    offset += 46 + nameLen + extraLen + commentLen;
  }

  throw new Error(`Could not find "${suffix}" inside ZIP archive.`);
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return await res.text();
}

async function fetchBuffer(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

function parseSha256Map(shasumsText: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of shasumsText.split(/\r?\n/)) {
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line.trim());
    if (match) {
      map.set(match[2]!, match[1]!.toLowerCase());
    }
  }
  return map;
}

async function ensureTargetNodeBinary(
  rootDir: string,
  nodeVersion: string,
  spec: SeaTargetSpec,
  shaMapCache: { value: Map<string, string> | null }
): Promise<string> {
  const cacheDir = path.join(rootDir, 'bin', 'node-sea', nodeVersion, spec.id);
  const cachedBinary = path.join(cacheDir, spec.platform === 'win' ? 'node.exe' : 'node');
  if (fs.existsSync(cachedBinary)) {
    return cachedBinary;
  }

  fs.mkdirSync(cacheDir, { recursive: true });

  if (
    process.platform === spec.hostPlatform &&
    process.arch === spec.hostArch &&
    process.version === nodeVersion
  ) {
    fs.copyFileSync(process.execPath, cachedBinary);
    return cachedBinary;
  }

  const baseUrl = `https://nodejs.org/dist/${nodeVersion}`;
  if (!shaMapCache.value) {
    console.log(`Fetching Node.js ${nodeVersion} checksums from nodejs.org...`);
    shaMapCache.value = parseSha256Map(await fetchText(`${baseUrl}/SHASUMS256.txt`));
  }

  const archiveFileName = spec.archiveName(nodeVersion);
  const expectedSha = shaMapCache.value.get(archiveFileName);
  if (!expectedSha) {
    throw new Error(`Missing SHA-256 checksum for ${archiveFileName} in SHASUMS256.txt.`);
  }

  console.log(`Downloading ${archiveFileName} for Node SEA (${spec.id})...`);
  const archiveBuf = await fetchBuffer(`${baseUrl}/${archiveFileName}`);
  const actualSha = crypto.createHash('sha256').update(archiveBuf).digest('hex').toLowerCase();
  if (actualSha !== expectedSha) {
    throw new Error(`Checksum mismatch for ${archiveFileName}: expected ${expectedSha}, got ${actualSha}`);
  }

  const binaryBuf =
    spec.archiveType === 'zip'
      ? extractBinaryFromZip(archiveBuf, spec.binaryPathInArchive)
      : extractBinaryFromTarGz(archiveBuf, spec.binaryPathInArchive);

  fs.writeFileSync(cachedBinary, binaryBuf);
  if (spec.platform !== 'win') {
    fs.chmodSync(cachedBinary, 0o755);
  }
  return cachedBinary;
}

function readServerVersion(rootDir: string): string {
  const candidates = [
    path.join(rootDir, 'package.json'),
    path.join(rootDir, 'packages', 'server', 'package.json'),
  ];
  for (const pkgPath of candidates) {
    if (!fs.existsSync(pkgPath)) continue;
    const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: string };
    if (parsed.version) return parsed.version;
  }
  throw new Error('Could not resolve version from package.json.');
}

function runCommand(command: string, args: string[], errorMessage: string): void {
  const res = spawnSync(command, args, { stdio: 'inherit' });
  if (res.status !== 0) {
    throw new Error(`${errorMessage} (exit code ${res.status ?? 'unknown'})`);
  }
}

function patchWindowsExecutableIcon(exePath: string, iconPngPath: string): void {
  if (!fs.existsSync(iconPngPath)) {
    throw new Error(`Windows executable icon not found at: ${iconPngPath}`);
  }

  const pngBuffer = fs.readFileSync(iconPngPath);
  const icoBuffer = png2icons.createICO(pngBuffer, png2icons.HERMITE, 0, true, true);
  if (!icoBuffer) {
    throw new Error(`Failed to convert PNG icon to ICO: ${iconPngPath}`);
  }

  const iconFile = Data.IconFile.from(icoBuffer);
  const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = NtExecutableResource.from(exe);
  const existingGroup = Resource.IconGroupEntry.fromEntries(res.entries)[0];

  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    existingGroup?.id ?? 1,
    existingGroup?.lang ?? WINDOWS_LANG_EN_US,
    iconFile.icons.map((icon) => icon.data)
  );

  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
}

export async function buildServerSeaExecutables(
  platformTarget: ServerSeaPlatform,
  rootDir: string = process.cwd()
): Promise<string[]> {
  const targets =
    platformTarget === 'all'
      ? SERVER_SEA_TARGETS
      : SERVER_SEA_TARGETS.filter((target) => target.platform === platformTarget);

  if (targets.length === 0) {
    throw new Error(`Unsupported server SEA platform target: ${platformTarget}`);
  }

  const stagingDir = path.join(rootDir, '.tmp', 'node-sea');
  const distDir = path.join(rootDir, 'dist');
  fs.mkdirSync(stagingDir, { recursive: true });
  fs.mkdirSync(distDir, { recursive: true });

  const bundlePath = path.join(stagingDir, 'server-sea.cjs');
  const blobPath = path.join(stagingDir, 'sea-prep.blob');
  const seaConfigPath = path.join(stagingDir, 'sea-config.json');
  const serverVersion = readServerVersion(rootDir);

  console.log('Bundling @zoonexus/server with esbuild (CJS)...');
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'packages', 'server', 'src', 'main.ts')],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    outfile: bundlePath,
    external: ['bufferutil', 'utf-8-validate'],
    define: {
      'import.meta.url': 'undefined',
      __ZOONEXUS_SERVER_VERSION__: JSON.stringify(serverVersion),
      'process.env.WS_NO_BUFFER_UTIL': '"1"',
      'process.env.WS_NO_UTF_8_VALIDATE': '"1"',
    },
  });

  fs.writeFileSync(
    seaConfigPath,
    JSON.stringify(
      {
        main: bundlePath,
        output: blobPath,
        disableExperimentalSEAWarning: true,
        useSnapshot: false,
        useCodeCache: false,
      },
      null,
      2
    )
  );

  console.log('Generating Node SEA preparation blob...');
  runCommand(
    process.execPath,
    ['--experimental-sea-config', seaConfigPath],
    'Failed to generate Node SEA blob'
  );

  const blobBuffer = fs.readFileSync(blobPath);
  const nodeVersion = process.version;
  const shaMapCache: { value: Map<string, string> | null } = { value: null };
  const builtFiles: string[] = [];
  let warnedMacCrossBuild = false;

  const iconPngPath = path.join(rootDir, WINDOWS_EXE_ICON_PATH);

  for (const spec of targets) {
    const baseBinary = await ensureTargetNodeBinary(rootDir, nodeVersion, spec, shaMapCache);
    const outPath = path.join(distDir, spec.outputFileName);
    fs.copyFileSync(baseBinary, outPath);

    if (spec.platform === 'win') {
      console.log(`Patching Windows icon in ${spec.outputFileName}...`);
      patchWindowsExecutableIcon(outPath, iconPngPath);
    }

    if (spec.isMac && process.platform === 'darwin') {
      runCommand('codesign', ['--remove-signature', outPath], `codesign --remove-signature failed for ${spec.outputFileName}`);
    }

    console.log(`Injecting SEA blob into ${spec.outputFileName}...`);
    await inject(outPath, 'NODE_SEA_BLOB', blobBuffer, {
      sentinelFuse: NODE_SEA_SENTINEL_FUSE,
      machoSegmentName: spec.isMac ? 'NODE_SEA' : undefined,
      overwrite: true,
    });

    if (spec.platform !== 'win') {
      fs.chmodSync(outPath, 0o755);
    }

    if (spec.isMac) {
      if (process.platform === 'darwin') {
        runCommand('codesign', ['--force', '--sign', '-', outPath], `codesign failed for ${spec.outputFileName}`);
      } else if (!warnedMacCrossBuild) {
        warnedMacCrossBuild = true;
        console.warn(
          `[warn] Cross-built macOS SEA binary (${spec.outputFileName}) on ${process.platform}. ` +
            `Run "codesign --force --sign - dist/${spec.outputFileName}" on macOS (or build on a macos-latest runner) before executing on Apple Silicon.`
        );
      }
    }

    builtFiles.push(spec.outputFileName);
  }

  return builtFiles;
}
