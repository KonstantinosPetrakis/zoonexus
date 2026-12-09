import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/env';

describe('Server Environment Loading', () => {
  it('loads .env file and sets GAME_SPEED_MULTIPLIER', () => {
    // Delete if already set
    delete process.env.GAME_SPEED_MULTIPLIER;
    expect(process.env.GAME_SPEED_MULTIPLIER).toBeUndefined();

    loadEnv();

    expect(process.env.GAME_SPEED_MULTIPLIER).toBeDefined();
    expect(Number(process.env.GAME_SPEED_MULTIPLIER)).toBeGreaterThan(0);
  });

  it('supports START_AT_LEVEL_18 configuration', () => {
    delete process.env.START_AT_LEVEL_18;
    loadEnv();
    expect(process.env.START_AT_LEVEL_18).toBeDefined();
  });
});
