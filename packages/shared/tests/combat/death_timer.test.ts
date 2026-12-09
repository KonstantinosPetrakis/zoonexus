import { describe, expect, it } from 'vitest';
import { calculateRespawnTimeSeconds } from '../../src/combat/death_timer';

describe('Champion Death Timer Calculations', () => {
  it('starts at 10 seconds at 0:00 (match start)', () => {
    expect(calculateRespawnTimeSeconds(0)).toBe(10);
  });

  it('scales linearly to 20 seconds at 15:00 (900 seconds)', () => {
    expect(calculateRespawnTimeSeconds(900)).toBe(20);
  });

  it('reaches 30 seconds at 30:00 (1800 seconds)', () => {
    expect(calculateRespawnTimeSeconds(1800)).toBe(30);
  });

  it('caps at 30 seconds beyond 30 minutes', () => {
    expect(calculateRespawnTimeSeconds(2400)).toBe(30);
    expect(calculateRespawnTimeSeconds(3600)).toBe(30);
  });

  it('handles negative elapsed times gracefully by returning 10 seconds', () => {
    expect(calculateRespawnTimeSeconds(-100)).toBe(10);
  });
});
