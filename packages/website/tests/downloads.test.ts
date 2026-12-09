import { describe, expect, it } from 'vitest';
import {
  buildReleaseAssetUrl,
  getDownloadTargets,
  getGithubRepoSlug,
  getGithubRepoUrl,
} from '../src/data/downloads';

describe('Website download links', () => {
  it('defaults to KonstantinosPetrakis/zoonexus release URLs', () => {
    expect(getGithubRepoSlug({})).toBe('KonstantinosPetrakis/zoonexus');
    expect(getGithubRepoUrl({})).toBe('https://github.com/KonstantinosPetrakis/zoonexus');
    expect(
      buildReleaseAssetUrl('KonstantinosPetrakis/zoonexus', 'zoonexus-win_x64.zip')
    ).toBe(
      'https://github.com/KonstantinosPetrakis/zoonexus/releases/latest/download/zoonexus-win_x64.zip'
    );
  });

  it('normalizes full GitHub URLs passed in VITE_GITHUB_REPO', () => {
    expect(getGithubRepoSlug({ githubRepo: 'https://github.com/owner/repo/' })).toBe('owner/repo');
  });

  it('builds client and server targets with macOS arm64/x64 switching and env overrides', () => {
    const clientArm = getDownloadTargets('client', 'arm64', { githubRepo: 'org/zn' });
    expect(clientArm.map((t) => t.filename)).toEqual([
      'zoonexus-win_x64.zip',
      'zoonexus-mac_arm64.zip',
      'zoonexus-linux_x64.tar.gz',
    ]);
    expect(clientArm[1]?.url).toBe(
      'https://github.com/org/zn/releases/latest/download/zoonexus-mac_arm64.zip'
    );

    const serverIntel = getDownloadTargets('server', 'x64', {
      githubRepo: 'org/zn',
      serverMacX64: 'https://cdn.example.com/custom-mac-server',
    });
    expect(serverIntel.map((t) => t.filename)).toEqual([
      'zoonexus-server-win_x64.exe',
      'zoonexus-server-mac_x64',
      'zoonexus-server-linux_x64',
    ]);
    expect(serverIntel[1]?.url).toBe('https://cdn.example.com/custom-mac-server');
  });
});
