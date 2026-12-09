import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

declare const __ZOONEXUS_SERVER_VERSION__: string | undefined;

export interface ParsedServerCliArgs {
  help: boolean;
  version: boolean;
  matchWorker: boolean;
  envFilePath?: string;
  port?: number;
  host?: string;
  roomCount?: number;
  emptyMatchTimeoutSeconds?: number;
  gameSpeedMultiplier?: number;
  practiceMode?: boolean;
  practiceWaveClash?: boolean;
  startAtLevel18?: boolean;
}

function parsePortFlag(raw: string): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid --port value "${raw}". Expected an integer between 1 and 65535.`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 1 || value > 65535) {
    throw new Error(`Invalid --port value "${raw}". Expected an integer between 1 and 65535.`);
  }
  return value;
}

function parsePositiveIntFlag(raw: string, flagName: string): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid ${flagName} value "${raw}". Expected a positive integer.`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Invalid ${flagName} value "${raw}". Expected a positive integer.`);
  }
  return value;
}

function parsePositiveNumberFlag(raw: string, flagName: string, min = Number.MIN_VALUE): number {
  const value = Number(raw.trim());
  if (!Number.isFinite(value) || value < min || value <= 0) {
    throw new Error(
      min > Number.MIN_VALUE
        ? `Invalid ${flagName} value "${raw}". Expected a number >= ${min}.`
        : `Invalid ${flagName} value "${raw}". Expected a positive number.`
    );
  }
  return value;
}

function parseNonEmptyStringFlag(raw: string, flagName: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(`Invalid ${flagName} value. Expected a non-empty string.`);
  }
  return trimmed;
}

function readDevPackageVersion(): string {
  if (process.env.npm_package_version) {
    return process.env.npm_package_version;
  }
  const pkgPath = path.resolve(__dirname, '../package.json');
  if (fs.existsSync(pkgPath)) {
    const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: string };
    if (parsed.version) return parsed.version;
  }
  return '0.0.0-dev';
}

export function getServerVersion(): string {
  return typeof __ZOONEXUS_SERVER_VERSION__ === 'string'
    ? __ZOONEXUS_SERVER_VERSION__
    : readDevPackageVersion();
}

export function formatServerCliHelp(): string {
  return `Zoonexus Authoritative Game Server (v${getServerVersion()})

Usage:
  zoonexus-server [options]

Options:
  -p, --port <number>           HTTP & WebSocket listen port (env: PORT, default: 3000)
      --host <address>          Bind hostname or IP address (env: HOST, default: all interfaces)
  -r, --rooms <number>          Number of match rooms (env: ROOM_COUNT, default: 3)
      --room-count <number>     Alias for --rooms
  -t, --empty-timeout <seconds> Empty match shutdown timeout in seconds (env: EMPTY_MATCH_TIMEOUT_SECONDS, default: 60)
  -s, --speed <multiplier>      Simulation tick speed multiplier >= 0.1 (env: GAME_SPEED_MULTIPLIER, default: 1)
      --practice / --no-practice
                                Enable or disable practice mode (env: PRACTICE_MODE, default: false)
      --wave-clash / --no-wave-clash
                                Enable or disable practice wave clash (env: PRACTICE_WAVE_CLASH, default: false)
      --level-18 / --no-level-18
                                Start champions at Level 18 (env: START_AT_LEVEL_18, default: false)
  -e, --env-file <path>         Path to a custom .env file loaded before CLI overrides
  -v, --version                 Print server version and exit
  -h, --help                    Print this help message and exit

Precedence (highest to lowest):
  CLI flags > process environment variables > .env file > built-in defaults`;
}

export function parseServerCliArgs(argv: readonly string[]): ParsedServerCliArgs {
  const normalizedArgv = argv[0] === '--' ? argv.slice(1) : [...argv];
  const { values, positionals } = parseArgs({
    args: normalizedArgv,
    strict: true,
    allowNegative: true,
    allowPositionals: true,
    options: {
      port: { type: 'string', short: 'p' },
      host: { type: 'string' },
      rooms: { type: 'string', short: 'r' },
      'room-count': { type: 'string' },
      'empty-timeout': { type: 'string', short: 't' },
      speed: { type: 'string', short: 's' },
      practice: { type: 'boolean' },
      'wave-clash': { type: 'boolean' },
      'level-18': { type: 'boolean' },
      'env-file': { type: 'string', short: 'e' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      'match-worker': { type: 'boolean' },
    },
  });

  if (positionals.length > 0) {
    throw new Error(`Unexpected argument "${positionals[0]}". Run with --help to see supported options.`);
  }

  const rawRooms = values.rooms ?? values['room-count'];

  return {
    help: Boolean(values.help),
    version: Boolean(values.version),
    matchWorker: Boolean(values['match-worker']),
    envFilePath:
      values['env-file'] !== undefined
        ? parseNonEmptyStringFlag(values['env-file'], '--env-file')
        : undefined,
    port: values.port !== undefined ? parsePortFlag(values.port) : undefined,
    host: values.host !== undefined ? parseNonEmptyStringFlag(values.host, '--host') : undefined,
    roomCount:
      rawRooms !== undefined ? parsePositiveIntFlag(rawRooms, '--rooms') : undefined,
    emptyMatchTimeoutSeconds:
      values['empty-timeout'] !== undefined
        ? parsePositiveNumberFlag(values['empty-timeout'], '--empty-timeout')
        : undefined,
    gameSpeedMultiplier:
      values.speed !== undefined ? parsePositiveNumberFlag(values.speed, '--speed', 0.1) : undefined,
    practiceMode: values.practice,
    practiceWaveClash: values['wave-clash'],
    startAtLevel18: values['level-18'],
  };
}

export function applyCliEnvOverrides(
  parsed: ParsedServerCliArgs,
  env: NodeJS.ProcessEnv = process.env
): void {
  if (parsed.port !== undefined) {
    env.PORT = String(parsed.port);
  }
  if (parsed.host !== undefined) {
    env.HOST = parsed.host;
  }
  if (parsed.roomCount !== undefined) {
    env.ROOM_COUNT = String(parsed.roomCount);
  }
  if (parsed.emptyMatchTimeoutSeconds !== undefined) {
    env.EMPTY_MATCH_TIMEOUT_SECONDS = String(parsed.emptyMatchTimeoutSeconds);
  }
  if (parsed.gameSpeedMultiplier !== undefined) {
    env.GAME_SPEED_MULTIPLIER = String(parsed.gameSpeedMultiplier);
  }
  if (parsed.practiceMode !== undefined) {
    env.PRACTICE_MODE = parsed.practiceMode ? 'true' : 'false';
  }
  if (parsed.practiceWaveClash !== undefined) {
    env.PRACTICE_WAVE_CLASH = parsed.practiceWaveClash ? 'true' : 'false';
  }
  if (parsed.startAtLevel18 !== undefined) {
    env.START_AT_LEVEL_18 = parsed.startAtLevel18 ? 'true' : 'false';
    if (!parsed.startAtLevel18) {
      delete env.START_LEVEL;
      delete env.START_LEVEL_18;
    }
  }
}
