import fs from 'node:fs';
import path from 'node:path';

const SEMVER_REGEX = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

const VERSION_FILES = [
  'package.json',
  'packages/shared/package.json',
  'packages/content/package.json',
  'packages/server/package.json',
  'packages/client/package.json',
  'packages/website/package.json',
  'neutralino.config.json',
] as const;

type BumpKind = 'patch' | 'minor' | 'major';

function isBumpKind(value: string): value is BumpKind {
  return value === 'patch' || value === 'minor' || value === 'major';
}

function readManifestVersion(rootDir: string, relPath: string): string {
  const fullPath = path.join(rootDir, relPath);
  const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as { version?: unknown };
  if (typeof parsed.version !== 'string' || parsed.version.length === 0) {
    throw new Error(`Missing or invalid "version" field in ${relPath}`);
  }
  return parsed.version;
}

function resolveNextVersion(current: string, target: string): string {
  const normalized = target.replace(/^v/i, '');
  if (isBumpKind(normalized)) {
    const match = SEMVER_REGEX.exec(current);
    if (!match) {
      throw new Error(`Current version "${current}" is not valid SemVer.`);
    }
    const major = Number(match[1]);
    const minor = Number(match[2]);
    const patch = Number(match[3]);
    if (normalized === 'major') return `${major + 1}.0.0`;
    if (normalized === 'minor') return `${major}.${minor + 1}.0`;
    return `${major}.${minor}.${patch + 1}`;
  }

  if (!SEMVER_REGEX.test(normalized)) {
    throw new Error(
      `Invalid version "${target}". Pass "patch", "minor", "major", or a valid SemVer string (e.g. 0.2.0 or 0.2.0-beta.1).`
    );
  }
  return normalized;
}

function writeManifestVersion(rootDir: string, relPath: string, nextVersion: string): void {
  const fullPath = path.join(rootDir, relPath);
  const original = fs.readFileSync(fullPath, 'utf-8');
  const updated = original.replace(/^(\s*"version"\s*:\s*")([^"]+)(")/m, `$1${nextVersion}$3`);
  if (updated === original && readManifestVersion(rootDir, relPath) !== nextVersion) {
    throw new Error(`Could not locate top-level "version" field to update in ${relPath}`);
  }
  const parsed = JSON.parse(updated) as { version?: unknown };
  if (parsed.version !== nextVersion) {
    throw new Error(`Verification failed after updating version in ${relPath}`);
  }
  fs.writeFileSync(fullPath, updated, 'utf-8');
}

function checkVersions(rootDir: string): void {
  const expected = readManifestVersion(rootDir, 'package.json');
  if (!SEMVER_REGEX.test(expected)) {
    throw new Error(`Root package.json version "${expected}" is not valid SemVer.`);
  }

  const mismatches: string[] = [];
  for (const relPath of VERSION_FILES) {
    const actual = readManifestVersion(rootDir, relPath);
    if (actual !== expected) {
      mismatches.push(`  - ${relPath}: ${actual} (expected ${expected})`);
    }
  }

  if (mismatches.length > 0) {
    console.error(`Version mismatch across workspace manifests (root package.json is ${expected}):`);
    for (const line of mismatches) {
      console.error(line);
    }
    console.error(`\nRun "pnpm version:bump ${expected}" to synchronize all manifests.`);
    process.exit(1);
  }

  console.log(`All ${VERSION_FILES.length} version manifests are in sync at v${expected}.`);
}

function printUsage(): void {
  console.log(
    [
      'Usage:',
      '  pnpm version:bump <patch|minor|major|x.y.z[-prerelease]>',
      '  pnpm version:check',
    ].join('\n')
  );
}

function run(): void {
  const rootDir = process.cwd();
  const [arg, ...rest] = process.argv.slice(2);

  if (!arg || arg === '-h' || arg === '--help' || rest.length > 0) {
    printUsage();
    process.exit(arg === '-h' || arg === '--help' ? 0 : 1);
  }

  if (arg === '--check') {
    checkVersions(rootDir);
    return;
  }

  const current = readManifestVersion(rootDir, 'package.json');
  const next = resolveNextVersion(current, arg);

  for (const relPath of VERSION_FILES) {
    writeManifestVersion(rootDir, relPath, next);
  }

  console.log(`Bumped ${VERSION_FILES.length} manifests: ${current} -> ${next}`);
  for (const relPath of VERSION_FILES) {
    console.log(`  - ${relPath}`);
  }
}

try {
  run();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
