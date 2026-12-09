import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyCliEnvOverrides,
  formatServerCliHelp,
  parseServerCliArgs,
} from '../src/cli';
import { loadServerConfig } from '../src/config';
import { loadEnv } from '../src/env';

describe('Server CLI & Env Precedence', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function createTempEnvFile(contents: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zoonexus-cli-test-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, 'custom.env');
    fs.writeFileSync(filePath, contents, 'utf-8');
    return filePath;
  }

  it('parses all supported flags and short aliases', () => {
    const parsed = parseServerCliArgs([
      '-p',
      '4500',
      '--host',
      '127.0.0.1',
      '-r',
      '6',
      '-t',
      '45',
      '-s',
      '2.5',
      '--practice',
      '--wave-clash',
      '--level-18',
      '-e',
      './staging.env',
    ]);

    expect(parsed).toEqual({
      help: false,
      version: false,
      matchWorker: false,
      port: 4500,
      host: '127.0.0.1',
      roomCount: 6,
      emptyMatchTimeoutSeconds: 45,
      gameSpeedMultiplier: 2.5,
      practiceMode: true,
      practiceWaveClash: true,
      startAtLevel18: true,
      envFilePath: './staging.env',
    });
  });

  it('supports --help, --version, --match-worker, and --room-count', () => {
    expect(parseServerCliArgs(['--help']).help).toBe(true);
    expect(parseServerCliArgs(['-v']).version).toBe(true);
    expect(parseServerCliArgs(['--match-worker']).matchWorker).toBe(true);
    expect(parseServerCliArgs(['--room-count', '4']).roomCount).toBe(4);
    expect(formatServerCliHelp()).toContain('--port');
  });

  it('applies CLI > process.env > .env precedence including negative flags', () => {
    const envPath = createTempEnvFile(
      [
        'PORT=3100',
        'ROOM_COUNT=2',
        'PRACTICE_MODE=true',
        'START_LEVEL=18',
        'GAME_SPEED_MULTIPLIER=1.5',
      ].join('\n')
    );

    const env: NodeJS.ProcessEnv = {
      PORT: '3200', // Existing process.env beats .env
    };

    const parsed = parseServerCliArgs([
      '--env-file',
      envPath,
      '--port',
      '4200',
      '--no-practice',
      '--no-level-18',
      '--host',
      '0.0.0.0',
    ]);

    loadEnv({ envFilePath: parsed.envFilePath }, env);
    expect(env.PORT).toBe('3200'); // process.env preserved over .env
    expect(env.ROOM_COUNT).toBe('2'); // loaded from .env

    applyCliEnvOverrides(parsed, env);
    const config = loadServerConfig(env);

    expect(config.port).toBe(4200); // CLI beats process.env and .env
    expect(config.host).toBe('0.0.0.0');
    expect(config.roomCount).toBe(2);
    expect(config.gameSpeedMultiplier).toBe(1.5);
    expect(env.PRACTICE_MODE).toBe('false');
    expect(env.START_AT_LEVEL_18).toBe('false');
    expect(env.START_LEVEL).toBeUndefined();
  });

  it('skips .env loading when ZOONEXUS_SKIP_ENV_FILE is 1', () => {
    const envPath = createTempEnvFile('PORT=3999\n');
    const env: NodeJS.ProcessEnv = { ZOONEXUS_SKIP_ENV_FILE: '1' };
    expect(loadEnv({ envFilePath: envPath }, env)).toBeNull();
    expect(env.PORT).toBeUndefined();
  });

  it('throws on missing explicit --env-file and invalid CLI flags', () => {
    expect(() => loadEnv({ envFilePath: '/nonexistent/missing.env' }, {})).toThrow(
      'Env file not found'
    );
    expect(() => parseServerCliArgs(['--port', '70000'])).toThrow('Invalid --port');
    expect(() => parseServerCliArgs(['--rooms', '0'])).toThrow('Invalid --rooms');
    expect(() => parseServerCliArgs(['--speed', '0.05'])).toThrow('Invalid --speed');
    expect(() => parseServerCliArgs(['--unknown-flag'])).toThrow();
    expect(() => parseServerCliArgs(['unexpected-positional'])).toThrow('Unexpected argument');
  });
});
