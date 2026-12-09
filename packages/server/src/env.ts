import fs from 'node:fs';
import path from 'node:path';
import { isRunningAsSea } from './sea_runtime';

export interface LoadEnvOptions {
  envFilePath?: string;
  cwd?: string;
}

function parseAndApplyEnvFile(filePath: string, env: NodeJS.ProcessEnv): void {
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;

    const key = trimmed.slice(0, eq).trim();
    const val = trimmed
      .slice(eq + 1)
      .trim()
      .replace(/^['"](.*)['"]$/, '$1');
    if (env[key] === undefined) {
      env[key] = val;
    }
  }
}

/**
 * Loads .env key-value pairs into env without overwriting existing variables.
 * Uses an explicit envFilePath when provided; otherwise searches cwd (up to 4 parents)
 * and falls back to the executable directory when running as a Node SEA binary.
 */
export function loadEnv(
  options: LoadEnvOptions = {},
  env: NodeJS.ProcessEnv = process.env
): string | null {
  if (env.ZOONEXUS_SKIP_ENV_FILE === '1') {
    return null;
  }

  if (options.envFilePath) {
    const resolved = path.resolve(options.envFilePath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Env file not found: ${resolved}`);
    }
    parseAndApplyEnvFile(resolved, env);
    return resolved;
  }

  let dir = options.cwd ?? process.cwd();
  for (let i = 0; i < 4; i++) {
    const envFile = path.join(dir, '.env');
    if (fs.existsSync(envFile)) {
      try {
        parseAndApplyEnvFile(envFile, env);
        return envFile;
      } catch {
        return null;
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  if (isRunningAsSea()) {
    const seaEnvFile = path.join(path.dirname(process.execPath), '.env');
    if (fs.existsSync(seaEnvFile)) {
      try {
        parseAndApplyEnvFile(seaEnvFile, env);
        return seaEnvFile;
      } catch {
        return null;
      }
    }
  }

  return null;
}
