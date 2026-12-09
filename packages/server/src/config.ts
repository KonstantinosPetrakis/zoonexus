export const DEFAULT_ROOM_COUNT = 3;
export const DEFAULT_EMPTY_MATCH_TIMEOUT_SECONDS = 60;
export const DEFAULT_GAME_SPEED_MULTIPLIER = 1;
export const MIN_GAME_SPEED_MULTIPLIER = 0.1;
export const MAX_PLAYERS_PER_ROOM = 6;
export const MAX_PLAYERS_PER_TEAM = 3;

export interface ServerConfig {
  port: number;
  host?: string;
  roomCount: number;
  emptyMatchShutdownMs: number;
  gameSpeedMultiplier: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return fallback;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parsePositiveNumber(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw.trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Parses multi-room orchestrator configuration from process environment variables.
 */
export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = parsePositiveInt(env.PORT ?? env.DEV_SERVER_PORT, 3000);
  const host = env.HOST?.trim() || undefined;
  const roomCount = parsePositiveInt(env.ROOM_COUNT, DEFAULT_ROOM_COUNT);
  const emptyTimeoutSec = parsePositiveNumber(
    env.EMPTY_MATCH_TIMEOUT_SECONDS,
    DEFAULT_EMPTY_MATCH_TIMEOUT_SECONDS
  );
  const gameSpeedMultiplier = Math.max(
    MIN_GAME_SPEED_MULTIPLIER,
    parsePositiveNumber(env.GAME_SPEED_MULTIPLIER, DEFAULT_GAME_SPEED_MULTIPLIER)
  );
  return {
    port,
    host,
    roomCount,
    emptyMatchShutdownMs: Math.round(emptyTimeoutSec * 1000),
    gameSpeedMultiplier,
  };
}
