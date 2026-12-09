import { describe, it, expect } from 'vitest';
import {
  calculateIgniteDamage,
  calculateIgniteTickDamage,
  calculateSmiteDamage,
  calculateHealAmount,
  calculateBarrierShield,
} from '../../src/spells/summoner_math';

describe('Summoner Spells Math (Season 4 League Formulas)', () => {
  it('calculates Ignite damage correctly across levels', () => {
    // Formula: 50 + 20 * Level
    expect(calculateIgniteDamage(1)).toBe(70);
    expect(calculateIgniteDamage(2)).toBe(90);
    expect(calculateIgniteDamage(10)).toBe(250);
    expect(calculateIgniteDamage(18)).toBe(410);

    // Tick damage is 1/5 of total
    expect(calculateIgniteTickDamage(1)).toBe(14);
    expect(calculateIgniteTickDamage(18)).toBe(82);
  });

  it('calculates Smite damage correctly with piecewise scaling', () => {
    // Levels 1-5: 390 + 20 * (lvl - 1)
    expect(calculateSmiteDamage(1)).toBe(390);
    expect(calculateSmiteDamage(2)).toBe(410);
    expect(calculateSmiteDamage(3)).toBe(430);
    expect(calculateSmiteDamage(4)).toBe(450);
    expect(calculateSmiteDamage(5)).toBe(470);

    // Levels 5-18: 470 + 40 * (lvl - 5)
    expect(calculateSmiteDamage(6)).toBe(510);
    expect(calculateSmiteDamage(10)).toBe(670);
    expect(calculateSmiteDamage(18)).toBe(990);
  });

  it('calculates Heal flat amount correctly', () => {
    // Formula: 75 + 15 * Level
    expect(calculateHealAmount(1)).toBe(90);
    expect(calculateHealAmount(6)).toBe(165);
    expect(calculateHealAmount(18)).toBe(345);
  });

  it('calculates Barrier shield value correctly', () => {
    // Formula: 95 + 20 * Level
    expect(calculateBarrierShield(1)).toBe(115);
    expect(calculateBarrierShield(6)).toBe(215);
    expect(calculateBarrierShield(18)).toBe(455);
  });
});
