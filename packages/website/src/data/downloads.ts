export type OperatingSystem = 'win' | 'mac' | 'linux';
export type MacArchitecture = 'arm64' | 'x64';
export type DistributionKind = 'client' | 'server';

export interface DownloadEnvConfig {
  githubRepo?: string;
  clientWin?: string;
  clientMacArm64?: string;
  clientMacX64?: string;
  clientLinux?: string;
  serverWin?: string;
  serverMacArm64?: string;
  serverMacX64?: string;
  serverLinux?: string;
}

export interface DownloadTarget {
  os: OperatingSystem;
  kind: DistributionKind;
  label: string;
  filename: string;
  url: string;
}

const DEFAULT_GITHUB_REPO = 'KonstantinosPetrakis/zoonexus';

const RELEASE_FILENAMES: Record<
  DistributionKind,
  { win: string; macArm64: string; macX64: string; linux: string }
> = {
  client: {
    win: 'zoonexus-win_x64.zip',
    macArm64: 'zoonexus-mac_arm64.zip',
    macX64: 'zoonexus-mac_x64.zip',
    linux: 'zoonexus-linux_x64.tar.gz',
  },
  server: {
    win: 'zoonexus-server-win_x64.exe',
    macArm64: 'zoonexus-server-mac_arm64',
    macX64: 'zoonexus-server-mac_x64',
    linux: 'zoonexus-server-linux_x64',
  },
};

export function readDownloadEnv(): DownloadEnvConfig {
  const env = import.meta.env;
  return {
    githubRepo: env.VITE_GITHUB_REPO || DEFAULT_GITHUB_REPO,
    clientWin: env.VITE_DOWNLOAD_CLIENT_WIN || undefined,
    clientMacArm64: env.VITE_DOWNLOAD_CLIENT_MAC_ARM64 || undefined,
    clientMacX64: env.VITE_DOWNLOAD_CLIENT_MAC_X64 || undefined,
    clientLinux: env.VITE_DOWNLOAD_CLIENT_LINUX || undefined,
    serverWin: env.VITE_DOWNLOAD_SERVER_WIN || undefined,
    serverMacArm64: env.VITE_DOWNLOAD_SERVER_MAC_ARM64 || undefined,
    serverMacX64: env.VITE_DOWNLOAD_SERVER_MAC_X64 || undefined,
    serverLinux: env.VITE_DOWNLOAD_SERVER_LINUX || undefined,
  };
}

export function getGithubRepoSlug(env: DownloadEnvConfig = readDownloadEnv()): string {
  const raw = (env.githubRepo ?? DEFAULT_GITHUB_REPO).trim();
  return raw.replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '') || DEFAULT_GITHUB_REPO;
}

export function getGithubRepoUrl(env: DownloadEnvConfig = readDownloadEnv()): string {
  return `https://github.com/${getGithubRepoSlug(env)}`;
}

export function buildReleaseAssetUrl(repoSlug: string, filename: string): string {
  return `https://github.com/${repoSlug}/releases/latest/download/${filename}`;
}

export function getDownloadTargets(
  kind: DistributionKind,
  macArch: MacArchitecture,
  env: DownloadEnvConfig = readDownloadEnv()
): DownloadTarget[] {
  const repoSlug = getGithubRepoSlug(env);
  const files = RELEASE_FILENAMES[kind];
  const suffix = kind === 'client' ? 'Client' : 'Server';
  const macFile = macArch === 'arm64' ? files.macArm64 : files.macX64;

  const winOverride = kind === 'client' ? env.clientWin : env.serverWin;
  const macOverride =
    kind === 'client'
      ? macArch === 'arm64'
        ? env.clientMacArm64
        : env.clientMacX64
      : macArch === 'arm64'
        ? env.serverMacArm64
        : env.serverMacX64;
  const linuxOverride = kind === 'client' ? env.clientLinux : env.serverLinux;

  return [
    {
      os: 'win',
      kind,
      label: `Windows ${suffix}`,
      filename: files.win,
      url: winOverride || buildReleaseAssetUrl(repoSlug, files.win),
    },
    {
      os: 'mac',
      kind,
      label: `macOS ${suffix}`,
      filename: macFile,
      url: macOverride || buildReleaseAssetUrl(repoSlug, macFile),
    },
    {
      os: 'linux',
      kind,
      label: `Linux ${suffix}`,
      filename: files.linux,
      url: linuxOverride || buildReleaseAssetUrl(repoSlug, files.linux),
    },
  ];
}

/**
 * Optionally fetches the latest published GitHub Release tag name (e.g. `v0.1.0`).
 * Silently returns null if the repository is private, unreleased, or offline.
 */
export async function fetchLatestReleaseTag(
  repoSlug: string = getGithubRepoSlug(),
  signal?: AbortSignal
): Promise<string | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${repoSlug}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { tag_name?: string };
    return typeof data.tag_name === 'string' && data.tag_name.length > 0 ? data.tag_name : null;
  } catch {
    return null;
  }
}
