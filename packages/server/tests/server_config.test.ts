import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EMPTY_MATCH_TIMEOUT_SECONDS,
  DEFAULT_ROOM_COUNT,
  loadServerConfig,
} from '../src/config';

describe('loadServerConfig', () => {
  it('uses defaults when environment variables are absent', () => {
    const config = loadServerConfig({});
    expect(config.port).toBe(3000);
    expect(config.roomCount).toBe(DEFAULT_ROOM_COUNT);
    expect(config.emptyMatchShutdownMs).toBe(DEFAULT_EMPTY_MATCH_TIMEOUT_SECONDS * 1000);
  });

  it('parses custom ROOM_COUNT, PORT, and EMPTY_MATCH_TIMEOUT_SECONDS', () => {
    const config = loadServerConfig({
      PORT: '4100',
      ROOM_COUNT: '5',
      EMPTY_MATCH_TIMEOUT_SECONDS: '15',
    });
    expect(config.port).toBe(4100);
    expect(config.roomCount).toBe(5);
    expect(config.emptyMatchShutdownMs).toBe(15_000);
  });

  it('falls back to defaults on invalid, zero, or negative inputs', () => {
    const config = loadServerConfig({
      PORT: 'abc',
      DEV_SERVER_PORT: '-10',
      ROOM_COUNT: '0',
      EMPTY_MATCH_TIMEOUT_SECONDS: '-5',
    });
    expect(config.port).toBe(3000);
    expect(config.roomCount).toBe(3);
    expect(config.emptyMatchShutdownMs).toBe(60_000);
  });
});
