import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadServerConfig } from '../src/config';
import { loadEnv } from '../src/env';
import { isStartAtLevel18Enabled } from '../src/room/match_bootstrapper';

describe('Server Environment Loading', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function createTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zoonexus-env-test-'));
    tempDirs.push(dir);
    return dir;
  }

  it('runs with clean defaults when no .env file exists', () => {
    const emptyDir = createTempDir();
    const env: NodeJS.ProcessEnv = {};

    expect(loadEnv({ cwd: emptyDir }, env)).toBeNull();
    expect(loadServerConfig(env)).toEqual({
      port: 3000,
      host: undefined,
      roomCount: 3,
      emptyMatchShutdownMs: 60000,
      gameSpeedMultiplier: 1,
    });

    const prevLevel18 = process.env.START_AT_LEVEL_18;
    const prevStartLevel = process.env.START_LEVEL;
    const prevStartLevel18 = process.env.START_LEVEL_18;
    delete process.env.START_AT_LEVEL_18;
    delete process.env.START_LEVEL;
    delete process.env.START_LEVEL_18;
    try {
      expect(isStartAtLevel18Enabled()).toBe(false);
    } finally {
      if (prevLevel18 !== undefined) process.env.START_AT_LEVEL_18 = prevLevel18;
      if (prevStartLevel !== undefined) process.env.START_LEVEL = prevStartLevel;
      if (prevStartLevel18 !== undefined) process.env.START_LEVEL_18 = prevStartLevel18;
    }
  });

  it('discovers .env in cwd or parent directories without overwriting existing vars', () => {
    const rootDir = createTempDir();
    const nestedDir = path.join(rootDir, 'nested');
    fs.mkdirSync(nestedDir);
    fs.writeFileSync(
      path.join(rootDir, '.env'),
      ['GAME_SPEED_MULTIPLIER=2.5', 'START_AT_LEVEL_18=true', 'PORT=4100'].join('\n'),
      'utf-8'
    );

    const env: NodeJS.ProcessEnv = { PORT: '3500' };
    const loadedPath = loadEnv({ cwd: nestedDir }, env);

    expect(loadedPath).toBe(path.join(rootDir, '.env'));
    expect(env.PORT).toBe('3500');
    expect(env.GAME_SPEED_MULTIPLIER).toBe('2.5');
    expect(env.START_AT_LEVEL_18).toBe('true');
    expect(loadServerConfig(env).gameSpeedMultiplier).toBe(2.5);
  });
});
